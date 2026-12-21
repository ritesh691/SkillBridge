const { createHash } = require('node:crypto')
const portal = 'internship.aicte-india.org'
const paths = {
  [portal]: /^\/internships\/[12]-INTERNSHIP(?:GOV(?:AM)?)?_[a-z0-9]+$/i,
  'www.amazon.jobs': /^\/en\/jobs\/\d+\/[\w-]+\/?$/,
  'careers.marriott.com': /^\/[\w-]+\/job\/P1-\d+-\d+$/,
}
const indicators = {
  [portal]: /National Internship Portal/i,
  'www.amazon.jobs': /<a\b[^>]*\bid="apply-button"[^>]*href="https:\/\/www\.amazon\.jobs\/[^"]+\/apply"/i,
  'careers.marriott.com': /<a\b[^>]*class="[^"]*\bapply-button"/i,
  'jobs.lever.co': /\/apply["']|apply for this job/i,
  'jobs.smartrecruiters.com': /data-sr-track="apply"/i,
  'jobs.ashbyhq.com': /"isListed"\s*:\s*true/,
  'stripe.com': /apply_now|apply-button|apply for this role/i,
  'www.rubrik.com': /job_application_form|apply for this job/i,
  'job-boards.greenhouse.io': /application-form|apply for this job/i,
  'boards.greenhouse.io': /application-form|apply for this job/i,
}
function allowed(raw) {
  try {
    const u = new URL(raw)
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      u.pathname.length > 1 &&
      Object.hasOwn(indicators, u.hostname) &&
      (!paths[u.hostname] || (paths[u.hostname].test(u.pathname) && !u.search && !u.hash))
    )
  } catch {
    return false
  }
}
function titleKey(s) {
  return s
    .toLowerCase()
    .replace(/&(?:amp|quot|nbsp|apos|#\d+|#x[a-f0-9]+);/gi, '')
    .replace(/[^a-z0-9]/g, '')
}
function closedNotice(html) {
  return /\b(?:this (?:role|job|position|posting|internship) (?:has (?:expired|been filled|been closed)|is (?:now )?(?:closed|no longer (?:available|open|accepting applications)))|applications (?:are (?:now )?closed|have closed)|no longer accepting applications)\b/i.test(
    html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '),
  )
}
function isRolePage(post, url, html) {
  if (closedNotice(html)) return false
  if (!allowed(url) || !allowed(post.url)) return false
  const host = new URL(url).hostname
  if (host !== new URL(post.url).hostname) return false
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
  if (paths[host] && url !== post.url) return false
  if (host === portal) {
    // The role page puts the organisation in the title. Its detail API supplies the job title.
    const canonical = html.match(/<meta property="og:url" content="([^"]+)"/i)?.[1]
    return portalMetadata(post, title, canonical)
  }
  if (host === 'www.amazon.jobs') {
    const id = new URL(url).pathname.split('/')[3]
    const apply = html.match(indicators[host])?.[0]
    if (title.match(/Job ID:\s*(\d+)/)?.[1] !== id || !apply?.endsWith('/jobs/' + id + '/apply"'))
      return false
  }
  const role = titleKey(post.title)
  if (!role || !titleKey(title).includes(role) || !indicators[host].test(html)) return false
  return true
}
function portalMetadata(post, title, canonical) {
  if (!canonical || !post.company || !allowed(post.url)) return false
  const path = new URL(post.url).pathname
  return (
    [`https://${portal}${path}`, `https://internship.anuvadiniturn.com${path}`].includes(canonical) &&
    titleKey(title || '') === titleKey(`Internship by ${post.company} | National Internship Portal`)
  )
}
function isFresh(post, now = Date.now()) {
  const age = now - Date.parse(post.checkedAt)
  return (
    post.pageChecked === true &&
    post.portalCheck?.isOpen !== false &&
    allowed(post.url) &&
    (new URL(post.url).hostname !== portal ||
      (post.source === 'AICTE' &&
        post.portalVerified === true &&
        post.deadline &&
        post.type === 'Internship')) &&
    post.source &&
    post.title &&
    post.company &&
    post._id === 'ext-' + createHash('sha256').update(post.url).digest('hex').slice(0, 24) &&
    age >= 0 &&
    age < 24 * 3600000 &&
    (!post.startDate || Date.parse(post.startDate + 'T23:59:59.999+05:30') > now) &&
    (!post.deadline || Date.parse(post.deadline) > now)
  )
}
function workplaceFromPage(html) {
  const value = html.match(/<spl-job-location\b[^>]*\bworkplaceType=["'](on_site|hybrid|remote)["']/i)?.[1]
  return { on_site: 'On-site', hybrid: 'Hybrid', remote: 'Remote' }[value?.toLowerCase()]
}
async function checkPage(post, exclude = () => {}) {
  let url = post.url
  for (let i = 0; i < 4; i++) {
    if (!allowed(url) || new URL(url).hostname !== new URL(post.url).hostname) return false
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(18000) })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel()
      url = new URL(res.headers.get('location'), url).href
      continue
    }
    if (!res.ok) {
      await res.body?.cancel()
      return false
    }
    const html = await res.text()
    if (!isRolePage(post, url, html)) {
      exclude(post.url)
      return false
    }
    if (new URL(url).hostname === 'jobs.smartrecruiters.com') post.mode = workplaceFromPage(html) || post.mode
    return true
  }
  return false
}
module.exports = { allowed, checkPage, isRolePage, isFresh, workplaceFromPage, portalMetadata }
