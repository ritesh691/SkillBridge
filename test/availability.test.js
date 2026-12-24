const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { listing, desktopFeed } = require('../openings')
const { post, sync } = require('../scripts/sync')
const { portalPost, confirm, internships } = require('../scripts/partners')
const { isRolePage } = require('../verify')
const hour = 3600000
test('Guest matches and application notes stay local and reject outdated listings', () => {
  const code = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8')
  const store = new Map()
  const row = {...listing(employer), listed: true, skills: ['JavaScript','Node.js','MongoDB','Git']}
  const D = {posts: [row], skills: row.skills}
  const context = {
    D, filter: {}, findPost: id => id === row._id ? row : null,
    dialog: {close() {}}, render() {}, go() {}, toast() {}, checkNow: Date.now,
    localStorage: {getItem: k => store.get(k), setItem: (k,v) => store.set(k,v)},
  }
  const ui = vm.runInNewContext(code.slice(code.indexOf('const browserKey'), code.indexOf('const savedByUser')) +
    ';({browserAction,browserPreferences})', context)
  const prefs = () => ui.browserPreferences(D.skills)
  ui.browserAction('skills', '', row.skills.slice(0,3))
  assert.equal(row.percent,75)
  assert.deepEqual([...row.missing], ['Git'])
  ui.browserAction('save', row._id)
  assert.deepEqual([...prefs().externalSaved], [row._id])
  ui.browserAction('log', row._id)
  ui.browserAction('log', row._id)
  assert.equal(prefs().externalLog.length,1)
  assert.equal(prefs().externalLog[0].status,undefined)
  ui.browserAction('removeLog', row._id)
  D.checksOutdated = true
  assert.throws(() => ui.browserAction('log', row._id), /Refresh/)
  assert.equal(prefs().externalLog.length,0)
})
const day = (n) => new Date(Date.now() + n * 24 * hour).toISOString().slice(0, 10)
const item = {
  id: '1-INTERNSHIP_123abc',
  companyId: 'test',
  title: 'Web development intern',
  organization: 'Example',
  location: 'Delhi',
  mode: 'Remote',
  openings: 7,
  verified: true,
  isOpen: true,
  postedDate: day(-2),
  deadline: day(6),
  sourceLabel: 'tulip',
  responsibilities: 'Build and test web interfaces.',
  details: { startDate: day(8) },
}
const url = 'https://internship.aicte-india.org/internships/' + item.id
const html =
  '<title>Internship by Example | National Internship Portal</title><meta property="og:url" content="' +
  url +
  '">'
const record = confirm(portalPost(item, item, post), html)
const check = record.portalCheck
const employer = {
  ...post(
    'Example',
    item.title,
    'Delhi',
    'Remote',
    'https://jobs.lever.co/example/123',
    day(-1),
    'Build websites.',
  ),
  pageChecked: true,
  checkedAt: record.checkedAt,
  source: 'example',
}
const now = Date.parse(record.checkedAt)
test('Desktop mirrors public revisions, Remote filters and source timestamps without forwarding account data', async () => {
  const posts = [record, employer].map(row => ({ ...listing(row), listed: true }))
  const data = { publicOnly: true, demo: false, user: null, feedState: 'checking', revision: 1, posts }
  let downloads = 0
  const calls = []
  const feed = desktopFeed(async (url, options) => {
    calls.push([url, options.credentials, options.redirect, options.headers, options.body])
    if (url.endsWith('/feed-revision')) return Response.json({ revision: data.revision })
    downloads++
    return Response.json(data)
  })
  await Promise.all([feed.ensure(), feed.ensure()])
  await feed.ensure()
  assert.equal(downloads, 1)
  assert.deepEqual(calls, ['public-feed', 'feed-revision'].map(route =>
    ['https://skillbridge-ritesh691.onrender.com/api/' + route, 'omit', 'error', undefined, undefined]))
  assert.deepEqual(feed.getFeed().filter(p => p.mode === 'Remote').map(p => p._id), posts.map(p => p._id))
  assert.deepEqual(feed.getFeed().map(p => p.availability), posts.map(p => p.availability))
  data.revision++
  data.posts = [posts[1]]
  data.feedState = 'ready'
  await feed.ensure()
  assert.equal(feed.revision(), 2)
  assert.equal(downloads, 2)
  assert.deepEqual(feed.getFeed().map(p => p._id), [posts[1]._id])
  data.revision++
  data.demo = true
  await feed.ensure()
  assert.deepEqual(feed.getFeed(), [])
  assert.equal(feed.state(), 'unavailable')
})
test('Desktop rejects tampering and clears results on outage, then recovers from the public source', async () => {
  const valid = { ...listing(record), listed: true }
  const data = { publicOnly: true, demo: false, user: null, revision: 3, feedState: 'ready',
    posts: [valid, { ...valid, url: 'https://untrusted.example/job' },
      { ...valid, availability: { ...valid.availability, expiresAt: day(-1) } },
      { ...valid, availability: { ...valid.availability, status: 'unknown' } }] }
  let offline = false
  const feed = desktopFeed(async () => {
    if (offline) throw Error('Network failure')
    return Response.json(data)
  })
  await feed.ensure()
  assert.equal(feed.getFeed().length, 1)
  offline = true
  await feed.ensure()
  assert.deepEqual(feed.getFeed(), [])
  assert.equal(feed.state(), 'unavailable')
  offline = false
  await feed.ensure()
  assert.equal(feed.getFeed().length, 1)
  assert.equal(feed.revision(), 3)
})
test('Only matching portal catalogue, detail and page evidence produce advertised counts', () => {
  const out = listing(record, now)
  assert.equal(out.portalCheck, undefined)
  assert.deepEqual(out.availability, {
    source: 'AICTE National Internship Portal',
    url,
    checkedAt: check.checkedAt,
    status: 'open',
    advertisedOpenings: 7,
    evidence: 'portal',
    expiresAt: new Date(Date.parse(check.checkedAt) + 12 * hour).toISOString(),
  })
  const conflict = confirm(portalPost(item, { ...item, openings: 4 }, post), html)
  assert.equal(listing(conflict).availability.advertisedOpenings, null)
  for (const n of [0, -1, 0.5, 101, NaN, Infinity, undefined, null, '7', true]) {
    assert.equal(portalPost(item, { ...item, openings: n }, post), undefined)
    const out = listing({ ...record, portalCheck: { ...check, openings: n } }, now)
    assert.equal(out.availability.advertisedOpenings, null)
  }
})
test('Legacy, failed, stale, wrong-ID and employer page checks never infer seats or status', () => {
  for (const row of [
    { ...record, portalCheck: undefined },
    { ...record, checkFailed: true },
    { ...record, portalCheck: { ...check, id: 'other' } },
    { ...record, portalCheck: { ...check, isOpen: 'true' } },
    { ...record, portalCheck: { ...check, checkedAt: 'bad' } },
    { ...record, portalCheck: { ...check, checkedAt: new Date(now + hour).toISOString() } },
    { ...employer, portalCheck: check, openings: 500, applications: 2 },
  ]) {
    const { availability: a } = listing(row, now)
    assert.equal(a.status, 'unknown')
    assert.equal(a.advertisedOpenings, null)
  }
  assert.equal(listing(employer, now).availability.source, 'Lever')
  assert.equal(listing(record, now + 12 * hour).availability.status, 'unknown')
  assert.equal(listing(record, now + 12 * hour).availability.advertisedOpenings, null)
  assert.equal(listing(record, now + 24 * hour), undefined)
  assert.equal(listing({ ...record, deadline: new Date(now - 1).toISOString() }, now), undefined)
  assert.equal(listing({ ...record, portalCheck: { ...check, isOpen: false } }, now), undefined)
})
test('Explicit closure overrides matching metadata and Apply buttons', () => {
  for (const notice of [
    'Applications are closed',
    'This internship is no longer available',
    'This position has been filled',
    'No longer accepting applications',
  ]) {
    assert.equal(confirm(record, html + notice), undefined)
    assert.equal(
      isRolePage(employer, employer.url, '<title>Web development intern</title>Apply for this job ' + notice),
      false,
    )
  }
})
function temporary(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-feed-'))
  const snapshot = path.join(folder, 'feed.json')
  fs.writeFileSync(snapshot, JSON.stringify([record, employer]))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  return snapshot
}
test('Total outage revokes positive evidence without advancing timestamps, recovery replaces it', async (t) => {
  const snapshot = temporary(t)
  const read = () => JSON.parse(fs.readFileSync(snapshot, 'utf8'))
  await assert.rejects(
    sync({
      snapshot,
      sources: [
        async () => {
          throw Error('Simulated outage')
        },
      ],
    }),
    /No pages confirmed/,
  )
  const cached = read()[0]
  assert.equal(cached.checkedAt, record.checkedAt)
  assert.equal(cached.portalCheck, undefined)
  assert.equal(listing(cached).availability.evidence, 'failed')
  assert.equal(listing(cached).availability.status, 'unknown')
  await sync({ snapshot, sources: [async () => [record]] })
  assert.equal(listing(read()[0]).availability.advertisedOpenings, 7)
  await sync({ snapshot, sources: [async () => [employer], async () => []] })
  assert.ok(!read().some((row) => row.url === url))
})
test('Catalogue or detail closure is excluded even when every other source fails', async (t) => {
  for (const isOpen of [true, false]) {
    const snapshot = temporary(t)
    const source = (opts) =>
      internships({
        ...opts,
        get: async (route) =>
          route.includes('?')
            ? { page: 1, totalPages: 1, items: [{ ...item, isOpen }] }
            : { item: { ...item, isOpen: false } },
      })
    await assert.rejects(sync({ snapshot, sources: [source] }), /No pages confirmed/)
    assert.deepEqual(
      JSON.parse(fs.readFileSync(snapshot, 'utf8')).map((p) => p.url),
      [employer.url],
    )
  }
})
const script = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8')
test('Details link the source, show IST and expire in place, including after a revision or request failure', async () => {
  const p = listing(record, now)
  const D = { posts: [p], revision: 1 }
  const node = {
    dataset: { until: Date.parse(p.availability.expiresAt), evidence: p._id },
    classList: { contains: () => false },
  }
  const context = {
    D,
    page: 'explore',
    dialog: { open: true },
    busy: false,
    main: { querySelector: () => null },
    viaPortal: (p) => (p.url || p.sourceUrl) === url,
    destination: () => 'Employer site',
    esc: String,
    document: { querySelectorAll: () => [node] },
    findPost: () => p,
    $: () => null,
    api: async () => ({ revision: 2 }),
  }
  const ui = vm.runInNewContext(
    script.slice(script.indexOf('const checkTime ='), script.indexOf('function opportunityTable(')) +
      ';({sourceFacts,expireEvidence,checkRevision})',
    context,
  )
  const full = ui.sourceFacts(p)
  for (const label of [
    '7 advertised openings',
    'Open at last check',
    'Remaining seats are unknown',
    'AICTE National Internship Portal',
    url,
    check.checkedAt,
    'IST',
  ])
    assert.ok(full.includes(label), label)
  assert.match(ui.sourceFacts({ ...p, url: undefined, sourceUrl: url }), /7 advertised/)
  assert.match(ui.sourceFacts(listing(employer)), /Seat count unavailable.*Status unknown/)
  assert.doesNotMatch(ui.sourceFacts({ ...p, url: employer.url }), /7 advertised|Open at last check/)
  assert.match(ui.sourceFacts({}), /unavailable/)
  for (const kind of ['expired', 'changed', 'offline']) {
    D.clockOffset = kind === 'expired' ? 12 * hour : 0
    D.checksOutdated = false
    D.newSnapshot = false
    node.outerHTML = full
    if (kind === 'offline')
      context.api = async () => {
        throw Error('offline')
      }
    if (kind === 'expired') ui.expireEvidence()
    else await ui.checkRevision()
    assert.doesNotMatch(node.outerHTML, /7 advertised|Open at last check/)
    assert.match(node.outerHTML, /Seat count unavailable.*Status unknown/)
  }
  // A new snapshot should also withdraw closed roles from an idle Explore tab.
  let reloaded = false
  context.load = () => { reloaded = true }
  context.api = async () => ({ revision: 2 })
  D.checksOutdated = false
  context.dialog.open = false
  await ui.checkRevision()
  assert.equal(reloaded, true)
})
