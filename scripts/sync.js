// Only public listings are requested. No database or account data is read.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { skills } = require('../models')
const { internships, amazonJobs, hotelJobs } = require('./partners')
const { allowed, checkPage, isFresh } = require('../verify')
const file = path.resolve(__dirname, '../data/openings.json')
const internship = /\bintern(ship|s)?\b/i
const early =
  /\b(intern(ship|s)?|apprentice(ship)?|trainee|entry.level|junior|new grad(uate)?|graduate (?:\w+ )?engineer|graduate program(me)?|freshers?)\b/i
const senior =
  /\b(senior|sr\.?|principal|lead|head|director|manager|mgr|chief|vp|architect|supervisor|sous chef|chef de partie|chef de cuisine|junior asm)\b/i
const india =
  /\b(india|bengaluru|bangalore|mumbai|pune|gurugram|chennai|noida|delhi|gurgaon|hyderabad|kolkata|kochi|ahmedabad)\b/i
const clean = (value) =>
  String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim()
const patterns = skills.map((s) => [
  s,
  new RegExp('(?:^|[^a-z0-9])' + s.replace(/[.+]/g, '\\$&') + '(?![a-z0-9])', 'i'),
])
const mode = { onsite: 'On-site', remote: 'Remote', hybrid: 'Hybrid' }
async function get(url, retry = true) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(24000), redirect: 'error' })
    if (!r.ok) {
      await r.body?.cancel()
      if (retry && [502, 503, 504].includes(r.status)) {
        await new Promise((resolve) => setTimeout(resolve, 3500))
        return get(url, false)
      }
      throw Error('HTTP ' + r.status)
    }
    return await r.json()
  } catch (error) {
    if (retry && (error.name === 'TimeoutError' || error.message === 'fetch failed')) return get(url, false)
    throw error
  }
}
async function pool(items, fn, n = 4) {
  const todo = [...items],
    out = []
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (todo.length) out.push(await fn(todo.shift()))
    }),
  )
  return out.flat().filter(Boolean)
}
function post(company, title, location, work, url, created, text, deadline = null) {
  if (!url || !/^https:\/\//i.test(url) || !location || !title || senior.test(title)) return
  if (!allowed(url)) return
  if (deadline && !(Date.parse(deadline) > Date.now())) return
  // Some employer feeds keep years-old pages with active Apply buttons.
  const published = new Date(created)
  if (!Number.isFinite(+published) || (!deadline && Date.now() - published > 365 * 86400000)) return
  const t = clean(title),
    description = clean(text).replace(/&#xa0;/gi, ' ')
  if (
    /\b(?:[3-9]|[1-9]\d)\s*\+?\s*(?:(?:to|[-–])\s*\d+\s*)?(?:years?|yrs?)\b/i.test(description) &&
    !internship.test(t)
  )
    return
  const sample = description
    .replace(/^.*?our ambition is to attract, recruit and promote diverse talent\.\s*/i, '')
    .replace(/^.*?(?:What you’ll do|What you'll do|Job Responsibilities|About the role)\s*/i, '')
  if (
    /\b(?:minimum(?: of)? |at least )?[3-9]\+?\s+years?\s+(?:of\s+)?(?:relevant |professional |work )?experience/i.test(
      description,
    ) &&
    !internship.test(t)
  )
    return
  return {
    _id: 'ext-' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 24),
    company: clean(company).replace(/ Job Board$/, ''),
    title: t,
    location: clean(location),
    country: 'India',
    mode: work || '',
    url,
    createdAt: published.toISOString(),
    deadline,
    type: internship.test(t) ? 'Internship' : 'Entry-level job',
    skills: patterns
      .filter(([skill, re]) =>
        skill === 'Go'
          ? /\bGolang\b|\bGo (?:language|programming)\b/i.test(description)
          : re.test(t + ' ' + description),
      )
      .map(([s]) => s),
    description: sample.length > 500 ? sample.slice(0, 500).replace(/\s+\S*$/, '') + '…' : sample,
  }
}
function leverCandidate(j) {
  if (j.country !== 'IN') return false
  if (early.test(j.text)) return true
  return (
    j.workplaceType === 'remote' &&
    /\b(?:associate|analyst|coordinator|specialist|representative)\b/i.test(j.text) &&
    /\b(?:fresh graduates?|freshers?|entry.level|0\s*(?:-|–|to)\s*[12]\s*years?)\b/i.test(j.descriptionPlain)
  )
}
async function lever(id, name) {
  const rows = await get('https://api.lever.co/v0/postings/' + id + '?mode=json')
  return rows
    .filter(leverCandidate)
    .map((j) =>
      post(
        name,
        j.text,
        j.categories.location,
        mode[j.workplaceType],
        j.hostedUrl,
        j.createdAt,
        [...j.lists.map((l) => l.content), j.descriptionPlain].join(' '),
      ),
    )
}
async function greenhouse(id) {
  const base = 'https://boards-api.greenhouse.io/v1/boards/' + id + '/jobs'
  const { jobs } = await get(base)
  return pool(
    jobs.filter((j) => india.test(j.location?.name) && early.test(j.title)),
    async (j) => {
      const a = await get(base + '/' + j.id).catch((err) => {
        console.warn(id, j.id, err.message)
      })
      if (!a) return
      return post(
        a.company_name,
        a.title,
        a.location.name,
        mode[a.location.name.match(/\b(remote|hybrid|onsite)\b/i)?.[0]?.toLowerCase()] ||
          (/\bon[- ]?site\b/i.test(a.location.name + ' ' + a.title) ? 'On-site' : null),
        a.absolute_url,
        a.first_published || a.updated_at,
        a.content,
        a.application_deadline,
      )
    },
  )
}
async function ashby(id, name) {
  const { jobs } = await get('https://api.ashbyhq.com/posting-api/job-board/' + id)
  return jobs
    .filter((j) => {
      const country = j.address?.postalAddress?.addressCountry
      return (
        j.isListed &&
        (country ? /^(IN|India)$/i.test(country) : india.test(j.location)) &&
        early.test(j.title)
      )
    })
    .map((j) =>
      post(
        name,
        j.title,
        j.address?.postalAddress?.addressLocality || j.location,
        mode[j.workplaceType?.toLowerCase()],
        j.jobUrl,
        j.publishedAt,
        j.descriptionPlain,
      ),
    )
}
async function smart(id) {
  const base = 'https://api.smartrecruiters.com/v1/companies/' + id + '/postings'
  const listings = new Map()
  // Read up to 1,000 public Indian listings per board. Keep earlier pages
  // if a later page is temporarily unavailable.
  for (let offset = 0; offset < 1000; offset += 100) {
    try {
      const { content, totalFound } = await get(base + '?country=in&limit=100&offset=' + offset)
      for (const item of content) listings.set(item.id, item)
      if (content.length < 100 || offset + content.length >= totalFound) break
    } catch (e) {
      console.warn(id, offset, e.message)
      break
    }
  }
  const found = [...listings.values()].filter(
    (j) =>
      j.location.country === 'in' &&
      !senior.test(j.name) &&
      (early.test(j.name) || j.experienceLevel?.id === 'entry_level' || j.typeOfEmployment?.id === 'intern'),
  )
  return pool(
    found,
    async (j) => {
      try {
        const a = await get(base + '/' + j.id),
          s = a.jobAd.sections
        const loc = [a.location.city, a.location.region === 'Asia' ? '' : a.location.region, 'India']
          .filter(Boolean)
          .join(', ')
        const entry = post(
          a.company.name,
          a.name,
          loc,
          a.location.remote ? 'Remote' : a.location.hybrid ? 'Hybrid' : null,
          a.postingUrl,
          a.releasedDate,
          [s.qualifications?.text, s.jobDescription?.text].join(' '),
        )
        if (entry && a.typeOfEmployment?.id === 'intern') entry.type = 'Internship'
        return entry
      } catch (e) {
        console.warn(id, j.id, e.message)
      }
    },
    3,
  )
}
const boards = [
  ...Object.entries({
    paytm: 'Paytm',
    paytmpayments: 'Paytm Payments Services',
    dozee: 'Dozee',
    meesho: 'Meesho',
    zeta: 'Zeta',
    fampay: 'Fam',
    Sprinto: 'Sprinto',
    'stable-money1': 'Stable Money',
    Wayground: 'Wayground',
    weekdayworks: 'Weekday',
  }).map(([id, n]) => [id, () => lever(id, n)]),
  ...[
    'landor',
    'stripe',
    'rubrik',
    'enterpret',
    'instawork',
    'karya',
    'formaaiinc3',
    'scopely',
    'zinnov',
    '66degrees',
    'cloudsek',
    'freshprints',
    'greenlandinvestmentmanagement',
  ].map((id) => [id, () => greenhouse(id)]),
  ['reo-dev', () => ashby('reo-dev', 'Reo.Dev')],
  ['Composio', () => ashby('Composio', 'Composio')],
  ['atlys', () => ashby('atlys', 'Atlys')],
  ['span', () => ashby('span', 'SPAN')],
  ['humanarchive', () => ashby('humanarchive', 'Human Archive')],
  ...[
    'SmithsGroup2',
    'Miratech1',
    'ASSYSTEM',
    'Wabtec',
    'Endava',
    'Continental',
    'AbbVie',
    'Ramboll3',
    'QADInc',
    'Eurofins',
    'Freshworks',
    'AccorHotel',
    'NielsenIQ',
    'SGS',
    'TurnerTownsend',
    'Colliers',
    'Daxko',
    'BETSOL',
    'VialtoPartners',
    'SikaAG',
    'HuskPowerSystems',
    'Sutherland',
    'BoschGroup',
    'AECOM2',
    'WNSGlobalServices',
    'Experian',
    'SopraSteria1',
    'EgisGroup',
    'Cielo2',
    'AveryDennison',
    'InformaGroupPlc',
    'RedBull',
  ].map((id) => [id, () => smart(id)]),
]
async function boardsFeed({ only, exclude, limit = Infinity } = {}) {
  const selected = only ? boards.filter(([key]) => only.includes(key)) : boards
  const rows = await pool(selected, async ([key, read]) => {
    try {
      const entries = (await read()).filter(Boolean)
      console.log(key, entries.length)
      return entries.map((j) => ({ ...j, source: key, checkedAt: new Date().toISOString() }))
    } catch (e) {
      console.warn(key, e.message)
      return []
    }
  })
  if (!rows.length) throw Error('No listings retrieved. Existing checks expire after 24 hours.')
  return pool(dedupe(rows).slice(0, limit), async (j) => {
    try {
      if (await checkPage(j, exclude)) {
        const record = { ...j, pageChecked: true, checkedAt: new Date().toISOString() }
        if (isFresh(record)) return record
      }
      console.warn('Unconfirmed posting omitted:', j.title)
    } catch (e) {
      console.warn(j.company, e.message)
    }
  })
}
function suitableRole(j) {
  if (!j.description?.trim() || senior.test(j.title)) return false
  if (j.type !== 'Internship' && /relevant experience with demonstrated track record/i.test(j.description))
    return false
  if (
    j.source === 'AICTE' &&
    /\b(?:this course|course (?:description|overview)|training program(?:me)?|comprehensive course|enroll now|bootcamp|an internship is a (?:temporary|great learning))\b/i.test(
      j.description,
    )
  )
    return false
  // Accept ranges starting at 0 or 1 year, but skip explicit two-year minimums.
  const criteria = j.description.replace(/\b[01]\s*(?:-|–|to|or)\s*2\s*(?:yrs?|years?)\b/gi, '')
  if (
    j.type !== 'Internship' &&
    /\b2\s*\+?\s*(?:yrs?|years?)\s+(?:(?:of|related|relevant|work|professional|prior|working)\s+)*experience\b/i.test(
      criteria,
    )
  )
    return false
  return true
}
function dedupe(rows) {
  const unique = new Map(),
    links = new Set()
  for (const j of rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = [j.company, j.title, j.location]
      .map((s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''))
      .join('|')
    if (unique.has(key) || links.has(j.url)) continue
    unique.set(key, j)
    links.add(j.url)
  }
  return [...unique.values()]
}
const allSources = [boardsFeed, internships, amazonJobs, hotelJobs]
// Keep the first response small on a cold start. Each board is read once per round.
const firstBoards = ['paytm', 'paytmpayments', 'dozee', 'fampay', 'zeta', 'Sprinto']
const remainingBoards = boards.map(([key]) => key).filter((key) => !firstBoards.includes(key))
const pilotSources = [
  (options) => boardsFeed({ ...options, only: firstBoards, limit: 40 }),
  (options) => internships({ ...options, limit: 320 }),
  (options) => amazonJobs({ ...options, limit: 80 }),
  (options) => boardsFeed({ ...options, only: remainingBoards, limit: 180 }),
  (options) => hotelJobs({ ...options, limit: 75, pages: 4 }),
]
async function collect(previous, sources = allSources, onBatch) {
  const excluded = new Set()
  const exclude = (url) => excluded.add(url)
  const rows = []
  const checked = () => dedupe(rows.filter((j) => !excluded.has(j.url) && isFresh(j) && suitableRole(j)))
  const readSource = async (read) => {
    try {
      const entries = await read({ post, get, pool, previous, exclude })
      rows.push(...entries)
      console.log(read.name, entries.length)
    } catch (e) {
      console.warn(read.name, e.message)
    }
    if (onBatch && rows.length) onBatch(checked())
  }
  await pool(sources, readSource, sources === pilotSources ? 2 : sources.length)
  const out = checked()
  // During a total outage keep discoverable links, never revive a rejected page or its old evidence.
  const next = out.length
    ? out
    : previous
        .filter((j) => !excluded.has(j.url) && isFresh(j))
        .map(({ portalCheck, ...j }) => ({ ...j, checkFailed: true }))
  return { next, confirmed: out.length }
}
async function sync({ snapshot = file, sources = allSources } = {}) {
  const previous = fs.existsSync(snapshot) ? JSON.parse(fs.readFileSync(snapshot, 'utf8')) : []
  const { next, confirmed } = await collect(previous, sources)
  if (next.length || previous.length) {
    const tmp = snapshot + '.' + process.pid + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2))
    fs.renameSync(tmp, snapshot)
  }
  if (!confirmed) throw Error('No pages confirmed. Cached links require a new check.')
  console.log(confirmed, 'unique roles across', new Set(next.map((x) => x.company)).size, 'employers')
}
if (require.main === module)
  sync().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
module.exports = { sync, collect, pilotSources, post, dedupe, suitableRole, boardsFeed, leverCandidate }
