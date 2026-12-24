const exam = require('./assessment')
if (process.env.NODE_ENV !== 'production') require('dotenv').config({ quiet: true })
const express = require('express')
const session = require('express-session')
const MongoStore = require('connect-mongo')
const helmet = require('helmet')
const { rateLimit } = require('express-rate-limit')
const bcrypt = require('bcrypt')
const path = require('node:path')
const mongoose = require('mongoose')
const {
  User,
  Post,
  Application,
  Resource,
  types,
  modes,
  skills,
  transitions,
  match,
  connect,
} = require('./models')

const directory = require('./institutions')
const localFeed = require('./openings')
const { configuration, productionTransport } = require('./deployment')
function college(value) {
  const label = directory.byCode(value) || value
  check(directory.valid(label), 'Choose your institution from the search results.')
  return label
}
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { http: status })
}
function string(value, label, max = 100) {
  check(
    typeof value === 'string' && value.trim() && value.trim().length <= max,
    'Enter a valid ' + label + ' (up to ' + max + ' characters).',
  )
  return value.trim()
}
function choice(value, list, label) {
  check(list.includes(value), 'Choose a valid ' + label + '.')
  return value
}
function list(input, min = 0) {
  check(
    Array.isArray(input) && input.length >= min && input.every((x) => skills.includes(x)),
    'Choose skills from the catalog.',
  )
  return [...new Set(input)]
}
function url(input) {
  const s = string(input, 'link', 500)
  check(
    URL.canParse(s) && ['https:', 'http:'].includes(new URL(s).protocol),
    'Enter a full http or https link.',
  )
  return new URL(s).href
}
function profile(b) {
  check(Number.isInteger(b.year) && b.year >= 1990 && b.year <= 2100, 'Enter a valid graduation year.')
  check(Array.isArray(b.links) && b.links.length <= 3, 'Add up to three portfolio links.')
  return {
    name: string(b.name, 'name'),
    college: college(b.college),
    degree: string(b.degree, 'degree'),
    year: b.year,
    links: b.links.map(url),
    skills: list(b.skills),
  }
}
function posting(b) {
  const deadline = new Date(string(b.deadline, 'deadline', 10) + 'T23:59:59.999Z')
  check(
    deadline >= new Date() && deadline.toISOString().slice(0, 10) === b.deadline,
    'Choose today or a future deadline (UTC).',
  )
  return {
    title: string(b.title, 'title'),
    company: string(b.company, 'company'),
    description: string(b.description, 'description', 4000),
    type: choice(b.type, types, 'type'),
    mode: choice(b.mode, modes, 'work mode'),
    location: b.mode === 'Remote' ? '' : string(b.location, 'location'),
    country: b.country ? string(b.country, 'country', 80) : '',
    deadline,
    skills: list(b.skills, 1),
  }
}
function linkedPosting(b, user, getFeed, existing) {
  const role = getFeed().find(
    (j) =>
      j.availability.expiresAt &&
      j._id === (existing?.sourceKey || b.sourceKey) &&
      j.company === user.employer,
  )
  check(role, 'Select a current opening for your approved employer.', 403)
  const { title, company, type, location, country } = role
  const base = posting({ ...b, title, company, type, location, country, mode: role.mode || b.mode })
  // A date-only campus deadline cannot extend the source's closing time on that day.
  if (role.deadline && base.deadline.toISOString().slice(0, 10) === role.deadline.slice(0, 10)) {
    base.deadline = new Date(Math.min(+base.deadline, Date.parse(role.deadline)))
  }
  check(
    !role.deadline || base.deadline <= new Date(role.deadline),
    'Choose a date within the employer deadline.',
  )
  return { ...base, location, sourceKey: role._id, sourceUrl: role.url }
}
function linkedSource(p, feed) {
  return feed.find(
    (j) =>
      j._id === p.sourceKey &&
      j.url === p.sourceUrl &&
      j.title === p.title &&
      j.company === p.company &&
      j.type === p.type &&
      j.location === p.location,
  )
}
function backedByFeed(p, feed) {
  return !!linkedSource(p, feed)?.availability.expiresAt
}
function emailAddress(b) {
  const email = string(b.email, 'email', 254).toLowerCase()
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email.')
  return email
}
const requireRole = (role) => (req, res, next) => {
  check(req.user, 'Sign in to continue.', 401)
  check(req.user.role === role, 'This action is unavailable for your account.', 403)
  next()
}
const student = requireRole('student'),
  recruiter = requireRole('recruiter')
async function owned(req) {
  const p = await Post.findOne({ _id: req.params.id, owner: req.user._id })
  check(p, 'Posting not found.', 404)
  return p
}
function withCountry(p, feed) {
  // Keep previously attached jobs in sync without changing their original location.
  if (!p.sourceKey) return p
  const source = linkedSource(p, feed)
  return source ? { ...p, country: source.country, availability: source.availability } : p
}
function visiblePost(p, profileSkills) {
  return {
    ...p,
    ...(profileSkills?.length && p.skills.length ? match(p.skills, profileSkills) : {}),
    // A searchable link is not necessarily accepting applications.
    ...(p.url
      ? { listed: true, open: p.availability.status === 'open' ? true : null }
      : { open: !p.unconfirmed && !p.closed && p.deadline >= new Date() }),
  }
}
async function report(college) {
  const students = await User.find({ role: 'student', college }).select('skills').lean()
  const profiles = new Map(students.map((s) => [String(s._id), s.skills]))
  const apps = await Application.find({ student: { $in: students.map((s) => s._id) } })
    .populate('post', 'skills type')
    .lean()
  const stages = Object.fromEntries(Object.keys(transitions).map((k) => [k, 0]))
  const byType = Object.fromEntries(types.map((k) => [k, { total: 0, selected: 0 }]))
  const gaps = new Map()
  for (const a of apps) {
    stages[a.status]++
    const group = byType[a.post.type]
    group.total++
    if (a.status === 'Selected') group.selected++
    for (const skill of match(a.post.skills, profiles.get(String(a.student))).missing) {
      if (!gaps.has(skill)) gaps.set(skill, new Set())
      gaps.get(skill).add(String(a.student))
    }
  }
  return {
    college,
    students: students.length,
    applications: apps.length,
    stages,
    byType,
    gaps: [...gaps].map(([skill, set]) => ({ skill, count: set.size })).sort((a, b) => b.count - a.count),
  }
}
async function createApp(uri = process.env.MONGODB_URI, demo = false, feed) {
  const options = configuration(process.env, uri, demo)
  const { production, publicOnly } = options
  if (demo && !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/skillbridge_(?:demo|test_[a-z0-9]+)$/.test(uri))
    throw Error('Demo requires an isolated local database.')
  const secret = process.env.SESSION_SECRET
  const app = express()
  const hosted = production || publicOnly
  const shared = !hosted && !demo && process.env.AUTO_SYNC === 'true' && process.env.DESKTOP_FEED !== 'local'
  const sources = feed || (hosted ? localFeed.runtimeFeed(options.profile) :
    shared ? localFeed.desktopFeed() : localFeed)
  const { getFeed, revision } = sources
  app.locals.startFeed = () => {
    if (demo || process.env.AUTO_SYNC !== 'true') return
    if (sources.ensure) return sources.ensure()
    return hosted ? sources.start() : localFeed.schedule()
  }
  app.locals.binding = { host: options.host, port: options.port }
  if (options.proxy) app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': production ? [] : null } },
    }),
  )
  // Render's health probe can arrive before the external refresh completes.
  app.get('/healthz', (req, res) => {
    const ready = publicOnly || mongoose.connection.readyState === 1
    res
      .status(ready ? 200 : 503)
      .set('Cache-Control', 'no-store')
      .json({ ok: ready })
  })
  if (production) app.use(productionTransport(options))
  app.get('/readyz', async (req, res) => {
    await sources.ensure?.()
    const ready =
      (publicOnly || mongoose.connection.readyState === 1) &&
      (demo || getFeed().some((p) => p.availability.expiresAt && p.type === 'Internship'))
    res
      .status(ready ? 200 : 503)
      .set('Cache-Control', 'no-store')
      .json({ ready })
  })
  app.use(express.static(path.join(__dirname, 'public')))
  app.get('/icons.js', (req, res) =>
    res.sendFile(path.join(__dirname, 'node_modules/lucide/dist/umd/lucide.min.js')),
  )
  app.get('/jakarta.woff2', (req, res) =>
    res.sendFile(
      path.join(
        __dirname,
        'node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
      ),
    ),
  )
  const api = express.Router()
  app.use('/api', api)
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  if (production)
    api.use(
      rateLimit({
        windowMs: 60000,
        limit: 180,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many requests. Please try again in a minute.' },
      }),
    )
  api.get('/feed-revision', async (req, res) => {
    await sources.ensure?.()
    res.json({ revision: demo ? 0 : revision() })
  })
  // Desktop must keep working after account mode is enabled. This endpoint
  // precedes session handling and never includes user or campus records.
  if (!demo) api.get('/public-feed', async (req, res) => {
    await sources.ensure?.()
    res.json({
      publicOnly: true, demo: false, user: null, revision: revision(),
      feedState: sources.state?.() || 'ready',
      posts: getFeed().filter(p => p.url && p.availability?.expiresAt).map(p => visiblePost(p)),
    })
  })
  api.get('/institutions', (req, res) =>
    res.json(
      req.query.details === '1'
        ? directory.page(req.query.q, Number(req.query.offset), req.query.browse === '1', req.query.group)
        : directory.search(req.query.q),
    ),
  )
  function dashboard(user) {
    return {
      user,
      skills,
      types,
      modes,
      institutionCount: directory.count,
      institutionGroups: directory.groups,
      transitions,
      demo,
      publicOnly,
      feedState: sources.state?.(),
      serverTime: Date.now(),
    }
  }
  if (publicOnly) {
    // No session middleware, database connection, profile or application writes.
    api.get('/dashboard', (req, res) =>
      res.json({
        ...dashboard(null),
        revision: revision(),
        applications: [],
        resources: require('./lessons'),
        posts: getFeed().map((p) => visiblePost(p)),
      }),
    )
    api.use((req, res) =>
      res.status(404).json({ error: 'This service only supports browsing and external applications.' }),
    )
    app.use(handleError)
    return app
  }

  await connect(uri)
  const isolated = /^skillbridge_(demo|test_[a-z0-9]+)$/.test(mongoose.connection.name)
  if (demo && (!isolated || production)) throw Error('Use a dedicated demo database.')
  if (
    !demo &&
    (isolated ||
      (await User.exists({ email: /@skillbridge\.test$/i })) ||
      (production && (await Post.exists({ sourceKey: { $exists: false } }))))
  )
    throw Error('Choose a clean MONGODB_URI without demo data. See README.')
  const cookieName = demo ? 'sb.demo' : production ? '__Host-sb.live' : 'sb.live'
  const store = MongoStore.create({ mongoUrl: uri, collectionName: 'sessions' })
  app.locals.store = store
  api.use(
    express.json({ limit: '32kb' }),
    session({
      secret,
      store,
      name: cookieName,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: production, maxAge: 8 * 3600000 },
    }),
  )
  api.use(async (req, res, next) => {
    if (req.method !== 'GET') {
      check(req.is('application/json') && req.get('X-SkillBridge') === '1', 'Invalid request.', 403)
      check(req.body && typeof req.body === 'object', 'Expected JSON.')
    }
    if (req.session.uid) req.user = await User.findById(req.session.uid).select('-__v').lean()
    if (req.user && !demo && req.user.email.endsWith('@skillbridge.test')) req.user = null
    next()
  })
  api.param('id', (req, res, next, id) => {
    check(mongoose.isObjectIdOrHexString(id), 'Record not found.', 404)
    next()
  })
  const authLimit = rateLimit({
    windowMs: 900000,
    limit: 30,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  })
  function signIn(req, res, user) {
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: 'Session unavailable.' })
      req.session.uid = String(user._id)
      res.json({ role: user.role })
    })
  }
  const registrationLimit = rateLimit({
    windowMs: 900000,
    limit: 12,
    message: { error: 'Too many registrations. Try again later.' },
  })
  api.post('/register', registrationLimit, authLimit, async (req, res) => {
    const b = req.body
    check(!b.role || b.role === 'student', 'Only students can register.', 403)
    const email = emailAddress(b)
    check(!email.endsWith('@skillbridge.test'), 'This domain is reserved for demo accounts.')
    check(
      typeof b.password === 'string' && b.password.length >= 8 && Buffer.byteLength(b.password) <= 72,
      'Use at least 8 characters and at most 72 bytes for your password.',
    )
    const u = await User.create({
      name: string(b.name, 'name'),
      email,
      college: college(b.college),
      role: 'student',
      password: await bcrypt.hash(b.password, 12),
    })
    signIn(req, res, u)
  })
  api.post('/login', authLimit, async (req, res) => {
    const u = await User.findOne({ email: emailAddress(req.body) }).select('+password')
    const pw = req.body.password
    check(
      u &&
        (demo || !u.email.endsWith('@skillbridge.test')) &&
        typeof pw === 'string' &&
        Buffer.byteLength(pw) <= 72 &&
        (await bcrypt.compare(pw, u.password)),
      'Incorrect email or password.',
      401,
    )
    signIn(req, res, u)
  })
  api.post('/logout', (req, res) =>
    req.session.destroy((err) =>
      res
        .clearCookie(cookieName, { httpOnly: true, sameSite: 'lax', secure: production })
        .status(err ? 500 : 200)
        .json(err ? { error: 'Sign out failed.' } : { ok: true }),
    ),
  )
  api.get('/dashboard', async (req, res) => {
    await sources.ensure?.()
    const user = req.user || null
    if (user?.college) user.institution = directory.details(user.college)
    const data = dashboard(user)
    if (user?.role === 'officer') return res.json({ ...data, report: await report(user.college) })
    data.resources = await Resource.find().sort({ createdAt: -1 }).lean()
    if (!demo) data.resources.push(...require('./lessons'))
    if (user?.role === 'recruiter') {
      data.revision = demo ? 0 : revision()
      const feed = demo ? [] : getFeed()
      data.sources = feed.filter((p) => p.availability.expiresAt && p.company === user.employer)
      data.posts = (await Post.find({ owner: user._id }).sort({ createdAt: -1, _id: -1 }).lean()).map(
        (p) => ({
          ...withCountry(p, feed),
          unconfirmed: !demo && !backedByFeed(p, feed),
          open: !p.closed && p.deadline >= new Date() && (demo || backedByFeed(p, feed)),
        }),
      )
      data.applications = await Application.find({ post: { $in: data.posts.map((p) => p._id) } })
        .populate('student', 'name email college degree year links skills assessment assessmentScore')
        .sort({ createdAt: -1 })
        .lean()
      for (const { student } of data.applications)
        if (student?.college) student.institution = directory.details(student.college)
    } else {
      const profileSkills = user?.skills
      data.applications = user
        ? await Application.find({ student: user._id }).sort({ createdAt: -1 }).lean()
        : []
      const keep = [...data.applications.map((a) => a.post), ...(user?.saved || [])]
      const posts = await Post.find({
        $or: [{ closed: false, deadline: { $gte: new Date() } }, { _id: { $in: keep } }],
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean()
      data.revision = demo ? 0 : revision()
      const feed = demo ? [] : getFeed()
      const local = posts.filter(
        (p) => demo || backedByFeed(p, feed) || keep.some((id) => String(id) === String(p._id)),
      )
      for (const p of local) if (!demo && !backedByFeed(p, feed)) p.unconfirmed = true
      const attached = new Set(
        local.filter((p) => !p.unconfirmed && !p.closed && p.deadline >= new Date()).map((p) => p.sourceKey),
      )
      data.posts = [...local, ...feed.filter((p) => !attached.has(p._id))]
        .map((p) => visiblePost(withCountry(p, feed), profileSkills))
        .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1))
      if (user?.role === 'student') data.exam = await exam.info(user)
    }
    data.serverTime = Date.now()
    res.json(data)
  })
  api.put('/profile', student, async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { $set: profile(req.body) })
    res.json({ ok: true })
  })
  exam.registerAssessment(api, student, check)
  await exam.watchDeadlines()
  async function checkFeed(req, res, next) {
    await sources.ensure?.()
    next()
  }
  api.post('/posts', recruiter, checkFeed, async (req, res) =>
    res.status(201).json(
      await Post.create({
        ...(demo ? posting(req.body) : linkedPosting(req.body, req.user, getFeed)),
        owner: req.user._id,
      }),
    ),
  )
  api.put('/posts/:id', recruiter, checkFeed, async (req, res) => {
    const p = await owned(req)
    check(!p.closed, 'This posting is closed.', 409)
    const updated = await Post.findOneAndUpdate(
      { _id: p._id, closed: false },
      { $set: demo ? posting(req.body) : linkedPosting(req.body, req.user, getFeed, p) },
      { returnDocument: 'after' },
    )
    check(updated, 'Posting is closed.', 409)
    res.json(updated)
  })
  api.post('/posts/:id/close', recruiter, async (req, res) => {
    const p = await owned(req)
    p.closed = true
    await p.save()
    res.json(p)
  })
  api.post('/resources', recruiter, async (req, res) => {
    const b = req.body
    res.status(201).json(
      await Resource.create({
        owner: req.user._id,
        skill: choice(b.skill, skills, 'skill'),
        title: string(b.title, 'title'),
        url: url(b.url),
      }),
    )
  })
  api.put('/external/:key/save', student, checkFeed, async (req, res) => {
    const key = req.params.key
    check(!demo && getFeed().some((p) => p._id === key), 'Listing is no longer available.', 404)
    await User.updateOne(
      { _id: req.user._id },
      { [req.body.saved === true ? '$addToSet' : '$pull']: { externalSaved: key } },
    )
    res.json({ ok: true })
  })
  api.post('/external/:key/log', student, checkFeed, async (req, res) => {
    const post = !demo && getFeed().find((p) => p._id === req.params.key)
    check(post, 'Listing is no longer available.', 404)
    const { title, company, url, _id: key } = post
    const update = await User.updateOne(
      { _id: req.user._id, 'externalLog.key': { $ne: key } },
      { $push: { externalLog: { key, title, company, url, at: new Date() } } },
    )
    check(update.modifiedCount, 'Application already recorded.', 409)
    res.json({ ok: true })
  })
  api.delete('/external/:key/log', student, async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { $pull: { externalLog: { key: req.params.key } } })
    res.json({ ok: true })
  })
  api.put('/posts/:id/save', student, async (req, res) => {
    check(await Post.exists({ _id: req.params.id }), 'Posting not found.', 404)
    await User.updateOne(
      { _id: req.user._id },
      { [req.body.saved === true ? '$addToSet' : '$pull']: { saved: req.params.id } },
    )
    res.json({ ok: true })
  })
  api.post('/posts/:id/apply', student, checkFeed, async (req, res) => {
    const p = await Post.findById(req.params.id)
    check(p, 'Posting not found.', 404)
    check(!p.closed && p.deadline >= new Date(), 'Applications are closed.', 409)
    check(demo || backedByFeed(p, getFeed()), 'The employer listing is no longer confirmed.', 409)
    res.status(201).json(
      await Application.create({
        student: req.user._id,
        post: p._id,
        history: [{ status: 'Applied', at: new Date() }],
      }),
    )
  })
  api.patch('/posts/:id/applications/:aid', recruiter, async (req, res) => {
    const p = await owned(req)
    const status = choice(req.body.status, Object.keys(transitions), 'status')
    const from = Object.keys(transitions).filter((k) => transitions[k].includes(status))
    const a = await Application.findOneAndUpdate(
      { _id: req.params.aid, post: p._id, status: { $in: from } },
      { $set: { status }, $push: { history: { status, at: new Date() } } },
      { returnDocument: 'after' },
    )
    check(a, 'Application unavailable or transition not allowed. Refresh to check its status.', 409)
    res.json(a)
  })
  api.get('/report', requireRole('officer'), async (req, res) => {
    check(!req.query.college || req.query.college === req.user.college, 'Institution unavailable.', 403)
    res.json(await report(req.user.college))
  })
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
  app.use(handleError)
  return app
}
function handleError(err, req, res, next) {
  if (err.code === 11000)
    return res.status(409).json({
      error: err.keyPattern?.sourceKey
        ? 'This employer opening is already attached.'
        : err.keyPattern?.email
          ? 'Email already registered.'
          : 'You have already applied to this opportunity.',
    })
  if (err.http) return res.status(err.http).json({ error: err.message })
  if (err.status === 400 || err.status === 413 || err.name === 'CastError')
    return res.status(400).json({ error: 'Invalid request data.' })
  console.error('Request failed', err.name)
  res.status(500).json({ error: 'Unable to process the request. Please try again.' })
}
if (require.main === module)
  createApp()
    .then((app) => {
      const { port, host } = app.locals.binding
      app.listen(port, host, () => {
        console.log('SkillBridge listening on port', port)
        app.locals.startFeed()
      })
    })
    .catch((e) => {
      console.error(
        process.env.NODE_ENV === 'production'
          ? 'Startup failed. Check production settings and database access.'
          : e.message,
      )
      process.exit(1)
    })
module.exports = { createApp }
