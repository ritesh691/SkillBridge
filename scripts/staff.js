require('dotenv').config({ quiet: true })
const { User, connect } = require('../models')
const { byCode } = require('../institutions')
const mongoose = require('mongoose')
const bcrypt = require('bcrypt')
const { randomBytes } = require('node:crypto')
async function run() {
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
  if (
    role === 'recruiter' &&
    !require('../openings')
      .getFeed()
      .some((j) => j.company === code)
  )
    throw Error('Supply the exact approved employer name as the fourth argument.')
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
    console.error(e.code === 11000 ? 'Account already exists.' : e.message)
    process.exitCode = 1
  })
  .finally(() => mongoose.disconnect())
