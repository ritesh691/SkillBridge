// Only public listings are requested. Keep application links on the source domain.
const { allowed, isRolePage, isFresh } = require('../verify')
const portal = 'https://internship.aicte-india.org'
const catalogue = portal + '/api/v1/catalogue/internships'
const amazon = 'https://www.amazon.jobs'
const marriott = 'https://careers.marriott.com'
const day = 86400000
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10)
const pause = () => new Promise((r) => setTimeout(r, 400))
const unsafe =
  /\b(?:registration fee|fees?|whats\s*app|telegram|deposit|tuition|charges?|paid course|guaranteed placement|pay to|refundable|payable|payment required|commission only|test posting|test internship|dummy|training (?:and|cum) internship|internship cum training|202[0-5])\b|https?:|wa\.me|www\.|[\w.-]+@[\w.-]+\.\w+|\b[6-9]\d{9}\b/i
function dateOnly(d) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  )
}
function currentTitle(title) {
  if (
    /\b(?:training|bootcamp|skill development programme|course|workshop|certificate program|campus ambassador)\b/i.test(
      title,
    )
  )
    return false
  const month = title.match(
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+20\d\d\b/i,
  )
  return !month || Date.parse('1 ' + month[0] + ' UTC') >= Date.parse(today().slice(0, 7) + '-01')
}
function portalEligible(j) {
  return (
    j?.verified === true &&
    j.isOpen === true &&
    !!j.companyId &&
    j.organization?.trim() &&
    j.title?.trim().length > 2 &&
    currentTitle(j.title) &&
    allowed(portal + '/internships/' + j.id) &&
    dateOnly(j.deadline) &&
    j.deadline >= today() &&
    Date.parse(j.deadline) < Date.now() + 366 * day &&
    dateOnly(j.postedDate) &&
    j.postedDate <= today() &&
    Date.parse(j.postedDate) > Date.now() - 365 * day &&
    Number.isSafeInteger(j.openings) &&
    j.openings > 0 &&
    j.openings <= 100 &&
    (j.sourceLabel === 'tulip' || (j.sourceLabel === 'corporate' && j.description?.length >= 100)) &&
    !unsafe.test(
      [
        j.title,
        j.organization,
        j.description,
        j.responsibilities,
        j.eligibility,
        j.perks,
        j.details?.terms,
        j.details?.perks,
      ]
        .join(' ')
        .replace(/<[^>]+>/g, ' '),
    )
  )
}
function portalCandidates(rows) {
  const unique = [...new Map(rows.map((j) => [j.id, j])).values()]
  const count = new Map()
  for (const j of unique) count.set(j.companyId, 1 + (count.get(j.companyId) || 0))
  return unique.filter((j) => count.get(j.companyId) <= 25 && portalEligible(j))
}
function portalPost(j, item, post) {
  if (
    !item?.details ||
    !portalEligible(j) ||
    item.id !== j.id ||
    item.title !== j.title ||
    item.organization !== j.organization ||
    item.companyId !== j.companyId ||
    !portalEligible(item)
  )
    return
  const start = item.details.startDate
  if (start && (!dateOnly(start) || start < item.deadline || Date.parse(start) > Date.now() + 366 * day))
    return
  const deadline = new Date(item.deadline + 'T23:59:59.999+05:30').toISOString()
  const mode = { Onsite: 'On-site', Remote: 'Remote', Hybrid: 'Hybrid' }[item.mode]
  const entry = post(
    item.organization,
    item.title,
    item.location,
    mode,
    portal + '/internships/' + j.id,
    item.postedDate,
    item.description || item.responsibilities || '',
    deadline,
  )
  if (!entry) return
  return {
    ...entry,
    type: 'Internship',
    source: 'AICTE',
    portalVerified: true,
    // This is the number advertised, not the number still unfilled.
    portalCheck: {
      id: item.id,
      isOpen: item.isOpen,
      checkedAt: new Date().toISOString(),
      openings: j.openings === item.openings ? item.openings : null,
    },
    ...(start ? { startDate: start } : {}),
  }
}

const virtualIndia = (j) => /\b(?:virtual|remote)\b/i.test(j.city)
function amazonCandidate(j) {
  if (
    j.country_code !== 'IND' ||
    !j.city ||
    j.is_manager ||
    !/^\/en\/jobs\/[0-9]+\/[\w-]+\/?$/.test(j.job_path)
  )
    return false
  if (
    /\b(Senior|Sr\.?|Manager|Principal|Lead|Director|III|II|Head|Architect|Scientist|Mgr|Executive Assistant|Supervisor)\b/i.test(
      j.title,
    )
  )
    return false
  if (
    !(
      virtualIndia(j) &&
      /\b(?:Transportation (?:Representative|Specialist)|Investigation Representative|CST Operations Executive|Brand Specialist)\b/i.test(
        j.title,
      )
    ) &&
    !/\b(intern(ship)?|Associate|Advisor|Assistant|SDE I|Software Development Engineer I|Analyst I|Support Executive|Coordinator|Investigation Specialist|Catalog Specialist|Technician)\b/i.test(
      j.title,
    )
  )
    return false
  if (!j.basic_qualifications || /\b(?:[2-9]|\d\d+)\s*\+?\s*(?:years?|yrs?)\b/i.test(j.basic_qualifications))
    return false
  return true
}

function amazonPost(j, post) {
  if (!amazonCandidate(j)) return
  const virtual = virtualIndia(j)
  if (virtual && /\b(?:not (?:a )?remote|work from (?:the )?office only|on-site only)\b/i.test(j.description))
    return
  const location =
    virtual && /, IND$/i.test(j.normalized_location) ? j.normalized_location.replace(/, IND$/i, '') : j.city
  const entry = post(
    'Amazon',
    j.title,
    location,
    virtual ? 'Remote' : null,
    amazon + j.job_path,
    j.posted_date,
    [j.basic_qualifications, j.description].join(' '),
  )
  if (entry) return { ...entry, source: 'Amazon' }
}
function hotelCandidate(j) {
  return (
    !/\b(manager|executive|principal|chef|senior|sr|supervisor|director|franchise|head|lead|chief|sous|captain|team leader)\b/i.test(
      j.title,
    ) &&
    /\b(intern(ship)?|guest|service expert|cleanliness|desk|reservation|bartender|front office|associate|attendant|steward|apprentice|trainee|agent)\b/i.test(
      j.title,
    )
  )
}
function hotelMeta(html, url) {
  const json = html.match(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/s)
  if (!json || !/class="[^"]*\bapply-button"/i.test(html)) return
  const meta = JSON.parse(json[1])
  if (
    meta['@type'] !== 'JobPosting' ||
    meta.url !== url ||
    meta.jobLocation?.[0]?.address?.addressCountry !== 'IN'
  )
    return
  if (
    !/\bintern(ship)?\b/i.test(meta.title) &&
    !/(?:no related work experience|no prior work experience|no related experience|less than 1 year of related work experience)/i.test(
      meta.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
    )
  )
    return
  return meta
}

function hotelPost(j, meta, post) {
  if (!meta || meta.title !== j.title || meta.url !== marriott + j.path || !hotelCandidate(j)) return
  const entry = post(
    j.hotel,
    meta.title,
    [j.city, j.state, 'India'].filter(Boolean).join(', '),
    null,
    meta.url,
    meta.datePosted,
    meta.description,
    meta.validThrough || null,
  )
  if (entry) return { ...entry, source: 'Marriott' }
}
async function html(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(22000), redirect: 'error' })
  if (!r.ok) {
    await r.body?.cancel()
    throw Error('HTTP ' + r.status)
  }
  return r.text()
}
function confirm(entry, page) {
  if (!entry || !isRolePage(entry, entry.url, page)) return
  const row = { ...entry, checkedAt: new Date().toISOString(), pageChecked: true }
  if (isFresh(row)) return row
}
async function checkedBatch(pool, items, read) {
  let stopped = false,
    failed = 0
  const result = await pool(
    items,
    async (j) => {
      if (stopped) return
      try {
        return await read(j)
      } catch (e) {
        failed++
        if (e.message === 'HTTP 429') stopped = true
      } finally {
        await pause()
      }
    },
    3,
  )
  if (failed) console.warn('Skipped unavailable source pages', failed, stopped ? '(rate limited)' : '')
  return result
}
async function internships({ get, pool, post, exclude = () => {}, limit = Infinity }) {
  const rows = []
  for (let page = 1; page <= 30; page++) {
    const data = await get(catalogue + '?page=' + page + '&pageSize=50')
    if (data.page !== page || !data.items.length) break
    for (const row of data.items) {
      if (row.isOpen === false) exclude(portal + '/internships/' + row.id)
    }
    rows.push(...data.items)
    if (page >= data.totalPages) break
    await pause()
  }
  // Apply the same catalogue-wide bulk checks before bounding detail requests.
  const eligible = portalCandidates(rows)
  const companies = new Set()
  const first = [],
    rest = []
  for (const job of eligible) {
    if (companies.has(job.companyId)) rest.push(job)
    else first.push(job)
    companies.add(job.companyId)
  }
  const candidates = limit === Infinity ? eligible : first.concat(rest).slice(0, limit)
  return checkedBatch(pool, candidates, async (j) => {
    const { item } = await get(catalogue + '/' + j.id)
    const entry = portalPost(j, item, post)
    const confirmed = entry && confirm(entry, await html(entry.url))
    if (!confirmed) exclude(portal + '/internships/' + j.id)
    return confirmed
  })
}
async function amazonJobs({ get, pool, post, exclude = () => {}, limit = Infinity }) {
  const rows = new Map()
  for (let offset = 0; offset < 2000; offset += 100) {
    const data = await get(amazon + '/en/search.json?country=IND&result_limit=100&offset=' + offset)
    for (const j of data.jobs) {
      const entry = amazonPost(j, post)
      if (entry) rows.set(entry.url, entry)
    }
    if (rows.size >= limit || !data.jobs.length || offset + data.jobs.length >= data.hits) break
    await pause()
  }
  return checkedBatch(pool, [...rows.values()].slice(0, limit), async (entry) => {
    const confirmed = confirm(entry, await html(entry.url))
    if (!confirmed) exclude(entry.url)
    return confirmed
  })
}
function hotelCards(t) {
  const out = []
  const links = new Set([...t.matchAll(/href="(\/[\w-]+\/job\/P1-\d+-\d+)"/g)].map((x) => x[1]))
  for (const path of links) {
    const part = t.split('"reference":"' + path.split('/').pop() + '"')[1]?.split('"sourceID"')[0]
    if (!part || !part.includes('"countryAbbr":"IN"')) continue
    const [title, hotel, city, state] = ['title', 'locationName', 'city', 'state'].map(
      (key) => part.match(new RegExp('"' + key + '":"([^"]*)"'))?.[1],
    )
    if (title && hotel && city) out.push({ path, hotel, title, city, state })
  }
  return out
}
async function hotelJobs({ pool, post, previous = [], exclude = () => {}, limit = Infinity, pages = 30 }) {
  const jobs = new Map()
  search: for (const keyword of [
    'Intern',
    'Guest',
    'Associate',
    'Service Expert',
    'Housekeeping',
    'Steward',
    'Apprentice',
  ]) {
    const paths = new Set()
    for (let page = 1; page <= pages; page++) {
      const url =
        marriott +
        '/jobs' +
        (page > 1 ? '/page/' + page : '') +
        '?filter%5Bcountry%5D%5B0%5D=India&keyword=' +
        encodeURIComponent(keyword)
      let t
      try {
        t = await html(url)
      } catch (e) {
        if (!/^(fetch failed|HTTP 50[234])$/.test(e.message) && e.name !== 'TimeoutError') throw e
        // A search outage should not discard pages already found. Use prior links only
        // for discovery. Each must pass a fresh individual check below.
        console.warn('Marriott search interrupted. Rechecking individual pages.', e.message)
        for (const entry of previous) {
          if (entry.source !== 'Marriott' || !allowed(entry.url) || new URL(entry.url).origin !== marriott)
            continue
          const path = new URL(entry.url).pathname
          if (!jobs.has(path))
            jobs.set(path, {
              path,
              title: entry.title,
              hotel: entry.company,
              city: entry.location.replace(/, India$/, ''),
            })
        }
        break search
      }
      const total = Number(t.match(/"totalJob":(\d+)/)?.[1])
      const before = paths.size
      for (const item of hotelCards(t)) {
        paths.add(item.path)
        if (hotelCandidate(item)) jobs.set(item.path, item)
      }
      if (jobs.size >= limit) break search
      await pause()
      if (paths.size === before || total <= page * 10) break
    }
  }
  return checkedBatch(pool, [...jobs.values()].slice(0, limit), async (item) => {
    const url = marriott + item.path
    if (!allowed(url)) return
    const page = await html(url)
    const confirmed = confirm(hotelPost(item, hotelMeta(page, url), post), page)
    if (!confirmed) exclude(url)
    return confirmed
  })
}
module.exports = {
  internships,
  amazonJobs,
  hotelJobs,
  portalCandidates,
  portalPost,
  hotelMeta,
  hotelPost,
  amazonPost,
  confirm,
}
