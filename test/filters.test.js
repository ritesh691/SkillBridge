const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const code = readFileSync(join(__dirname, '../public/app.js'), 'utf8')
const { select, alternatives, indexIndianPlaces } = vm.runInNewContext(
  code.slice(code.indexOf('const city = (p)'), code.indexOf('function emptyResults(')) +
    '; ({select:filterOpportunities, alternatives, indexIndianPlaces})',
)
function role(percent, fields = {}) {
  return {
    title: 'Test engineer',
    createdAt: '2026-01-02T00:00:00.000Z',
    company: 'Example',
    skills: ['Java'],
    location: 'Bengaluru',
    mode: 'On-site',
    type: 'Entry-level job',
    open: true,
    percent,
    ...fields,
  }
}
test('Unknown external status can be explored without calling it open', () => {
  const linked = role(75, { url: 'https://jobs.lever.co/example/123', open: null, listed: true })
  assert.deepEqual([...select([linked, role(75, { open: false })], { min: 50 }).posts], [linked])
})
test('Apply through separates portal, employer and in-app listings even with a type filter', () => {
  const portal = role(75, {
    type: 'Internship',
    url: 'https://internship.aicte-india.org/internships/1-INTERNSHIP_abc',
  })
  const employer = role(50, { url: 'https://www.amazon.jobs/en/jobs/123/associate' })
  const local = role(25, { sourceUrl: portal.url })
  const listings = [portal, employer, local]
  for (const [source, expected] of [
    ['AICTE portal', portal],
    ['Employer site', employer],
    ['SkillBridge', local],
  ]) {
    const { posts } = select(listings, { source })
    assert.equal(posts.length, 1)
    assert.equal(posts[0], expected)
  }
  assert.equal(select(listings, { source: 'AICTE portal', type: ['Entry-level job'] }).posts.length, 0)
})
test('Remote matches national, state and city coverage without changing the work mode or minimum match', () => {
  indexIndianPlaces([{ label: 'Pune, Maharashtra, India' }, { label: 'Noida, Uttar Pradesh, India' }])
  const remote = (location) => role(75, { location, country: 'India', mode: 'Remote' })
  const items = [
    remote('Pan India'),
    remote('All Cities, India'),
    remote('Maharashtra'),
    remote('Mumbai, Maharashtra'),
    remote('Uttar Pradesh'),
    role(80, { location: 'Pune', country: 'India' }),
    { ...remote('India'), percent: 0, type: 'Internship' },
  ]
  const search = { city: 'Pune, India', mode: ['Remote'], min: 25 }
  assert.deepEqual(select(items, search).posts, items.slice(0, 3))
  assert.equal(select(items, { ...search, cities: ['Noida'] }).posts.length, 4)
  assert.equal(select(items, { ...search, city: 'London, United Kingdom' }).posts.length, 0)
  assert.equal(select(items, { ...search, mode: ['On-site'] }).posts.length, 1)
  assert.equal(select(items, { ...search, mode: ['Hybrid'] }).posts.length, 0)
  assert.equal(select(items, { query: 'Remote jobs' }).posts.length, 5)
  assert.equal(select(items, { query: 'WFH internships' }).posts.length, 1)
  assert.equal(select(items, { city: 'Work from home' }).posts.length, 6)
  assert.equal(select(items, { ...search, source: 'AICTE portal' }).posts.length, 0)
})
test('Country and city searches cover all employers, including country-only remote roles', () => {
  const posts = [
    role(25, { location: 'Bangalore - DD', country: 'India' }),
    role(75, { location: 'Bengaluru, KA, India', country: 'India', company: 'Second' }),
    role(50, { location: '', country: 'India', mode: 'Remote' }),
    role(0, { location: 'London', country: 'United Kingdom' }),
    role(100, { location: 'Noida', country: 'India', open: false }),
  ]
  for (const key of ['query', 'city']) {
    assert.equal(select(posts, { [key]: '  INDIA ' }).posts.length, 3)
    assert.equal(select(posts, { [key]: 'Bangalore, India' }).posts.length, 2)
    assert.equal(select(posts, { [key]: 'Bengaluru India', min: 50 }).posts.length, 1)
    assert.equal(select(posts, { [key]: 'United Kingdom', min: 25 }).posts.length, 0)
    assert.equal(select(posts, { [key]: 'Canada' }).posts.length, 0)
  }
  assert.equal(select(posts, { city: 'India', query: 'Second' }).posts.length, 1)
  assert.equal(select(posts, { city: 'India', mode: ['Remote'] }).posts.length, 1)
})
test('New Delhi and Noida can be combined while role, work mode and match stay strict', () => {
  const items = [
    role(25, { location: 'New Delhi', country: 'India', type: 'Internship' }),
    role(50, { location: 'New Delhi, DL, India', country: 'India', mode: 'Hybrid' }),
    role(75, { location: 'Noida, Uttar Pradesh', country: 'India', type: 'Internship', mode: 'Hybrid' }),
    role(0, { location: 'Noida', country: 'India', type: 'Internship', mode: 'Hybrid' }),
    role(100, { location: 'New Delhi', country: 'India', type: 'Internship', mode: 'Hybrid', open: false }),
    role(100, { location: 'New Delhi', country: 'India', type: 'Internship', mode: '' }),
  ]
  const filters = { city: 'New Delhi, India', type: ['Internship'], mode: ['Hybrid'], min: 25 }
  const result = select(items, filters)
  assert.equal(result.posts.length, 0)
  assert.equal(result.options.type.get('Entry-level job'), 1)
  assert.equal(result.options.mode.get('On-site'), 1)
  assert.equal(result.options.mode.get('Not specified'), 1)
  assert.equal(result.options.mode.get('Hybrid') || 0, 0)
  const changes = alternatives(items, filters)
  assert.ok(changes.some((c) => c.label === 'Switch to Noida, India' && c.count === 1))
  assert.ok(changes.some((c) => c.label === 'Any work mode' && c.count === 2))
  for (const c of changes) {
    assert.equal(c.next.min, 25)
    assert.equal(select(items, c.next).posts.length, c.count)
    assert.ok(c.count > 0)
  }
  assert.deepEqual(filters.mode, ['Hybrid'])
  assert.equal(
    select(items, { ...filters, city: 'New Delhi, Delhi, India', mode: ['On-site'] }).posts[0],
    items[0],
  )
  assert.equal(select(items, { ...filters, mode: ['Not specified'] }).posts[0], items[5])
  const both = { ...filters, cities: ['New Delhi, India'], city: 'Noida, India' }
  assert.equal(select(items, both).posts[0], items[2])
  assert.equal(select(items, { ...both, mode: ['On-site', 'Hybrid'] }).posts.length, 2)
  assert.equal(select(items, { ...both, mode: [] }).posts.length, 3)
})
test('Location suggestions and card labels show country once and escape employer text', () => {
  const { locationLabel, locationSuggestions, locationSearch } = vm.runInNewContext(
    code.slice(code.indexOf('const esc ='), code.indexOf('const icons =')) +
      code.slice(code.indexOf('const city = (p)'), code.indexOf('function emptyResults(')) +
      '; ({ locationLabel, locationSuggestions, locationSearch })',
  )
  const posts = ['Bangalore', 'Bengaluru, KA, India', 'Noida, Uttar Pradesh', ''].map((location) => ({
    location,
    country: 'India',
  }))
  assert.deepEqual([...locationSuggestions(posts)], ['India', 'Bengaluru, India', 'Noida, India'])
  assert.equal(locationLabel(posts[1]), 'Bengaluru, KA, India')
  assert.equal(locationLabel(posts[2]), 'Noida, Uttar Pradesh, India')
  assert.equal(locationLabel(posts[3]), 'India')
  const nationwide = { location: 'Pan India', country: 'India', mode: 'Remote' }
  const pune = { location: 'PUNE, MH, India', country: 'India' }
  assert.equal(locationLabel(nationwide), 'Pan India')
  assert.equal(locationLabel(pune), 'Pune, Maharashtra, India')
  assert.deepEqual([...locationSuggestions([nationwide, pune])], ['India', 'Pan India', 'Pune, India'])
  assert.deepEqual(
    [
      ...locationSuggestions([
        { location: 'India', country: 'India', mode: 'Remote' },
        { location: 'Remote (India)', country: 'India', mode: 'Remote' },
      ]),
    ],
    ['India'],
  )
  for (const scope of ['explore', 'staff', 'source']) {
    const html = locationSearch(scope, [...posts, { location: '<unsafe>' }], '"unsafe')
    assert.ok(html.includes('list="' + scope + 'Locations"'))
    assert.ok(html.includes('value="India"'))
    assert.ok(!html.includes('<unsafe>') && !html.includes('value=""unsafe'))
  }
})
test('Minimum match is inclusive and excludes zero, missing and closed scores at 25%+', () => {
  const items = [0, 17, 24, 25, 36, 50, 75, 100, undefined].map((n) => role(n))
  items.push(role(100, { open: false }))
  for (const [min, count] of [
    [0, 9],
    [25, 5],
    [50, 3],
    [75, 2],
    [100, 1],
  ]) {
    const result = select(items, { min: String(min) })
    assert.equal(result.posts.length, count)
    assert.ok(result.posts.every((p) => p.open && (!min || p.percent >= min)))
    assert.deepEqual([...result.counts], [9, 5, 3, 2, 1])
  }
  assert.equal(select(items, { min: '25%' }).posts.length, 5)
})
test('Internship, Hybrid and Lucknow intersect with match, and removing just those filters preserves 25%', () => {
  const items = [
    role(25),
    role(36),
    role(17, { type: 'Internship', mode: 'Hybrid' }),
    role(0, { location: 'Lucknow' }),
  ]
  const filter = { type: ['Internship'], mode: ['Hybrid'], city: 'Lucknow', min: '25' }
  const result = select(items, filter)
  assert.equal(result.posts.length, 0)
  assert.equal(result.counts[0], 0)
  assert.equal(result.anywhere, 2)
  assert.equal(select(items, { ...filter, city: 'All cities' }).best, 17)
  assert.deepEqual(
    [...select(items, { min: filter.min }).posts].map((p) => p.percent),
    [25, 36],
  )
  const combined = {
    min: '25',
    city: 'Lucknow',
    mode: ['Hybrid'],
    type: ['Internship'],
    skill: 'Java',
    query: 'test',
  }
  items.push(role(25, { type: 'Internship', mode: 'Hybrid', location: 'Lucknow' }))
  assert.equal(select(items, combined).posts.length, 1)
  assert.equal(select(items, { ...combined, skill: 'Python' }).posts.length, 0)
})

test('Apply filters shows exact results and keeps other criteria when switching city from an empty list', async () => {
  const nodes = {
    '#sort': { value: 'Newest' },
    '#explorePlace': { value: 'New Delhi, India' },
    '#count': { focus() {}, scrollIntoView() {} },
    '#applyFilters': {},
    '#addCity': {},
    '#activeFilters': { children: [] },
    '#list': {},
    aside: { classList: { remove() {} } },
    dialog: { addEventListener() {} },
    '.skip': { addEventListener() {} },
    main: { querySelectorAll: () => [] },
  }
  const posts = [
    role(50, { title: 'Delhi role', country: 'India', location: 'New Delhi', type: 'Internship' }),
    role(50, {
      title: 'Noida role',
      country: 'India',
      location: 'Noida',
      mode: 'Hybrid',
      type: 'Internship',
    }),
    role(75, { title: 'Different type', country: 'India', location: 'Noida', mode: 'Hybrid' }),
  ]
  const app = vm.runInNewContext(
    code.slice(0, code.lastIndexOf('\nload()')) +
      '\nD={posts,applications:[],resources:[],types:["Internship","Entry-level job"],modes:["Hybrid","On-site"],skills:[],demo:true}; ({submit,action})',
    {
      posts,
      document: { querySelector: (s) => nodes[s], addEventListener() {} },
      window: { addEventListener() {} },
      FormData: class extends URLSearchParams {
        constructor(form) {
          super(form.values)
        }
      },
      lucide: { createIcons() {} },
    },
  )
  const apply = (mode) => app.submit({ id: 'filters', values: { type: 'Internship', mode } })
  await apply('On-site')
  assert.match(nodes['#list'].innerHTML, /Delhi role/)
  assert.equal(nodes['#applyFilters'].textContent, 'Apply filters (1)')
  await apply('Hybrid')
  assert.equal(nodes['#count'].textContent, '0 opportunities')
  const suggestion = nodes['#list'].innerHTML.match(
    /data-act="change-filter" data-id="(\d+)">Switch to Noida, India \(1\)/,
  )
  assert.ok(suggestion)
  await app.action('change-filter', suggestion[1])
  assert.equal(nodes['#count'].textContent, '1 opportunity')
  assert.match(nodes['#list'].innerHTML, /Noida role/)
  assert.doesNotMatch(nodes['#list'].innerHTML, /Delhi role|Different type/)
  assert.match(nodes['#activeFilters'].innerHTML, /Remove filter Hybrid/)
  await app.action('remove-filter', '0')
  assert.doesNotMatch(nodes['#activeFilters'].innerHTML, /Remove filter Internship/)
  assert.match(nodes['#activeFilters'].innerHTML, /Remove filter Hybrid/)
  assert.equal(nodes['#count'].textContent, '2 opportunities')
})
