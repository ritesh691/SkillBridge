const { test } = require('node:test')
const assert = require('node:assert/strict')
const { isRolePage, isFresh, workplaceFromPage } = require('../verify')
const { createHash } = require('node:crypto')
const url = 'https://jobs.lever.co/example/123'
const record = {
  url,
  source: 'example',
  title: 'Graduate Engineer',
  company: 'Example',
  pageChecked: true,
  checkedAt: new Date().toISOString(),
  _id: 'ext-' + createHash('sha256').update(url).digest('hex').slice(0, 24),
}
test('The exact job title and an application control must be present on the employer page', () => {
  const page = '<title>Example - Graduate Engineer</title><a href="/123/apply">Apply for this job</a>'
  assert.equal(isRolePage(record, url, page), true)
  assert.equal(isRolePage(record, url, '<title>Graduate Engineer</title>'), false)
  assert.equal(isRolePage(record, url, page.replace('Graduate Engineer', 'Other position')), false)
  assert.equal(isRolePage(record, url, page + 'This job has expired'), false)
  assert.equal(isRolePage(record, 'https://unrelated.example/123', page), false)
})
test('Unconfirmed, tampered, stale and expired postings are excluded', () => {
  assert.ok(isFresh(record))
  for (const change of [
    { url: 'https://example.org' },
    { pageChecked: false },
    { deadline: '2020-01-01' },
    { checkedAt: '2020-01-01' },
    { checkedAt: 'invalid' },
    { _id: 'unknown' },
  ])
    assert.ok(!isFresh({ ...record, ...change }))
})
test('Read the explicit SmartRecruiters workplace tag and leave missing modes unspecified', () => {
  for (const [tag, label] of [
    ['on_site', 'On-site'],
    ['hybrid', 'Hybrid'],
    ['remote', 'Remote'],
  ])
    assert.equal(
      workplaceFromPage(
        '<spl-job-location address="New Delhi" workplaceType="' + tag + '"></spl-job-location>',
      ),
      label,
    )
  assert.equal(workplaceFromPage('<p>We also have remote and hybrid teams</p>'), undefined)
  assert.equal(workplaceFromPage('<spl-job-location workplaceType=""></spl-job-location>'), undefined)
})
