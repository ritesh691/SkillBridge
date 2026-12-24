const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { randomUUID } = require('node:crypto')
const mongoose = require('mongoose')
const { createApp } = require('../server')
const { User } = require('../models')
const directory = require('../institutions')
const { listing } = require('../openings')
const { post } = require('../scripts/sync')
test('Normal portal uses real directory, private accounts and separate external logs', async (t) => {
  const name = 'skillbridge_check_' + randomUUID().replaceAll('-', '')
  // Offline, time-relative fixtures ensure the external and direct paths always run.
  const rows = ['one', 'two'].map((key) =>
    listing({
      ...post(
        'Fixture ' + key,
        'Software engineer intern',
        'Delhi',
        'Remote',
        'https://jobs.lever.co/example/' + key,
        new Date().toISOString(),
        'Use JavaScript and Git.',
      ),
      source: 'example',
      checkedAt: new Date().toISOString(),
      pageChecked: true,
    }),
  )
  let current = rows
  const getFeed = () => current
  const app = await createApp('mongodb://127.0.0.1:27018/' + name, false, { getFeed, revision: () => 1 })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await app.locals.store.close()
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  let cookie = ''
  async function request(route, method = 'GET', data = {}, status = 200) {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
      method,
      body: method === 'GET' ? undefined : JSON.stringify(data),
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-SkillBridge': '1' },
    })
    const body = await r.json()
    assert.equal(r.status, status, route + ' ' + (body.error || ''))
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    return body
  }
  const guest = await request('dashboard')
  assert.equal(guest.user, null)
  assert.equal(guest.demo, false)
  assert.ok(guest.institutionCount > 70000)
  assert.ok(guest.posts.every((p) => p.url?.startsWith('https://') && p.percent === undefined))
  assert.equal(guest.posts.length, getFeed().length)
  assert.equal((await request('feed-revision')).revision, guest.revision)
  for (const p of guest.posts) {
    assert.equal(p.listed, true)
    assert.equal(p.availability.url, p.url)
    assert.equal(p.open, p.availability.status === 'open' ? true : null)
    if (p.availability.status !== 'open') assert.equal(p.availability.advertisedOpenings, null)
    assert.equal(p.portalCheck, undefined)
  }
  assert.ok(guest.posts.every((p) => p.country === 'India'))
  const college = directory.byCode('U-0306')
  assert.ok((await request('institutions?q=iit%20bombay')).includes(college))
  const lookup = (q, offset = 0) =>
    request('institutions?details=1&offset=' + offset + '&q=' + encodeURIComponent(q))
  await t.test('Campus PIN is separate from AISHE, and search covers all pages', async () => {
    for (const q of [
      'rkgit',
      'rkgit college',
      'R.K.G.I.T.',
      'RKGIT college Ghaziabad',
      'RKGIT Ghaziabad',
      'C-46385',
      '201017',
      'raj kumar goel institute of technology',
    ]) {
      const { rows } = await lookup(q)
      assert.equal(rows[0].code, 'C-46385', q)
      assert.equal(rows[0].pin, '201017')
      assert.equal(rows[0].pinSource, 'https://rkgit.edu.in/contactus/')
    }
    const { rows } = await lookup('rkgit')
    assert.equal(rows.find((r) => r.code === 'S-19970').pin, '201003')
    assert.equal(rows.find((r) => r.code === 'C-46391').pin, '201003')
    assert.ok(rows.every((r) => !r.name.includes(r.code)))
    assert.ok((await lookup('201017')).rows.every((r) => r.pin === '201017'))
    assert.equal((await lookup('C-52604')).rows[0].pin, '362520')
    const first = await lookup('Ghaziabad')
    assert.ok(first.total > 100)
    assert.equal(first.rows.length, 20)
    const second = await lookup('Ghaziabad', 20)
    assert.equal(new Set([...first.rows, ...second.rows].map((r) => r.code)).size, 40)
    assert.ok([...first.rows, ...second.rows].some((r) => r.pin === null))
    assert.equal((await lookup('000000')).total, 0)
  })
  await t.test(
    'Every institution is browsable by category, including private colleges and universities',
    async () => {
      const browse = (group = '', q = '', offset = 0) =>
        request('institutions?details=1&browse=1&' + new URLSearchParams({ group, q, offset }))
      const all = await browse()
      assert.equal(all.total, guest.institutionCount)
      assert.equal(all.rows.length, 20)
      const secondPage = await browse('', '', 20)
      assert.equal(new Set([...all.rows, ...secondPage.rows].map((r) => r.code)).size, 40)
      let count = 0
      for (const group of Object.keys(guest.institutionGroups)) {
        const page = await browse(group)
        assert.ok(page.total > 0)
        count += page.total
      }
      assert.equal(count, all.total)
      const main = (await browse('private', 'RKGIT College')).rows[0]
      assert.equal(main.applicationName, 'Raj Kumar Goel Institute of Technology')
      assert.equal(main.district, 'Ghaziabad')
      assert.equal(main.pin, '201017')
      assert.match(main.management, /^Private/)
      assert.equal((await browse('government', 'RKGIT')).total, 0)
      const gov = await browse('government', 'Government Engineering College')
      assert.ok(gov.rows.length > 0)
      assert.ok(
        gov.rows.every((row) => /^(State Government|Central Government|Local Body)$/.test(row.management)),
      )
      assert.equal((await browse('university', 'University of Delhi')).rows[0].code, 'U-0120')
      assert.equal((await browse('university', 'iit bombay college')).rows[0].code, 'U-0306')
      assert.equal((await browse('standalone', 'RKGIT College of Pharmacy')).rows[0].code, 'S-19970')
    },
  )
  const creds = {
    name: 'Registration check',
    email: 'student@example.org',
    password: 'test#Only912',
    college,
  }
  await request('login', 'POST', { email: 'student@skillbridge.test', password: 'BridgeDemo!42' }, 401)
  await request('register', 'POST', { ...creds, college: 'Unknown campus' }, 400)
  await request('register', 'POST', creds)
  const fresh = await request('dashboard')
  assert.equal(fresh.user.name, creds.name)
  assert.equal(fresh.user.college, college)
  assert.equal(fresh.user.institution.pin, '400076')
  assert.deepEqual(fresh.applications, [])
  assert.deepEqual(fresh.user.skills, [])
  assert.equal(await User.countDocuments(), 1)
  const p = fresh.posts[0]
  assert.ok(p.skills.length && p.availability.expiresAt)
  {
    await request('profile', 'PUT', { ...creds, links: [], year: 2029, degree: 'B.Tech', skills: p.skills })
    const updated = await request('dashboard')
    assert.equal(updated.posts.find((j) => j._id === p._id).percent, 100)
    const safe = await request('public-feed')
    assert.equal(safe.user, null)
    assert.equal(safe.publicOnly, true)
    assert.equal(safe.applications, undefined)
    assert.deepEqual(safe.posts.map(j => j._id), rows.map(j => j._id))
    assert.ok(safe.posts.every(j => j.url && j.percent === undefined && j.missing === undefined))
    const route = 'external/' + p._id
    await request(route + '/save', 'PUT', { saved: true })
    await request(route + '/log', 'POST')
    await request(route + '/log', 'POST', {}, 409)
    const tracked = await request('dashboard')
    assert.equal(tracked.user.externalLog.length, 1)
    assert.deepEqual(tracked.user.externalSaved, [p._id])
    assert.deepEqual(tracked.applications, [])
    await request(route + '/log', 'DELETE')
    assert.equal((await request('dashboard')).user.externalLog.length, 0)
  }
  await request('profile', 'PUT', {
    ...creds,
    degree: 'B.Tech',
    year: 2028,
    links: [],
    skills: ['Git'],
    college: 'C-46385',
    pin: '999999',
  })
  const updatedProfile = (await request('dashboard')).user
  assert.equal(updatedProfile.college, directory.byCode('C-46385'))
  assert.equal(updatedProfile.institution.pin, '201017')
  assert.equal(updatedProfile.institution.code, 'C-46385')
  await request('logout', 'POST')
  assert.equal((await request('dashboard')).user, null)
  await request('login', 'POST', creds)
  assert.equal((await request('dashboard')).user.name, creds.name)
  await t.test('Direct recruiter publishing requires the correct current employer listing', async () => {
    await request('logout', 'POST')
    const email = 'recruiter@example.org'
    await User.create({
      role: 'recruiter',
      name: 'Recruiter test',
      employer: p.company,
      email,
      password: await require('bcrypt').hash(creds.password, 10),
    })
    await request('login', 'POST', { email, password: creds.password })
    const draft = {
      company: 'Incorrect',
      country: 'Incorrect',
      title: 'Incorrect',
      description: 'Test description',
      mode: 'Remote',
      deadline: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      skills: p.skills,
    }
    await request('posts', 'POST', draft, 403)
    current = rows.map((row) => ({ ...row, availability: { ...row.availability, expiresAt: null } }))
    await request('posts', 'POST', { ...draft, sourceKey: p._id }, 403)
    current = rows
    const other = fresh.posts.find((j) => j.company !== p.company)
    if (other) await request('posts', 'POST', { ...draft, sourceKey: other._id }, 403)
    const created = await request('posts', 'POST', { ...draft, sourceKey: p._id }, 201)
    assert.equal(created.title, p.title)
    assert.equal(created.company, p.company)
    assert.equal(created.country, p.country)
    assert.equal(created.location, p.location)
    assert.equal((await request('dashboard')).posts[0].country, p.country)
    assert.equal(created.sourceUrl, p.url)
    await request('logout', 'POST')
    const board = await request('dashboard')
    const attached = board.posts.find((j) => j._id === created._id)
    assert.equal(attached.country, p.country)
    assert.deepEqual(attached.availability, p.availability)
    assert.equal(board.posts.filter((j) => j.url === p.url || j.sourceUrl === p.url).length, 1)
    await request('login', 'POST', creds)
    const apply = 'posts/' + created._id + '/apply'
    current = []
    await request(apply, 'POST', {}, 409)
    current = rows
    await request(apply, 'POST', {}, 201)
    await request(apply, 'POST', {}, 409)
    assert.equal((await request('dashboard')).applications[0].status, 'Applied')
  })
})
