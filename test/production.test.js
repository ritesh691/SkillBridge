const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { configuration, productionTransport } = require('../deployment')
const { runtimeFeed } = require('../openings')
const { post, collect } = require('../scripts/sync')
const { createApp } = require('../server')
const mongoose = require('mongoose')

const pilot = {
  NODE_ENV: 'production',
  PUBLIC_LISTINGS_ONLY: 'true',
  AUTO_SYNC: 'true',
  TRUST_PROXY: '1',
  PORT: '10000',
  RENDER: 'true',
}
function fixture() {
  return {
    ...post(
      'Test organisation',
      'Engineering intern',
      'Delhi',
      'Remote',
      'https://jobs.lever.co/example/123',
      new Date().toISOString(),
      'Work with JavaScript, HTML and CSS.',
    ),
    source: 'example',
    pageChecked: true,
    checkedAt: new Date().toISOString(),
  }
}
test('Production configuration fails closed for missing settings and demo targets', () => {
  assert.deepEqual(configuration(pilot), {
    production: true,
    publicOnly: true,
    profile: 'pilot',
    host: '0.0.0.0',
    port: 10000,
    proxy: true,
  })
  assert.throws(() => configuration(pilot, undefined, true), /demo/)
  for (const override of [
    { TRUST_PROXY: '0' },
    { NODE_ENV: 'development' },
    { PORT: '-2' },
    { HOST: '127.0.0.1' },
    { SYNC_PROFILE: 'demo' },
    { AUTO_SYNC: 'false' },
    { PUBLIC_LISTINGS_ONLY: 'no' },
  ])
    assert.throws(() => configuration({ ...pilot, ...override }))
  const full = { ...pilot, PUBLIC_LISTINGS_ONLY: 'false', PUBLIC_ORIGIN: 'https://portal.example.org' }
  assert.throws(() => configuration(full), /SESSION_SECRET/)
  const config = { ...full, SESSION_SECRET: 'test fixture only - do not use in a real deployment' }
  assert.throws(() => configuration({ ...config, PUBLIC_ORIGIN: 'http://portal.example.org' }), /HTTPS/)
  assert.throws(() => configuration({ ...config, SESSION_SECRET: 'x'.repeat(48) }), /high-entropy/)
  const atlas = 'mongodb+srv://fixture:invalid@cluster.mongodb.net/'
  for (const uri of [
    undefined,
    'mongodb://127.0.0.1:27018/skillbridge_demo',
    atlas,
    atlas + 'skillbridge_demo',
    atlas + 'test',
    atlas + 'production?tls=false',
    atlas + 'production?tlsInsecure=true',
    atlas + 'production?tlsAllowInvalidCertificates=true',
  ])
    assert.throws(() => configuration(config, uri), /Atlas/)
  assert.equal(configuration(config, atlas + 'production').origin, full.PUBLIC_ORIGIN)
})
test('Production transport requires HTTPS and same-origin account changes', () => {
  const origin = 'https://portal.example.org'
  const guard = productionTransport({ origin })
  function attempt(secure, method, sent) {
    const res = {
      status(n) {
        return { json: () => n }
      },
    }
    return guard({ secure, method, get: () => sent }, res, () => 200)
  }
  assert.equal(attempt(false, 'GET'), 403)
  assert.equal(attempt(true, 'GET'), 200)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(attempt(true, method, undefined), 403)
    assert.equal(attempt(true, method, 'https://different.example.org'), 403)
    assert.equal(attempt(true, method, origin), 200)
  }
})
test('Cold hosted feeds never fall back to checked-in records, expired evidence or a failed check', async () => {
  const fresh = fixture()
  const stale = { ...fresh, checkedAt: new Date(Date.now() - 13 * 3600000).toISOString() }
  let reads = 0
  const feed = runtimeFeed('pilot', async () => {
    if (++reads > 1) throw Error('Simulated failure')
    return {
      confirmed: 1,
      next: [fresh, stale, { ...fresh, checkFailed: true }, { ...fresh, pageChecked: false }],
    }
  })
  const v = feed.revision()
  assert.deepEqual(feed.getFeed(), [])
  await Promise.all([feed.refresh(), feed.refresh()])
  assert.equal(reads, 1)
  assert.ok(feed.revision() > v)
  assert.equal(feed.getFeed().length, 1)
  assert.equal(feed.state(), 'ready')
  await feed.refresh()
  assert.equal(feed.state(), 'unavailable')
  assert.deepEqual(feed.getFeed(), [])
})
test('Cold start publishes checked roles before slow sources, then merges jobs without duplicates', async () => {
  const internship = fixture()
  const job = {
    ...post('Second employer', 'Junior engineer', 'Pune', 'On-site',
      'https://jobs.lever.co/example/456', new Date().toISOString(), 'Develop software with SQL.'),
    source: 'example', pageChecked: true, checkedAt: new Date().toISOString(),
  }
  const slow = Promise.withResolvers()
  const first = Promise.withResolvers()
  const feed = runtimeFeed('pilot', (previous, publish) =>
    collect(previous, [
      async () => [internship, { ...job, pageChecked: false }],
      async () => slow.promise,
    ], (rows) => {
      publish(rows)
      first.resolve()
    }),
  )
  const done = feed.refresh()
  await first.promise
  const initial = feed.revision()
  assert.equal(feed.state(), 'checking')
  assert.deepEqual(feed.getFeed().map(p => p.type), ['Internship'])
  slow.resolve([internship, job])
  await done
  assert.equal(feed.state(), 'ready')
  assert.ok(feed.revision() > initial)
  assert.deepEqual(feed.getFeed().map(p => p.type).sort(), ['Entry-level job', 'Internship'])
  assert.ok(feed.getFeed().every(p => p.availability.status === 'unknown'))
})
test('A later source exclusion retracts a previously discovered listing', async () => {
  const row = fixture()
  const seen = []
  const later = Promise.withResolvers()
  const result = await collect([], [
    async () => [row],
    async ({ exclude }) => {
      await later.promise
      exclude(row.url)
      return []
    },
  ], (rows) => {
    seen.push(rows.length)
    later.resolve()
  })
  assert.deepEqual(seen, [1, 0])
  assert.equal(result.confirmed, 0)
  assert.deepEqual(result.next, [])
})
test('Public pilot serves static assets and external applications without accounts, sessions or MongoDB', async (t) => {
  const env = process.env
  process.env = { ...pilot }
  t.after(() => {
    process.env = env
  })
  const row = fixture()
  let active = true
  const feed = runtimeFeed('pilot', async () =>
    active ? { confirmed: 1, next: [row] } : { confirmed: 0, next: [row] },
  )
  await assert.rejects(createApp(undefined, true), /demo/)
  const app = await createApp(undefined, false, feed)
  const listener = app.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  t.after(() => listener.close())
  const base = 'http://127.0.0.1:' + listener.address().port
  function request(route, method = 'GET') {
    return fetch(base + route, { method, headers: { 'X-Forwarded-Proto': 'https' } })
  }
  assert.equal(mongoose.connection.readyState, 0)
  assert.equal(app.locals.store, undefined)
  assert.equal((await fetch(base + '/healthz')).status, 200)
  assert.equal((await fetch(base + '/api/dashboard')).status, 403)
  assert.equal((await request('/readyz')).status, 503)
  assert.equal((await (await request('/api/dashboard')).json()).posts.length, 0)
  await feed.refresh()
  assert.equal((await request('/readyz')).status, 200)
  for (const path of ['/', '/icons.js', '/app.js', '/jakarta.woff2', '/api/institutions?q=rkgit'])
    assert.equal((await request(path)).status, 200, path)
  const r = await request('/api/dashboard')
  assert.equal(r.headers.get('cache-control'), 'no-store')
  assert.ok(r.headers.get('content-security-policy'))
  assert.ok(r.headers.get('strict-transport-security'))
  assert.equal(r.headers.get('set-cookie'), null)
  assert.equal(r.headers.get('x-powered-by'), null)
  const data = await r.json()
  assert.equal(data.publicOnly, true)
  assert.equal(data.demo, false)
  assert.equal(data.user, null)
  assert.deepEqual(data.applications, [])
  assert.equal(data.posts.length, 1)
  assert.equal(data.posts[0].url, row.url)
  assert.equal(data.posts[0].availability.status, 'unknown')
  const publicFeed = await request('/api/public-feed')
  assert.equal(publicFeed.headers.get('set-cookie'), null)
  assert.deepEqual((await publicFeed.json()).posts, data.posts)
  for (const path of [
    '/api/register',
    '/api/login',
    '/api/posts',
    '/api/posts/123/apply',
    '/api/external/' + row._id + '/log',
  ])
    assert.equal((await request(path, 'POST')).status, 404, path)
  for (const path of ['/.env', '/data/openings.json', '/scripts/seed.js', '/api/report', '/server.js'])
    assert.equal((await request(path)).status, 404, path)
  active = false
  await feed.refresh()
  assert.equal((await request('/readyz')).status, 503)
  assert.equal((await (await request('/api/dashboard')).json()).posts.length, 0)
})
