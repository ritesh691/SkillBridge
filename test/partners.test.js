const test = require('node:test')
const assert = require('node:assert/strict')
const { post, dedupe, suitableRole } = require('../scripts/sync')
const { portalCandidates, portalPost, hotelMeta, amazonPost, confirm } = require('../scripts/partners')
const { allowed, isFresh } = require('../verify')
const date = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const item = {
  id: '1-INTERNSHIP_123abc',
  title: 'Data analyst',
  organization: 'Test organisation',
  companyId: 'example',
  location: 'Delhi',
  mode: 'Onsite',
  openings: 5,
  sourceLabel: 'corporate',
  verified: true,
  isOpen: true,
  postedDate: date(-2),
  deadline: date(7),
  description: 'Analyse project data with SQL and produce reports. '.repeat(3),
  details: { startDate: date(10), terms: 'Review the eligibility criteria.' },
}
const entry = portalPost(item, item, post)
const page =
  '<title>Internship by Test organisation | National Internship Portal</title><meta property="og:url" content="https://internship.anuvadiniturn.com/internships/' +
  item.id +
  '">'
test('Exclude empty descriptions, course promotions and explicit two-year minimums', () => {
  assert.ok(!suitableRole({ ...entry, description: '' }))
  assert.ok(!suitableRole({ ...entry, description: 'This course teaches coding.' }))
  const job = { type: 'Entry-level job' }
  assert.ok(!suitableRole({ ...job, description: 'Minimum 2 years of relevant work experience' }))
  assert.ok(suitableRole({ ...job, description: '0-2 years of work experience' }))
})
test('Portal counts listings once, uses Indian deadline and requires exact page metadata', () => {
  assert.equal(portalCandidates([item, item]).length, 1)
  assert.equal(entry.type, 'Internship')
  assert.equal(entry.mode, 'On-site')
  assert.equal(entry.deadline, date(7) + 'T18:29:59.999Z')
  const checked = confirm(entry, page)
  assert.ok(isFresh(checked))
  assert.equal(dedupe([checked, { ...checked, url: checked.url + '1' }]).length, 1)
  assert.ok(!isFresh({ ...checked, portalVerified: false }))
  assert.ok(!isFresh({ ...checked, startDate: date(-1) }))
  assert.ok(!confirm(entry, page.replace(item.id, '1-INTERNSHIP_other')))
  assert.ok(!confirm(entry, page.replace(item.organization, 'Other company')))
  assert.ok(!allowed(entry.url + '?redirect=elsewhere'))
  assert.ok(!allowed(entry.url.replace('.org/', '.org.example/')))
})
test('Skip mismatched, closed, fee-based, course, expired or implausible portal postings', () => {
  for (const change of [
    { id: item.id + '4' },
    { title: 'Different' },
    { organization: 'Different' },
    { verified: false },
    { isOpen: false },
    { details: null },
    { details: { terms: 'Pay registration fees' } },
    { details: { startDate: date(-1) } },
    { deadline: date(-1) },
    { deadline: date(9000) },
    { deadline: 'bad date' },
    { postedDate: date(4) },
    { openings: 0 },
    { description: 'WhatsApp ' + item.description },
  ]) {
    assert.equal(portalPost(item, { ...item, ...change }, post), undefined)
  }
  assert.equal(portalCandidates([{ ...item, title: 'Data training programme' }]).length, 0)
})
test('Amazon must identify the same Indian role with an Apply button and junior requirements', () => {
  const job = {
    job_path: '/en/jobs/123/associate',
    title: 'Associate',
    posted_date: date(-1),
    country_code: 'IND',
    city: 'Mumbai',
    basic_qualifications: 'Graduate',
  }
  const e = amazonPost(job, post)
  const virtual = {
    ...job,
    title: 'Transportation Representative',
    city: 'Virtual',
    normalized_location: 'Telangana, IND',
  }
  assert.equal(amazonPost(virtual, post).location, 'Telangana')
  assert.equal(amazonPost(virtual, post).mode, 'Remote')
  assert.ok(!amazonPost({ ...virtual, description: 'On-site only' }, post))
  const html =
    '<title>Associate - Job ID: 123</title><a id="apply-button" href="https://www.amazon.jobs/en/jobs/123/apply">Apply</a>'
  assert.ok(confirm(e, html))
  assert.ok(!confirm(e, html.replace('123', '789')))
  assert.ok(!confirm(e, html.replace('123/apply', '789/apply')))
  assert.ok(!confirm(e, html.replace('apply-button', 'closed')))
  for (const change of [{ country_code: 'USA' }, { is_manager: true }, { basic_qualifications: '3+ years' }])
    assert.ok(!amazonPost({ ...job, ...change }, post))
})
test('Marriott requires an Indian JobPosting with the same URL and an internship or explicit entry criteria', () => {
  const url = 'https://careers.marriott.com/associate/job/P1-123-0'
  const html =
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'JobPosting',
      title: 'Associate',
      url,
      description: 'No related work experience.',
      jobLocation: [{ address: { addressCountry: 'IN' } }],
    }) +
    '</script><a class="apply-button">Apply</a>'
  assert.ok(hotelMeta(html, url))
  assert.ok(!hotelMeta(html.replace('No related', 'Five years of'), url))
  assert.ok(!hotelMeta(html.replace('"IN"', '"US"'), url))
  assert.ok(!hotelMeta(html, url + '1'))
})
