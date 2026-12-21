let examSession = null
let clockTimer, statusTimer
const examUpdates =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('skillbridge-assessment') : null
function durationText(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
function timeTaken(result) {
  const seconds = result.timeTakenSeconds ?? (result.timedOut ? 1800 : null)
  if (!Number.isInteger(seconds)) return '<span class="timeTaken">Time taken · Not recorded</span>'
  return `<span class="timeTaken">Time taken <strong>${durationText(seconds)}</strong> <small>min:sec</small></span>`
}
function stopExamClock() {
  clearInterval(clockTimer)
  clearInterval(statusTimer)
  clockTimer = statusTimer = undefined
}
function resetAttempt() {
  stopExamClock()
  examSession = null
  if (D?.exam) {
    D.exam.active = false
    D.exam.deadline = null
    delete D.exam.timeLeft
  }
  dialog.close()
  dialog.querySelectorAll('.testClock').forEach((el) => el.remove())
  main.querySelectorAll('.testClock').forEach((el) => el.remove())
}
function setRemaining(exam, serverNow) {
  const end = performance.now() + Date.parse(exam.deadline) - serverNow
  exam.timeLeft = () => Math.max(0, Math.ceil((end - performance.now()) / 1000))
}
function syncExamClock(exam) {
  stopExamClock()
  if (!exam?.active || !exam.deadline || page !== 'assessment') return
  setRemaining(exam, exam.serverNow)
  clockTimer = setInterval(tickExam, 250)
  statusTimer = setInterval(checkAttempt, 15000)
}
async function checkAttempt(force = false) {
  const exam = D?.exam
  if (
    page !== 'assessment' ||
    !exam?.active ||
    examSession?.submitting ||
    (document.hidden && force !== true) ||
    exam.checking
  )
    return
  exam.checking = true
  try {
    const status = await api('assessment/status')
    if (exam !== D?.exam || page !== 'assessment' || !exam.active || examSession?.submitting) return
    if (status.used !== exam.used || status.deadline !== exam.deadline) {
      resetAttempt()
      await load()
    } else if (status.deadline) {
      setRemaining(exam, status.serverNow)
      tickExam()
    }
  } catch {
    // Keep the existing server deadline during a temporary connection loss.
  } finally {
    exam.checking = false
  }
}
if (examUpdates) examUpdates.onmessage = () => checkAttempt(true)
window.addEventListener('focus', checkAttempt)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkAttempt()
})
function timerMarkup() {
  return `<div class="testClock">${ic('clock')}<span>Time left</span><strong role="timer" aria-label="Time remaining" class="testDigits"></strong></div>`
}
function tickExam() {
  const e = D?.exam
  if (page !== 'assessment' || !e?.active || !e.timeLeft || examSession?.submitting) return
  const seconds = e.timeLeft()
  const time = durationText(seconds)
  for (const digits of document.querySelectorAll('.testDigits')) {
    if (digits.textContent !== time) digits.textContent = time
    digits.parentElement.classList.toggle('urgent', seconds <= 300)
  }
  if (seconds === 0) {
    resetAttempt()
    main.innerHTML = '<div class="panel stack" role="status">Time is up. Loading your submitted result…</div>'
    window.scrollTo(0, 0)
    load()
  }
}
function submissionInfo(result) {
  const status = result.timedOut ? 'Automatically submitted when time ran out' : 'Submitted'
  return `<div class="attemptSummary"><span>${status}${result.answered === undefined ? '' : ' · ' + result.answered + ' of 30 answered'}</span>${timeTaken(result)}</div>`
}
function scoreText(result) {
  return `${result.marks}/50 · ${result.passed ? 'Passed' : 'Below pass mark'}`
}
function assessmentLink() {
  const e = D.exam
  return btn(
    'quiz',
    e.active ? 'Continue assessment' : e.used ? 'View assessment results' : 'View assessment instructions',
    'primary',
  )
}
function skillResults(result) {
  return `<div class="skillResults">${result.bySkill.map((row) => `<div><strong>${esc(row.skill)}</strong><span>${row.marks}/5</span><small>${row.correct} of 3 correct</small></div>`).join('')}</div>`
}
function assessment(u) {
  const score = u.assessmentScore
  if (score)
    return `<div class="stack"><strong>${scoreText(score)}</strong>${timeTaken(score)}${skillResults(score)}</div>`
  if (!u.assessment?.length) return '<p>No assessment submitted yet.</p>'
  return `<p>Previous short quiz · ungraded</p><div class="tags">${u.assessment.map((a) => `<span class="${a.correct ? 'good' : 'gap'}">${esc(a.skill)} · ${a.correct ? 'Correct' : 'Review'}</span>`).join('')}</div>`
}
function profile() {
  const campus = U.institution
  const fields = [
    ['Full name', U.name],
    ['Email', U.email],
    ['College or university', campus?.name || U.college],
    ...(campus
      ? [
          ['District and state', campus.district + ', ' + campus.state],
          ['Campus PIN code', campus.pin || 'Unavailable'],
          ['AISHE code', campus.code],
        ]
      : []),
    ['Degree', U.degree],
    ['Graduation year', U.year],
  ]
  main.innerHTML =
    heading(
      'My profile',
      'Your saved student details.',
      btn('edit-profile', ic('pencil') + ' Edit profile', 'soft'),
    ) +
    `<div class="studentLayout">
 <div class="stack"><section class="panel stack"><h2>Student details</h2>
 <dl class="studentDetails">${fields.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '<span class="muted">Not added</span>'}</dd></div>`).join('')}
 <div><dt>Portfolio links</dt><dd>${U.links.map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)} ${ic('arrow-up-right')}</a>`).join('<br>') || '<span class="muted">Not added</span>'}</dd></div></dl>
 ${campus?.pinSource ? (campus.pinSource.startsWith('https://') ? `<a class="link" href="${esc(campus.pinSource)}" target="_blank" rel="noopener noreferrer">Campus PIN source ${ic('external-link')}</a>` : `<small>Campus PIN from the ${esc(campus.pinSource)} directory.</small>`) : ''}
 </section><section class="panel stack"><h2>Self-reported skills</h2>
 ${U.skills.length ? `<div class="tags">${U.skills.map((s) => `<span class="good">${esc(s)}</span>`).join('')}</div><a href="#explore" class="link">Explore opportunities ${ic('arrow-right')}</a>` : `<p>Add your skills to see how you match each opportunity.</p><div>${btn('edit-profile', 'Add skills', 'soft')}</div>`}</section></div>
 <section class="panel stack examCard"><div class="between"><h2>Skill assessment</h2><span class="badge">${D.exam.active ? 'In progress' : D.exam.used ? 'Completed' : '1 attempt available'}</span></div>
 ${U.assessmentScore || U.assessment?.length ? assessment(U) : '<p>Test your knowledge across 10 skills. You have 30 minutes for 30 questions worth 50 marks.</p>'}
 <p>Assessment results are separate from your self-reported skills and won’t change your role matches.</p>
 ${assessmentLink()}</section></div>`
}
function marksGrid(result) {
  return `<div class="marksGrid">${D.exam.sections
    .map(({ name, count, points }, i) => {
      const row = result?.breakdown[i]
      return `<div><strong>${name}</strong><b>${row ? row.marks + ' / ' + row.max : count * points + ' marks'}</b>
 <small>${row ? row.correct + ' of ' + count + ' correct' : count + ' × ' + points + (points === 1 ? ' mark' : ' marks')}</small></div>`
    })
    .join('')}</div>`
}
function assessmentPage() {
  if (examSession && D.exam.active && examSession.deadline === D.exam.deadline) return showSection()
  examSession = null
  const e = D.exam
  const completed = !e.active && e.used >= e.maxAttempts
  const latest = e.history.at(-1)
  const history = e.history
    .slice(0, -1)
    .map(
      (result, i) =>
        `<details><summary>Attempt ${i + 1} · ${scoreText(result)} · ${shownDate(result.at)}</summary>${submissionInfo(result)}${marksGrid(result)}${skillResults(result)}</details>`,
    )
    .reverse()
    .join('')
  const startLabel = e.active ? 'Resume assessment' : 'Start assessment'
  main.innerHTML =
    heading(
      'Skill assessment',
      completed ? 'Assessment submitted' : e.active ? 'Attempt in progress' : 'One attempt available',
      btn('profile', 'My profile', 'soft'),
    ) +
    `${e.active ? `<div class="testBar">${e.deadline ? `<strong>Assessment ends at ${esc(new Date(e.deadline).toLocaleTimeString())}</strong>` : '<strong>30 minutes from resume</strong>'}${btn('exam-start', startLabel, 'primary')}</div>` : ''}<div class="studentLayout examLayout"><div class="stack">
 ${
   latest
     ? `<section class="panel stack"><div class="between"><h2>${e.used > 1 ? 'Latest result' : 'Your result'}</h2><small>${shownDate(latest.at)}</small></div>
 <div class="examScore"><strong>${latest.marks} / 50</strong><span class="badge ${latest.passed ? 'Selected' : 'Expired'}">${latest.passed ? 'Passed' : 'Below pass mark'}</span></div>
 ${submissionInfo(latest)}${marksGrid(latest)}<h3>Results by skill</h3>${skillResults(latest)}</section>`
     : ''
 }
 ${history ? `<section class="panel stack examHistory"><h2>Earlier attempts</h2>${history}</section>` : ''}
 ${
   !completed
     ? `<section class="panel stack examCard"><h2>${e.active ? 'Test instructions' : 'Before you begin'}</h2>
 <p><strong>30 minutes</strong> · 30 questions · 50 marks · <strong>20 marks to pass</strong></p>
 ${marksGrid()}
 <ol class="examRules">
 <li>The 30-minute timer starts when you start the test. It keeps running if you leave or sign out. At zero, your saved answers are submitted automatically.</li>
 <li>Choose Easy, Medium or Hard at any time, even before answering a question. Each section has 10 questions. When you finish a section, the next unfinished one opens. You can return and change answers before submitting. Incorrect and unanswered questions earn zero marks.</li>
 <li>After all 30 answers, choose <strong>Submit Test</strong> and confirm to stop the clock and record your time. Answering the last question still lets you review your answers.</li>
 <li>You have one attempt. Submitting the test or running out of time uses it. You can save and resume before the deadline.</li>
 <li>Your result appears on your profile. You can still apply for roles at any score.</li></ol>
 <p class="error" role="alert"></p>${e.active || e.used ? '' : btn('exam-start', startLabel, 'primary')}</section>`
     : ''
 }</div>
 <aside class="panel stack examSide"><h2>${completed ? 'Assessment complete' : e.active ? 'Attempt in progress' : 'One attempt only'}</h2>
 <p>${completed ? 'Your results are saved. No attempts remain.' : e.active ? 'Resume with your saved answers before the deadline. The timer keeps running after you leave.' : 'Start when you have 30 minutes. You cannot restart the test after submission or timeout.'}</p>
 ${latest ? `<p>Use your results to decide what to practise next.</p><a class="link" href="#learning">Build Skills ${ic('arrow-right')}</a>` : `<h3>Skills covered</h3><div class="tags">${['JavaScript', 'Node.js', 'MongoDB', 'Git', 'SQL', 'Python', 'HTML', 'CSS', 'Testing', 'Statistics'].map((s) => `<span>${s}</span>`).join('')}</div>`}
 </aside></div>`
}
function answersComplete() {
  return examSession.answers.filter((a) => a !== null).length
}
function sectionInfo(level) {
  const start = level * 10
  const answers = examSession.answers.slice(start, start + 10)
  const done = answers.filter((a) => a !== null).length
  return { start, done, answers }
}
function sectionTabs() {
  return D.exam.sections.map(({ name, count }, i) => {
    const { done } = sectionInfo(i)
    const current = examSession.level === i ? 'aria-current="step"' : ''
    return `<button type="button" class="sectionTab" data-act="exam-section" data-id="${i}" ${current}>
      <strong>${name}</strong><small>${done} / ${count}</small></button>`
  }).join('')
}
function questionMap() {
  const { start, answers } = sectionInfo(examSession.level)
  return answers.map((answer, j) => {
    const n = start + j
    return `<button type="button" data-act="exam-go" data-id="${n}" class="${answer !== null ? 'done' : ''}" aria-label="Question ${n + 1}, ${answer !== null ? 'answered' : 'unanswered'}">${n + 1}</button>`
  }).join('')
}
function nextUnfinished() {
  const count = D.exam.sections.length
  for (let step = 1; step < count; step++) {
    const level = (examSession.level + step) % count
    if (sectionInfo(level).answers.includes(null)) return level
  }
}
function sectionAction() {
  if (answersComplete() === 30) return btn('exam-review', 'Submit Test', 'primary')
  const next = nextUnfinished()
  return next === undefined ? '' : btn('exam-section', 'Go to ' + D.exam.sections[next].name, 'primary', next)
}
function sectionControls() {
  const { level } = examSession
  const { answers, start } = sectionInfo(level)
  const blank = answers.indexOf(null)
  return `<div class="between examControls">
  ${blank >= 0 ? btn('exam-go', 'Go to first unanswered', 'link', start + blank) : ''}
  ${sectionAction()}
  </div>`
}
function questionCard(q, index) {
  const section = D.exam.sections[q.level]
  return `<section class="panel stack paper" id="question-${index}">
  <div class="between"><span class="badge Selected">${index + 1} · ${esc(q.skill)}</span><small>${section.points} ${section.points === 1 ? 'mark' : 'marks'}</small></div>
  <h3 tabindex="-1" class="testPrompt" id="prompt-${index}">${esc(q.prompt)}</h3>
  <fieldset class="options" aria-labelledby="prompt-${index}">${q.choices.map((s, j) => `<label><input type="radio" name="answer-${index}" data-index="${index}" value="${j}" ${examSession.answers[index] === j ? 'checked' : ''}><span>${esc(s)}</span></label>`).join('')}</fieldset></section>`
}
function sectionSummary() {
  const { done } = sectionInfo(examSession.level)
  if (answersComplete() === 30) return 'All 30 answered. Confirm submission to stop the timer.'
  return done + ' of 10 answered. You can switch sections at any time.'
}
function jumpQuestion(index) {
  const card = $('#question-' + index)
  if (!card) return
  card.scrollIntoView({ block: 'start' })
  card.querySelector('h3').focus({ preventScroll: true })
}
function showSection() {
  const { level, questions } = examSession
  const { start } = sectionInfo(level)
  const section = D.exam.sections[level]
  main.innerHTML =
    heading(
      'Skill assessment',
      'One attempt · 50 marks · 20 to pass',
      btn('exam-pause', 'Save & exit', 'soft'),
    ) +
    `<div class="testBar">${timerMarkup()}<span id="answerCount">${answersComplete()} / 30 answered</span><small id="saveStatus" role="status">${esc(examSession.status)}</small><span id="sectionAction">${answersComplete() === 30 ? sectionAction() : ""}</span><div id="sectionTabs" role="group" aria-label="Test sections">${sectionTabs()}</div><p class="error" role="alert"></p></div>
 <div class="studentLayout examLayout"><div class="stack">
 <div class="sectionHeading"><h2 tabindex="-1" id="sectionTitle">Section ${level + 1} · ${section.name}</h2>
 <p>10 questions · ${section.points * 10} marks</p><p id="sectionProgress" role="status">${sectionSummary()}</p></div>
 ${questions
   .slice(start, start + 10)
   .map((q, j) => questionCard(q, start + j))
   .join('')}
 <div id="sectionControls" class="panel">${sectionControls()}</div></div>
 <aside class="panel stack sectionNav"><h2>${section.name} questions</h2><div id="questionMap" class="questionGrid">${questionMap()}</div>
 <small>Filled squares show answered questions. Marks appear after submission.</small></aside></div>`
  icons()
  tickExam()
  $('#sectionTitle')?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
async function flushAnswers(session) {
  await session.queue
  for (const index of session.failed) queueAnswer(session, index)
  await session.queue
  if (session.failed.size || session.pending)
    throw Error('Some answers could not be saved. Check your connection and try again.')
}
function openSection(session, level) {
  if (!D.exam.sections[level]) return
  if (level === session.level) return window.scrollTo(0, 0)
  session.level = level
  showSection()
}
function saveStatus(session) {
  session.status = session.pending
    ? 'Saving…'
    : session.failed.size
      ? 'Unsaved changes. Use Save & exit to retry.'
      : 'Saved'
  if (session === examSession && $('#saveStatus')) $('#saveStatus').textContent = session.status
}
function queueAnswer(session, index) {
  const answer = session.answers[index]
  session.pending++
  saveStatus(session)
  session.queue = session.queue.then(async () => {
    try {
      await api('assessment/draft', 'PUT', { token: session.token, index, answer })
      session.failed.delete(index)
    } catch {
      session.failed.add(index)
    } finally {
      session.pending--
      saveStatus(session)
    }
  })
}
document.addEventListener('change', (event) => {
  const session = examSession
  if (!session || !event.target.matches('.paper input[data-index]')) return
  if (!D.exam.timeLeft()) return tickExam()
  const index = Number(event.target.dataset.index)
  const newlyAnswered = session.answers[index] === null
  session.answers[index] = Number(event.target.value)
  queueAnswer(session, index)
  $('#sectionTabs').innerHTML = sectionTabs()
  $('#questionMap').innerHTML = questionMap()
  $('#sectionProgress').textContent = sectionSummary()
  $('#answerCount').textContent = answersComplete() + ' / 30 answered'
  $('#sectionControls').innerHTML = sectionControls()
  $('#sectionAction').innerHTML = answersComplete() === 30 ? sectionAction() : ''
  if (!newlyAnswered || sectionInfo(session.level).done !== 10) return
  if (answersComplete() === 30) return reviewSubmission()
  const next = nextUnfinished()
  if (next !== undefined) openSection(session, next)
})
async function examAction(action, id) {
  if (action === 'exam-start') {
    const owner = U._id
    const test = await api('assessment/start', 'POST', { expectedUsed: D.exam.used })
    if (page !== 'assessment' || owner !== U?._id) return
    if (test.finished) return load('This attempt has already been submitted.')
    Object.assign(D.exam, { active: true, deadline: test.deadline, serverNow: test.serverNow })
    syncExamClock(D.exam)
    const firstBlank = test.answers.indexOf(null)
    examSession = {
      ...test,
      owner,
      level: firstBlank < 0 ? 0 : Math.floor(firstBlank / 10),
      queue: Promise.resolve(),
      pending: 0,
      failed: new Set(),
      status: 'Saved',
    }
    showSection()
    if (firstBlank > 0 && firstBlank % 10) jumpQuestion(firstBlank)
    return
  }
  const session = examSession
  if (!session || session.submitting) return
  if (!D.exam.timeLeft()) return tickExam()
  if (action === 'exam-go') return jumpQuestion(Number(id))
  if (action === 'exam-section') return openSection(session, Number(id))
  if (action === 'exam-pause') {
    await flushAnswers(session)
    if (session !== examSession) return
    examSession = null
    return load('Progress saved. The timer is still running.')
  }
  if ((action === 'exam-review' || action === 'exam-submit') && answersComplete() !== 30)
    return jumpQuestion(session.answers.indexOf(null))
  if (action === 'exam-review') return reviewSubmission()
  if (action === 'exam-submit') {
    session.submitting = true
    try {
      // The final payload includes every selection, even while a draft save is pending.
      const result = await api('assessment', 'POST', { token: session.token, answers: session.answers })
      resetAttempt()
      examUpdates?.postMessage('submitted')
      window.scrollTo(0, 0)
      await load('Test submitted · ' + scoreText(result))
      main.focus({ preventScroll: true })
    } catch (error) {
      session.submitting = false
      if (error.status === 409) {
        resetAttempt()
        return load('Checking the latest result…')
      }
      await checkAttempt()
      if (session === examSession) throw error
    }
  }
}
function reviewSubmission() {
  modal(
    'All 30 questions answered',
    `<div class="stack">${timerMarkup()}
    <p>Easy, Medium and Hard are complete. Confirm to see your marks by section and skill.</p>
    <p>Confirm to finish your only attempt and stop the clock. You can review your answers while the timer runs.</p>
    <div class="actions">${btn('dismiss', 'Keep reviewing', 'soft')}${btn('exam-submit', 'Confirm submission', 'primary')}</div></div>`,
  )
  tickExam()
}
