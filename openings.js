const fs = require('node:fs')
const path = require('node:path')
const { isFresh } = require('./verify')
const file = path.resolve(__dirname, 'data/openings.json')
const refreshMs = 12 * 3600000
const labels = {
  'internship.aicte-india.org': 'AICTE National Internship Portal',
  'www.amazon.jobs': 'Amazon Jobs',
  'careers.marriott.com': 'Marriott Careers',
  'jobs.lever.co': 'Lever',
  'jobs.smartrecruiters.com': 'SmartRecruiters',
  'jobs.ashbyhq.com': 'Ashby',
  'stripe.com': 'Stripe Careers',
  'www.rubrik.com': 'Rubrik Careers',
  'job-boards.greenhouse.io': 'Greenhouse',
  'boards.greenhouse.io': 'Greenhouse',
}
function revision() {
  return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0
}
// Discovery lasts 24h. Evidence has a separate, shorter lifetime and never
// derives capacity or application status from a button, a deadline or our logs.
function listing(row, now = Date.now()) {
  if (!isFresh(row, now)) return
  const { portalCheck, ...post } = row
  const url = new URL(post.url)
  const portal = url.hostname === 'internship.aicte-india.org'
  const pageTime = Date.parse(post.checkedAt)
  const detailTime = Date.parse(portalCheck?.checkedAt)
  const matched =
    portal &&
    portalCheck?.id === url.pathname.split('/').pop() &&
    portalCheck?.isOpen === true &&
    typeof portalCheck.checkedAt === 'string' &&
    Number.isFinite(detailTime) &&
    new Date(detailTime).toISOString() === portalCheck.checkedAt &&
    detailTime <= pageTime &&
    detailTime > 0
  const checkedAt = matched ? portalCheck.checkedAt : post.checkedAt
  const expires = Math.min(
    Date.parse(checkedAt) + refreshMs,
    post.deadline ? Date.parse(post.deadline) : Infinity,
    post.startDate ? Date.parse(post.startDate + 'T23:59:59.999+05:30') : Infinity,
  )
  const fresh = !post.checkFailed && expires > now && (!portal || matched)
  const open = fresh && matched
  const count = portalCheck?.openings
  const availability = {
    source: labels[url.hostname],
    url: post.url,
    checkedAt,
    expiresAt: fresh ? new Date(expires).toISOString() : null,
    evidence: post.checkFailed ? 'failed' : !fresh ? 'unconfirmed' : open ? 'portal' : 'page',
    status: open ? 'open' : 'unknown',
    advertisedOpenings: open && Number.isSafeInteger(count) && count > 0 && count <= 100 ? count : null,
  }
  return { ...post, country: post.country || 'India', availability }
}
function getFeed() {
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
  const now = Date.now()
  return all.map((row) => listing(row, now)).filter(Boolean)
}
function schedule() {
  let busy = false
  async function update() {
    if (busy) return
    const entries = getFeed()
    if (entries.length && entries.every((j) => j.availability.expiresAt)) return
    busy = true
    try {
      await require('./scripts/sync').sync()
    } catch (e) {
      console.warn('Feed refresh failed:', e.message)
    } finally {
      busy = false
    }
  }
  update()
  setInterval(update, 60 * 60 * 1000).unref()
}
// A production process starts empty. Never load sample rows or a Git snapshot.
// On cold starts publish checked batches while slower sources are still loading.
function runtimeFeed(profile, read) {
  const { collect, pilotSources } = require('./scripts/sync')
  const request = read || ((previous, publish) => collect(previous, profile === 'pilot' ? pilotSources : undefined, publish))
  let rows = []
  let version = Date.now()
  let state = 'starting'
  let pending
  const getFeed = () => {
    const now = Date.now()
    return rows.map((row) => listing(row, now)).filter((p) => p?.availability.expiresAt)
  }
  function refresh() {
    if (pending) return pending
    state = 'checking'
    const previous = rows
    function publish(batch) {
      rows = batch
      version = Math.max(Date.now(), version + 1)
    }
    pending = Promise.resolve()
      .then(() => request(previous, getFeed().length ? undefined : publish))
      .then(({ next, confirmed }) => {
        rows = confirmed ? next : []
        state = getFeed().length ? 'ready' : 'unavailable'
      })
      .catch(() => {
        rows = []
        state = 'unavailable'
        console.warn('Listing refresh unavailable. Will retry automatically.')
      })
      .finally(() => {
        version = Math.max(Date.now(), version + 1)
        pending = undefined
        console.log('Source refresh', state, getFeed().length)
      })
    return pending
  }
  function start() {
    refresh()
    // The timer runs only while the host is awake. Retry an empty feed after 15 min.
    const timer = setInterval(
      () => {
        if (!rows.length || getFeed().length < rows.length) refresh()
      },
      15 * 60 * 1000,
    )
    timer.unref()
    return () => clearInterval(timer)
  }
  return {
    getFeed,
    revision: () => version,
    state: () => (state === 'ready' && !getFeed().length ? 'unavailable' : state),
    refresh,
    start,
  }
}

// Only read public listings. Never forward local request parameters, sessions or profiles.
function desktopFeed(request = fetch) {
  const origin = 'https://skillbridge-ritesh691.onrender.com/api/'
  let rows = []
  let version = -1
  let state = 'starting'
  let pending
  async function read(route) {
    const response = await request(origin + route, {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error('Public feed unavailable')
    return response.json()
  }
  function fromPublic(p, now) {
    const a = p.availability
    if (!p.listed || !isFresh(p, now) || !Array.isArray(p.skills) || a?.url !== p.url ||
        !(Date.parse(a.expiresAt) > now)) return
    const portal = new URL(p.url).hostname === 'internship.aicte-india.org'
    if (portal ? a.evidence !== 'portal' || a.status !== 'open' :
        a.evidence !== 'page' || a.status !== 'unknown' || a.checkedAt !== p.checkedAt) return
    const { _id, company, title, location, country, mode, url, createdAt, deadline, type, skills,
      description, source, checkedAt, pageChecked, portalVerified, startDate } = p
    const row = { _id, company, title, location, country, mode, url, createdAt, deadline, type, skills,
      description, source, checkedAt, pageChecked, portalVerified, startDate }
    if (portal) row.portalCheck = {
      id: new URL(url).pathname.split('/').pop(),
      isOpen: true, checkedAt: a.checkedAt, openings: a.advertisedOpenings,
    }
    // Apply the original check time, deadline and 12-hour limit again locally.
    const post = listing(row, now)
    if (post?.availability.expiresAt === a.expiresAt) return post
  }
  function current() {
    const now = Date.now()
    return rows.filter(p => Date.parse(p.availability.expiresAt) > now)
  }
  async function update() {
    try {
      if (version > 0 && (await read('feed-revision')).revision === version &&
          current().length === rows.length) return
      const data = await read('public-feed')
      if (data.publicOnly !== true || data.demo !== false || data.user !== null ||
          !Number.isSafeInteger(data.revision) || data.revision <= 0 ||
          !['starting', 'checking', 'ready', 'unavailable'].includes(data.feedState) ||
          !Array.isArray(data.posts)) throw Error('Unexpected feed')
      const now = Date.now()
      rows = ['checking', 'ready'].includes(data.feedState)
        ? data.posts.map(p => fromPublic(p, now)).filter(Boolean) : []
      version = data.revision
      state = data.feedState
    } catch {
      rows = []
      version = -1
      state = 'unavailable'
    }
  }
  function ensure() {
    if (!pending) pending = update().finally(() => { pending = undefined })
    return pending
  }
  return { getFeed: current, revision: () => version, state: () => state, ensure }
}
module.exports = { getFeed, schedule, listing, revision, runtimeFeed, desktopFeed }
