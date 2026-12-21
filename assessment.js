const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { randomInt, randomUUID, createHash } = require('node:crypto')
const { User, skills } = require('./models')

const maxAttempts = 1
const variantsPerSkill = 3
const passMark = 20
const durationMs = 30 * 60 * 1000
const newDeadline = () => new Date(Date.now() + durationMs)
const expired = (test) => test?.deadline && test.deadline.getTime() <= Date.now()
const sections = ['Easy', 'Medium', 'Hard'].map((name, i) => ({ name, count: 10, points: [1, 1.5, 2.5][i] }))
const total = sections.reduce((sum, s) => sum + s.count * s.points, 0)
// Three variants for each skill in each difficulty. Never serve this file as a static asset.
const bank = new Map()
const topics = new Map()
const rows = readFileSync(join(__dirname, 'questions.txt'), 'utf8').trim().split(/\r?\n/)
rows.forEach((line, index) => {
  const [skill, prompt, ...choices] = line.split('|')
  const level = Math.floor(index / 30)
  const id = createHash('sha256').update(prompt).digest('hex')
  if (
    !sections[level] ||
    !skills.includes(skill) ||
    !prompt ||
    choices.length !== 4 ||
    choices.some((c) => !c) ||
    new Set(choices).size !== 4 ||
    bank.has(id)
  )
    throw Error('Invalid question at row ' + (index + 1))
  bank.set(id, { skill, prompt, choices, level })
  if (!topics.has(skill))
    topics.set(
      skill,
      sections.map(() => []),
    )
  topics.get(skill)[level].push(id)
})
if (topics.size !== 10 || [...topics.values()].flat().some((group) => group.length !== variantsPerSkill))
  throw Error('Incomplete assessment bank')

function shuffle(values) {
  const a = [...values]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
function createTest() {
  const items = sections.flatMap((_, level) =>
    shuffle(
      [...topics.values()].map((groups) => {
        const available = groups[level]
        return { id: available[randomInt(available.length)], order: shuffle([0, 1, 2, 3]) }
      }),
    ),
  )
  return { token: randomUUID(), deadline: newDeadline(), items, answers: items.map(() => null) }
}
function present({ token, items, answers, deadline }) {
  return {
    deadline,
    serverNow: Date.now(),
    token,
    answers,
    questions: items.map(({ id, order }) => {
      const { skill, prompt, choices, level } = bank.get(id)
      return { skill, prompt, level, choices: order.map((i) => choices[i]) }
    }),
  }
}
function grade(items, answers) {
  const breakdown = sections.map((s) => ({ name: s.name, correct: 0, marks: 0, max: s.count * s.points }))
  const results = new Map()
  const assessment = items.map(({ id, order }, i) => {
    const { skill, level } = bank.get(id)
    const correct = order[answers[i]] === 0
    if (!results.has(skill)) results.set(skill, { skill, correct: 0, marks: 0 })
    if (correct)
      for (const sum of [breakdown[level], results.get(skill)]) {
        sum.correct++
        sum.marks += sections[level].points
      }
    return { skill, correct }
  })
  const marks = breakdown.reduce((sum, s) => sum + s.marks, 0)
  const summary = {
    marks,
    passed: marks >= passMark,
    at: new Date(),
    breakdown,
    bySkill: [...results.values()].sort((a, b) => a.skill.localeCompare(b.skill)),
  }
  return { summary, assessment }
}
const state = (id) => User.findById(id).select('attempts activeTest').lean()
// Submission and expiry consume the same single-use token. A racing request
// cannot overwrite a result or charge a second attempt.
async function finish(id, test, submitted) {
  const timedOut = !submitted
  const answers = submitted ?? test.answers
  const { summary, assessment } = grade(test.items, answers)
  summary.timedOut = timedOut
  summary.answered = answers.filter((a) => a !== null).length
  if (timedOut) summary.at = test.deadline
  // The immutable deadline was set by this server, including for a resumed attempt.
  // Freeze elapsed time with the grade, never recalculate it from the current time.
  summary.startedAt = new Date(test.deadline.getTime() - durationMs)
  const elapsed = Math.max(0, Math.min(durationMs, summary.at - summary.startedAt))
  summary.timeTakenSeconds = Math.floor(elapsed / 1000)
  const result = await User.updateOne(
    {
      _id: id,
      'activeTest.token': test.token,
      'activeTest.deadline': timedOut ? { $lte: new Date() } : { $gt: new Date() },
    },
    {
      $push: { attempts: { ...summary, ids: test.items.map((item) => item.id) } },
      $set: { assessment, assessmentScore: summary },
      $unset: { activeTest: 1 },
    },
  )
  return result.matchedCount ? summary : null
}
async function expireDue() {
  const due = await User.find({ 'activeTest.deadline': { $lte: new Date() } })
    .select('activeTest')
    .limit(100)
    .lean()
  for (const user of due) await finish(user._id, user.activeTest)
}
function watchDeadlines() {
  // Catch up after process restarts and submit even with no open browser.
  let running = false
  async function tick() {
    if (running || User.db.readyState !== 1) return
    running = true
    try {
      await expireDue()
    } catch (error) {
      console.error('Assessment expiry failed', error.message)
    } finally {
      running = false
    }
  }
  const timer = setInterval(tick, 5000)
  timer.unref()
  User.db.once('disconnected', () => clearInterval(timer))
  return tick()
}
async function info(user) {
  const id = user._id
  const snapshot = () => User.findById(id).select('attempts activeTest assessment assessmentScore').lean()
  let current = await snapshot()
  if (expired(current.activeTest)) {
    await finish(id, current.activeTest)
    current = await snapshot()
  }
  const { attempts = [], activeTest } = current
  // Read the score and history together, even if another tab just submitted.
  user.assessment = current.assessment ?? []
  user.assessmentScore = current.assessmentScore
  return {
    deadline: activeTest?.deadline ?? null,
    serverNow: Date.now(),
    sections,
    passMark,
    total,
    maxAttempts,
    used: attempts.length,
    active: !!activeTest,
    history: attempts.map(({ ids, ...result }) => result),
  }
}
function registerAssessment(api, student, check) {
  const limit = 'Your assessment is complete. Only one attempt is allowed.'
  const stale = 'This attempt is no longer active. Reload the assessment to see your results.'
  const choice = (v) => Number.isInteger(v) && v >= 0 && v < 4
  api.get('/assessment/status', student, async (req, res) => {
    const { attempts = [], activeTest } = await state(req.user._id)
    res.json({ used: attempts.length, deadline: activeTest?.deadline ?? null, serverNow: Date.now() })
  })
  api.post('/assessment/start', student, async (req, res) => {
    const id = req.user._id
    const { attempts = [], activeTest } = await state(id)
    if (
      req.body.expectedUsed !== undefined &&
      req.body.expectedUsed !== attempts.length &&
      req.body.expectedUsed < maxAttempts
    )
      return res.json({ finished: true })
    if (expired(activeTest)) {
      await finish(id, activeTest)
      return res.json({ finished: true })
    }
    if (activeTest) {
      // Previously untimed drafts receive their full 30 minutes on first resume.
      if (!activeTest.deadline) {
        await User.updateOne(
          { _id: id, 'activeTest.token': activeTest.token, 'activeTest.deadline': { $exists: false } },
          { $set: { 'activeTest.deadline': newDeadline() } },
        )
        const current = (await state(id)).activeTest
        check(current?.token === activeTest.token, stale, 409)
        return res.json(present(current))
      }
      return res.json(present(activeTest))
    }
    // Existing papers keep their deadline even if started before the one-attempt limit.
    check(attempts.length < maxAttempts, limit, 409)
    const test = createTest()
    // A simultaneous start resumes the same paper. Never create one after submission.
    const saved = await User.updateOne(
      {
        _id: id,
        activeTest: null,
        'attempts.0': { $exists: false },
      },
      { $set: { activeTest: test } },
    )
    const current = saved.matchedCount ? test : (await state(id)).activeTest
    check(current, stale, 409)
    res.json(present(current))
  })
  api.put('/assessment/draft', student, async (req, res) => {
    const { token, index, answer } = req.body
    check(
      typeof token === 'string' && Number.isInteger(index) && index >= 0 && index < 30 && choice(answer),
      'Choose a valid answer.',
    )
    const saved = await User.updateOne(
      {
        _id: req.user._id,
        'activeTest.token': token,
        'activeTest.deadline': { $gt: new Date() },
      },
      { $set: { ['activeTest.answers.' + index]: answer } },
    )
    check(saved.matchedCount, stale, 409)
    res.json({ ok: true })
  })
  api.post('/assessment', student, async (req, res) => {
    const { token, answers } = req.body
    check(
      typeof token === 'string' &&
        Array.isArray(answers) &&
        answers.length === 30 &&
        answers.every((v) => v === null || choice(v)),
      'Send one answer or a blank for each of the 30 questions.',
    )
    const id = req.user._id
    const { activeTest } = await state(id)
    check(activeTest?.token === token, stale, 409)
    if (expired(activeTest)) {
      await finish(id, activeTest)
      check(false, stale, 409)
    }
    check(answers.every(choice), 'Answer all 30 questions before submitting the test.')
    const summary = await finish(id, activeTest, answers)
    check(summary, stale, 409)
    res.json(summary)
  })
}
module.exports = { info, registerAssessment, watchDeadlines, expireDue }
