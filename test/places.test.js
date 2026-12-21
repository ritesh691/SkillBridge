const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const labels = require('../public/places.json')
const source = readFileSync(join(__dirname, '../public/app.js'), 'utf8')
const openings = require('../data/openings.json')

function app(posts, user = null) {
  const requests = [],
    copied = []
  const dialog = { open: true, querySelector: () => ({ focus() {} }), addEventListener() {} }
  const input = {
    isConnected: true,
    focus() {},
    select() {
      this.selected = true
    },
  }
  const choices = {
    replaceChildren() {
      this.innerHTML = ''
    },
  }
  const status = {}
  const elements = { dialog, '#placeStatus': status, '#currentPlace': input, '#placeChoices': choices }
  const clipboard = { writeText: async (value) => copied.push(value) }
  const api = vm.runInNewContext(
    source.slice(0, source.lastIndexOf('\nload()')) +
      '\nU=user;D={posts,applications:[],resources:[],institutionCount:71473,institutionGroups:{private:"Private colleges",government:"Government colleges",university:"Universities"}};({employerPage,card,details,action,searchPlace,copyPlace,institutionField})',
    {
      posts,
      user,
      document: { querySelector: (s) => elements[s] || { addEventListener() {} }, addEventListener() {} },
      window: { addEventListener() {} },
      lucide: { createIcons() {} },
      navigator: { clipboard },
      fetch: async (url) => {
        requests.push(url)
        return { ok: true, json: async () => labels }
      },
    },
  )
  return { ...api, dialog, status, input, requests, choices, clipboard, copied }
}
test('Every employer card and details page offer location search with the original destination', () => {
  const ui = app(openings)
  assert.ok(openings.length)
  for (const p of openings) {
    assert.match(ui.card(p), /data-act="employer"/)
    for (const open of [ui.employerPage, ui.details]) {
      ui.dialog.innerHTML = ''
      open(p._id)
      assert.match(ui.dialog.innerHTML, /id="currentPlace"/)
      assert.match(ui.dialog.innerHTML, /Find your institution/)
      assert.match(ui.dialog.innerHTML, /data-browse-colleges/)
      if (new URL(p.url).hostname === 'jobs.smartrecruiters.com') {
        assert.match(ui.dialog.innerHTML, /Easy Apply \(top\).*resume or CV/)
        assert.match(ui.dialog.innerHTML, /Resume \(bottom\).*My_Resume\.pdf/)
        assert.match(ui.dialog.innerHTML, /id="resumeHeading"[\s\S]*View &amp; apply on employer site/)
      } else assert.doesNotMatch(ui.dialog.innerHTML, /id="resumeHeading"/)
      assert.ok(ui.dialog.innerHTML.includes('href="' + p.url.replaceAll('&', '&amp;') + '"'))
      assert.match(ui.dialog.innerHTML, /rel="noopener noreferrer"/)
    }
  }
  assert.deepEqual(ui.requests, [])
})
test('Job applications separate the saved college from home and job locations without changing profiles', async () => {
  const institution = {
    code: 'C-46385',
    name: 'Raj Kumar Goel Institute of Technology (RKGIT)',
    applicationName: 'Raj Kumar Goel Institute of Technology',
    district: 'Ghaziabad',
    state: 'Uttar Pradesh',
    pin: '201017',
  }
  const user = { role: 'student', institution, college: 'Saved college' }
  const original = structuredClone(user)
  const post = { ...openings[0], location: 'Noida', country: 'India' }
  const direct = { ...post, _id: 'direct', url: undefined, open: true, deadline: '2030-01-01' }
  const ui = app([post, direct], user)
  ui.employerPage(post._id)
  const html = ui.dialog.innerHTML
  assert.match(html, /Job location · Noida, India/)
  assert.match(html, /Ghaziabad, Uttar Pradesh, India/)
  assert.match(html, /PIN 201017/)
  assert.match(html, /Look up a different college/)
  assert.match(html, /Your current location/)
  assert.doesNotMatch(html, /name="college"/)
  const fields = { '#campusCopyStatus': {} }
  for (const field of ['campusName', 'campusLocation']) {
    fields['#' + field] = { textContent: html.match(new RegExp('id="' + field + '">([^<]+)'))[1] }
  }
  ui.dialog.querySelector = (selector) => fields[selector]
  await ui.action('copy-campus', 'campusName')
  await ui.action('copy-campus', 'campusLocation')
  assert.deepEqual(ui.copied, [institution.applicationName, 'Ghaziabad, Uttar Pradesh, India'])
  ui.details(direct._id)
  assert.match(ui.dialog.innerHTML, /Your education/)
  assert.match(ui.dialog.innerHTML, /Raj Kumar Goel Institute of Technology/)
  assert.match(ui.dialog.innerHTML, /data-act="apply"/)
  for (const form of [ui.institutionField(), ui.institutionField(user.college)]) {
    assert.match(form, /name="college"/)
    assert.match(form, /Private colleges/)
    assert.match(form, /Government colleges/)
    assert.match(form, /Universities/)
  }
  assert.deepEqual(user, original)
  assert.deepEqual(ui.requests, [])
})
test('Search loads a static directory once, selection stays local and copying requires a click', async () => {
  const ui = app([])
  for (const [query, expected] of [
    ['Ghazia', 'Ghaziabad, Uttar Pradesh, India'],
    ['noida india', 'Noida, Uttar Pradesh, India'],
    ['Bangalore', 'Bengaluru, Karnataka, India'],
    ['London Canada', 'London, Ontario, Canada'],
    ['india', 'India'],
  ]) {
    ui.input.value = query
    await ui.searchPlace(ui.input)
    assert.ok(ui.choices.innerHTML.includes('data-id="' + expected + '"'), query)
  }
  assert.deepEqual(ui.requests, ['/places.json'])
  assert.ok(!ui.choices.innerHTML.includes('Indiana, United States'))
  assert.ok(ui.choices.innerHTML.includes(', India"'))
  const place = 'Ghaziabad, Uttar Pradesh, India'
  await ui.action('pick-place', place)
  assert.deepEqual(ui.copied, [])
  assert.equal(ui.input.value, place)
  await ui.action('copy-place')
  assert.deepEqual(ui.copied, [place])
  ui.clipboard.writeText = async () => {
    throw Error('blocked')
  }
  await ui.copyPlace()
  assert.ok(ui.input.selected)
  assert.match(ui.status.textContent, /Text selected/)
  ui.input.value = 'xyzunknownplace'
  await ui.searchPlace(ui.input)
  assert.match(ui.status.textContent, /No suggestion/)
})
