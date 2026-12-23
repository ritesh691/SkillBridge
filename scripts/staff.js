if (process.env.NODE_ENV !== 'production') require('dotenv').config({ quiet: true })
const { User, connect } = require('../models')
const { byCode } = require('../institutions')
const mongoose = require('mongoose')
const bcrypt = require('bcrypt')
const { randomBytes } = require('node:crypto')
async function run() {
  if (process.env.PUBLIC_LISTINGS_ONLY === 'true' || process.env.RENDER === 'true')
    throw Error('Staff setup is unavailable on the public service.')
  const production = process.env.NODE_ENV === 'production'
  if (production && !process.stdout.isTTY) throw Error('Use a private interactive operator terminal.')
  const options = require('../deployment').configuration(process.env, process.env.MONGODB_URI)
  const [role, name, email, code] = process.argv.slice(2)
  const college = code && byCode(code.toUpperCase())
  if (
    !['officer', 'recruiter'].includes(role) ||
    !name?.trim() ||
    name.length > 100 ||
    !/^\S+@[^@\s]+\.\S+$/.test(email || '') ||
    /@skillbridge\.test$/i.test(email) ||
    (role === 'officer' && !college)
  )
    throw Error('Provide recruiter or officer, full name, email and (for officers) a valid AISHE code.')
  if (role === 'recruiter') {
    const feeds = require('../openings')
    const source = production ? feeds.runtimeFeed(options.profile) : feeds
    if (production) await source.refresh()
    if (!source.getFeed().some((j) => j.availability.expiresAt && j.company === code))
      throw Error('Supply the exact approved employer name from a recent source check.')
  }
  await connect(process.env.MONGODB_URI)
  const secret = randomBytes(24).toString('base64url')
  await User.create({
    role,
    employer: role === 'recruiter' ? code : undefined,
    name: name.trim(),
    email: email.toLowerCase(),
    college: role === 'officer' ? college : undefined,
    password: await bcrypt.hash(secret, 12),
  })
  console.log('Account created. Store the password privately. It is displayed once.\n' + secret)
}
run()
  .catch((e) => {
    console.error(
      e.code === 11000
        ? 'Account already exists.'
        : process.env.NODE_ENV === 'production'
          ? 'Staff setup failed. Check the private operator settings and source verification.'
          : e.message,
    )
    process.exitCode = 1
  })
  .finally(() => mongoose.disconnect())
