const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const { once } = require('node:events')
const { randomUUID } = require('node:crypto')
const { createApp } = require('../server')
const { seed } = require('../scripts/seed')
const { Application, User, match, colleges } = require('../models')

test('SkillBridge HTTP workflow with MongoDB', async (t) => {
  const dbName = 'skillbridge_test_' + randomUUID().replaceAll('-', '')
  const uri = 'mongodb://127.0.0.1:27018/' + dbName
  const app = await createApp(uri, true)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await app.locals.store.close()
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  const { posts } = await seed()
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function session(alias) {
    let cookie = ''
    async function request(path, method = 'GET', body = {}, expected = 200) {
      const res = await fetch(base + path, {
        method,
        headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-SkillBridge': '1' },
        body: method === 'GET' ? undefined : JSON.stringify(body),
      })
      const data = await res.json()
      assert.equal(res.status, expected, method + ' ' + path + ' ' + JSON.stringify(data).slice(0, 200))
      const set = res.headers.get('set-cookie')
      if (set) {
        assert.match(set, /HttpOnly/)
        cookie = set.split(';')[0]
      }
      return data
    }
    if (alias)
      await request('login', 'POST', { email: alias + '@skillbridge.test', password: 'BridgeDemo!42' })
    return request
  }
  const [student, owner, other, officer, second, guest] = await Promise.all(
    ['student', 'recruiter', 'recruiter2', 'officer', 'officer2', null].map(session),
  )
  const report = async (who) => (await who('dashboard')).report
  const before = await report(officer),
    untouched = await report(second)
  const role = {
    title: 'Viva API Intern',
    country: 'India',
    company: 'Copper Finch',
    type: 'Internship',
    mode: 'Remote',
    description: 'Build APIs',
    deadline: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    skills: ['JavaScript', 'Node.js', 'MongoDB', 'Git'],
  }
  let post, route, application, decision
  await t.test('Recruiter creates and edits a role, catalog and ownership enforced', async () => {
    await owner('posts', 'POST', { ...role, skills: [] }, 400)
    await owner('posts', 'POST', { ...role, skills: ['git'] }, 400)
    await student('posts', 'POST', role, 403)
    post = await owner('posts', 'POST', role, 201)
    assert.equal(post.country, role.country)
    route = 'posts/' + post._id
    await other(route, 'PUT', role, 404)
    await other(route + '/close', 'POST', {}, 404)
    await owner(route, 'PUT', { ...role, description: 'Build and test APIs' })
    await owner(
      'resources',
      'POST',
      { title: 'Git reference', skill: 'Git', url: 'https://git-scm.com/docs' },
      201,
    )
  })
  await t.test('Student sees a 75% match with Git missing and training, applies once', async () => {
    const dash = await student('dashboard')
    const p = dash.posts.find((x) => x._id === post._id)
    assert.equal(p.percent, 75)
    assert.deepEqual(p.matched, role.skills.slice(0, 3))
    assert.deepEqual(p.missing, ['Git'])
    assert.ok(
      dash.resources.some((r) => r.skill === p.missing[0] && r.url.startsWith('https://git-scm.com/')),
    )
    assert.ok(dash.posts.every((x, i) => i === 0 || x.percent <= dash.posts[i - 1].percent))
    assert.equal(match(['Git', 'Java', 'HTML'], ['Java', 'HTML']).percent, 67)
    await guest(route + '/apply', 'POST', {}, 401)
    application = await student(route + '/apply', 'POST', {}, 201)
    assert.equal(application.status, 'Applied')
    decision = route + '/applications/' + application._id
    await student(route + '/apply', 'POST', {}, 409)
    await assert.rejects(Application.create({ student: application.student, post: post._id }), {
      code: 11000,
    })
    assert.equal((await report(officer)).stages.Applied, before.stages.Applied + 1)
  })
  await t.test('Only owner can shortlist, student sees timestamped history', async () => {
    const dash = await owner('dashboard')
    assert.ok(dash.applications.some((a) => a._id === application._id && a.student.name === 'Aarav Shah'))
    assert.ok(!(await other('dashboard')).applications.some((a) => a._id === application._id))
    await other(decision, 'PATCH', { status: 'Shortlisted' }, 404)
    await owner(decision, 'PATCH', { status: 'Selected' }, 409)
    await owner(decision, 'PATCH', { status: 'Shortlisted' })
    const current = (await student('dashboard')).applications.find((a) => a._id === application._id)
    assert.equal(current.status, 'Shortlisted')
    assert.deepEqual(
      current.history.map((s) => s.status),
      ['Applied', 'Shortlisted'],
    )
    assert.ok(Date.parse(current.history[1].at) >= Date.parse(current.history[0].at))
  })
  await t.test('One college gains a shortlist and Git gap, second college is unchanged', async () => {
    const after = await report(officer)
    console.log(
      'Shortlisted:',
      before.stages.Shortlisted,
      '->',
      after.stages.Shortlisted,
      '| second college:',
      untouched.stages.Shortlisted,
    )
    assert.equal(after.stages.Shortlisted, before.stages.Shortlisted + 1)
    assert.equal(after.stages.Applied, before.stages.Applied)
    assert.equal(after.byType.Internship.total, before.byType.Internship.total + 1)
    const git = (r) => r.gaps.find((g) => g.skill === 'Git')?.count || 0
    assert.equal(git(after), git(before) + 1)
    assert.deepEqual(await report(second), untouched)
    await second('report?college=' + encodeURIComponent(colleges[0]), 'GET', {}, 403)
    await student('report', 'GET', {}, 403)
    assert.equal(
      (await officer('dashboard?college=' + encodeURIComponent(colleges[1]))).report.college,
      colleges[0],
    )
  })
  await t.test('Terminal decisions, direct rejection, closed and expired deadlines', async () => {
    await owner(decision, 'PATCH', { status: 'Selected' })
    await owner(decision, 'PATCH', { status: 'Rejected' }, 409)
    const another = await session('dev')
    const a = await another(route + '/apply', 'POST', {}, 201)
    await owner(route + '/applications/' + a._id, 'PATCH', { status: 'Rejected' })
    const third = await session('tanya')
    const c = await third(route + '/apply', 'POST', {}, 201)
    await owner(route + '/applications/' + c._id, 'PATCH', { status: 'Shortlisted' })
    await owner(route + '/applications/' + c._id, 'PATCH', { status: 'Rejected' })
    await owner(route + '/close', 'POST')
    await (
      await session('meera')
    )(route + '/apply', 'POST', {}, 409)
    await student('posts/' + posts[9]._id + '/apply', 'POST', {}, 409)
    await owner('posts', 'POST', { ...role, deadline: '2000-01-01' }, 400)
  })
  await t.test('Student-only registration, profile, assessment isolation, logout', async () => {
    const account = {
      name: 'Test Student',
      email: 'student@example.org',
      password: 'Testing123!',
      college: colleges[0],
    }
    await guest('register', 'POST', { ...account, role: 'officer' }, 403)
    await guest('register', 'POST', account)
    const user = await User.findOne({ email: account.email }).select('+password')
    assert.match(user.password, /^\$2/)
    await guest('profile', 'PUT', {
      ...account,
      skills: ['SQL'],
      degree: 'BSc',
      year: 2028,
      links: ['https://example.org'],
    })
    const answerKey = new Map(
      require('node:fs')
        .readFileSync(require.resolve('../questions.txt'), 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((row) => row.split('|').slice(1, 3)),
    )
    const primary = guest
    const registered = await guest('dashboard')
    for (const field of ['name', 'email', 'college']) assert.equal(registered.user[field], account[field])
    assert.equal(registered.user.degree, 'BSc')
    assert.deepEqual(registered.user.links, ['https://example.org/'])
    assert.equal(registered.exam.used, 0)
    for (const who of [owner, officer]) await who('assessment/start', 'POST', {}, 403)
    assert.equal(registered.exam.maxAttempts, 1)
    // Use a different student for each boundary score.
    for (let turn = 0; turn < 3; turn++) {
      const seen = new Set()
      const guest = turn === 2 ? primary : await session()
      if (turn !== 2) await guest('register', 'POST', { ...account, email: 'score' + turn + '@example.org' })
      const [paper, parallel] = await Promise.all([
        guest('assessment/start', 'POST'),
        guest('assessment/start', 'POST'),
      ])
      assert.deepEqual({ ...parallel, serverNow: paper.serverNow }, paper)
      assert.ok(Date.parse(paper.deadline) - paper.serverNow <= 1800000)
      assert.ok(Date.parse(paper.deadline) - paper.serverNow > 1795000)
      const { token } = paper
      assert.equal(paper.questions.length, 30)
      assert.deepEqual(
        paper.questions.map((q) => q.level),
        Array.from({ length: 30 }, (_, i) => Math.floor(i / 10)),
      )
      for (const index of [29, 12, 21]) {
        await guest('assessment/draft', 'PUT', { token, index, answer: 2 })
      }
      const shuffled = await guest('assessment/start', 'POST')
      assert.equal(shuffled.deadline, paper.deadline)
      assert.equal(shuffled.token, token)
      assert.deepEqual(shuffled.questions, paper.questions)
      assert.equal(shuffled.answers[0], null)
      for (const index of [29, 12, 21]) assert.equal(shuffled.answers[index], 2)
      await guest('assessment', 'POST', { token, answers: shuffled.answers }, 400)
      let current = paper
      const answers = []
      const draft = { token, index: 0, answer: 0 }
      await student('assessment/draft', 'PUT', draft, 409)
      await guest('assessment/draft', 'PUT', { ...draft, index: 30 }, 400)
      for (let level = 0; level < 3; level++) {
        const end = (level + 1) * 10
        assert.equal(current.questions.length, 30)
        for (let i = end - 10; i < end; i++) {
          const q = current.questions[i]
          assert.deepEqual(Object.keys(q).sort(), ['choices', 'level', 'prompt', 'skill'])
          assert.equal(q.level, level)
          assert.equal(seen.has(q.prompt), false)
          seen.add(q.prompt)
          const key = q.choices.indexOf(answerKey.get(q.prompt))
          assert.ok(key >= 0)
          // 8 hard answers = 20. 10 easy plus 6 medium = 19.
          const right = turn === 2 || (turn === 0 ? i >= 22 : i < 16)
          answers.push(right ? key : (key + 1) % 4)
          await guest('assessment/draft', 'PUT', { token, index: i, answer: answers[i] })
        }
        const resume = await guest('assessment/start', 'POST')
        assert.equal(resume.deadline, paper.deadline)
        assert.equal(resume.token, token)
        assert.deepEqual(resume.questions, current.questions)
        assert.deepEqual(resume.answers.slice(0, end), answers)
        current = resume
      }
      await guest('assessment/draft', 'PUT', { ...draft, answer: answers[0] })
      const progress = await guest('dashboard')
      assert.equal(progress.user.activeTest, undefined)
      assert.equal(progress.user.attempts, undefined)
      assert.equal(progress.exam.active, true)
      assert.equal(progress.exam.used, 0)
      await guest('assessment', 'POST', { token, answers: answers.slice(1) }, 400)
      await guest('assessment', 'POST', { token, answers: answers.map(() => 4) }, 400)
      await student('assessment', 'POST', { token, answers }, 409)
      const result = await guest('assessment', 'POST', { token, answers, marks: 99 })
      assert.equal(result.marks, [20, 19, 50][turn])
      assert.equal(Date.parse(result.startedAt) + 1800000, Date.parse(paper.deadline))
      assert.equal(
        result.timeTakenSeconds,
        Math.floor((Date.parse(result.at) - Date.parse(result.startedAt)) / 1000),
      )
      const stopped = await guest('assessment/status')
      assert.equal(stopped.deadline, null)
      assert.equal(stopped.used, 1)
      const saved = await guest('dashboard')
      assert.equal(saved.exam.deadline, null)
      const ui = await require('./assessment-ui')(guest)
      assert.doesNotMatch(ui.main.innerHTML, /exam-reset|Reset attempts|testClock/)
      assert.doesNotMatch(ui.main.innerHTML, /data-act="exam-start"|retakeBar|Start attempt/)
      assert.match(ui.main.innerHTML, /No attempts remain/)
      assert.equal(saved.exam.history[0].timeTakenSeconds, result.timeTakenSeconds)
      assert.equal(seen.size, 30)
      await guest('assessment/start', 'POST', { expectedUsed: 1 }, 409)
      assert.equal(result.passed, turn !== 1)
      assert.deepEqual(
        result.breakdown.map((s) => s.marks),
        [
          [0, 0, 20],
          [10, 9, 0],
          [10, 15, 25],
        ][turn],
      )
      assert.equal(result.bySkill.length, 10)
      await guest('assessment', 'POST', { token, answers }, 409)
      await guest('assessment/draft', 'PUT', draft, 409)
    }
    await guest('assessment/start', 'POST', {}, 409)
    await guest('logout', 'POST')
    await guest('login', 'POST', account)
    await guest('assessment/start', 'POST', {}, 409)
    const dash = await guest('dashboard')
    assert.deepEqual(dash.user.skills, ['SQL'])
    assert.equal(dash.user.assessment.filter((q) => q.correct).length, 30)
    assert.equal(dash.exam.used, 1)
    assert.equal(dash.exam.active, false)
    assert.deepEqual(
      dash.exam.history.map((a) => a.marks),
      [50],
    )
    assert.ok(dash.exam.history.every((a) => !a.ids))
    assert.equal((await student('dashboard')).exam.used, 0)
    assert.equal(dash.user.password, undefined)
    await guest('logout', 'POST')
    assert.equal((await guest('dashboard')).user, null)
  })
  await t.test(
    'Timed assessments auto-submit only saved answers and cannot be extended or replayed',
    async () => {
      const { user } = await student('dashboard')
      const who = { _id: user._id }
      const paper = await student('assessment/start', 'POST', { deadline: '2099-01-01' })
      assert.ok(Date.parse(paper.deadline) - paper.serverNow <= 1800000)
      const setExpired = () =>
        User.updateOne(who, { $set: { 'activeTest.deadline': new Date(Date.now() - 100) } })
      const { activeTest } = await User.findById(user._id).select('activeTest').lean()
      const correct = activeTest.items.map((item) => item.order.indexOf(0))
      await student('assessment/draft', 'PUT', { token: paper.token, index: 0, answer: correct[0] })
      await setExpired()
      await student('assessment/draft', 'PUT', { token: paper.token, index: 21, answer: correct[21] }, 409)
      await student('assessment', 'POST', { token: paper.token, answers: correct }, 409)
      const dashboard = await student('dashboard')
      assert.equal(dashboard.exam.used, 1)
      assert.equal(dashboard.exam.active, false)
      assert.equal(dashboard.user.assessmentScore.marks, 1)
      assert.equal(dashboard.exam.history[0].timedOut, true)
      assert.equal(dashboard.exam.history[0].timeTakenSeconds, 1800)
      assert.equal(dashboard.exam.history[0].answered, 1)
      assert.equal((await student('assessment/start', 'POST', { expectedUsed: 0 })).finished, true)
      assert.equal((await student('dashboard')).exam.active, false)
      await student('assessment/start', 'POST', { expectedUsed: 1 }, 409)
      await student('assessment/start', 'POST', {}, 409)
      const blocked = await require('./assessment-ui')(student)
      assert.doesNotMatch(blocked.main.innerHTML, /data-act="exam-start"/)
      // Simulate an in-progress paper from before the policy change in the isolated database.
      const legacy = { ...activeTest, token: randomUUID(), deadline: new Date(Date.now() + 1800000) }
      await User.updateOne(who, { $set: { activeTest: legacy } })
      const second = await student('assessment/start', 'POST', { expectedUsed: 1 })
      assert.equal(second.token, legacy.token)
      assert.equal(second.deadline, legacy.deadline.toISOString())
      // Simulate 2 minutes 17 seconds on the isolated test clock without waiting.
      await User.updateOne(who, { $set: { 'activeTest.deadline': new Date(Date.now() + 1800000 - 137000) } })
      const answers = second.answers.slice()
      answers[0] = 0
      await student('assessment', 'POST', { token: second.token, answers }, 400)
      assert.equal((await student('dashboard')).exam.used, 1)
      for (let index = 0; index < 30; index++) {
        answers[index] = index % 4
        await student('assessment/draft', 'PUT', { token: second.token, index, answer: answers[index] })
      }
      await student(
        'assessment',
        'POST',
        { token: second.token, answers: [...answers.slice(0, 29), null] },
        400,
      )
      const manual = await student('assessment', 'POST', {
        token: second.token,
        answers,
        timeTakenSeconds: 5,
      })
      assert.ok(manual.timeTakenSeconds >= 137 && manual.timeTakenSeconds <= 141)
      const stopped = await student('assessment/status')
      assert.equal(stopped.deadline, null)
      assert.equal(stopped.used, 2)
      assert.equal(manual.answered, 30)
      assert.equal(manual.timedOut, false)
      await student('assessment', 'POST', { token: second.token, answers }, 409)
      await student('assessment/start', 'POST', { expectedUsed: 2 }, 409)
      const during = await student('dashboard')
      assert.equal(during.exam.history[1].timeTakenSeconds, manual.timeTakenSeconds)
      assert.equal(during.exam.history[0].timeTakenSeconds, 1800)
      assert.equal(during.exam.deadline, null)
      await student('assessment/start', 'POST', {}, 409)
    },
  )
  await t.test('Concurrent expiry consumes one attempt with no answers', async () => {
    const blank = await session()
    await blank('register', 'POST', {
      name: 'Timer Student',
      email: 'timer@example.org',
      password: 'Testing123!',
      college: colleges[0],
    })
    const { user } = await blank('dashboard')
    await blank('assessment/start', 'POST')
    await User.updateOne({ _id: user._id }, { $set: { 'activeTest.deadline': new Date(Date.now() - 100) } })
    const { expireDue } = require('../assessment')
    await Promise.all([expireDue(), expireDue()])
    const final = await blank('dashboard')
    assert.equal(final.exam.used, 1)
    assert.equal(final.exam.active, false)
    assert.equal(final.user.assessmentScore.marks, 0)
    assert.equal(final.exam.history[0].timedOut, true)
    assert.equal(final.exam.history[0].answered, 0)
    await blank('assessment/start', 'POST', {}, 409)
  })
  await t.test('Final results persist and attempts cannot be reset or restarted', async () => {
    const before = await student('dashboard')
    assert.equal(before.exam.used, 2)
    assert.equal(before.exam.resetKey, undefined)
    const ui = await require('./assessment-ui')(student)
    assert.match(ui.main.innerHTML, /Earlier attempts/)
    assert.doesNotMatch(ui.main.innerHTML, /2 of 1\b|retakeBar/)
    assert.doesNotMatch(ui.main.innerHTML, /data-act="exam-(start|reset|confirm-reset)"/)
    await student('assessment/reset', 'POST', { confirm: true }, 404)
    await student('assessment/start', 'POST', {}, 409)
    const after = await student('dashboard')
    assert.deepEqual(after.exam.history, before.exam.history)
    assert.deepEqual(after.user.assessmentScore, before.user.assessmentScore)
    assert.deepEqual(after.user.assessment, before.user.assessment)
  })
})
