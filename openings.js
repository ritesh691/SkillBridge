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
module.exports = { getFeed, schedule, listing, revision }
