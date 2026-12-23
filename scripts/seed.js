require('dotenv').config({ quiet: true })
const bcrypt = require('bcrypt')
const mongoose = require('mongoose')
const { User, Post, Application, Resource, colleges, connect } = require('../models')
const demoPassword = 'BridgeDemo!42'
const accounts = [
  ['student', 'Aarav Shah', 'student', 0, ['JavaScript', 'Node.js', 'MongoDB']],
  ['meera', 'Meera Iyer', 'student', 0, ['SQL', 'Excel', 'Public Health', 'Python']],
  ['dev', 'Dev Rao', 'student', 0, ['JavaScript', 'CSS', 'React', 'Git']],
  ['tanya', 'Tanya Sen', 'student', 1, ['Figma', 'UI Design', 'Communication']],
  ['kabir', 'Kabir Das', 'student', 1, ['Java', 'SQL', 'Testing']],
  ['recruiter', 'Nisha Roy', 'recruiter'],
  ['recruiter2', 'Rohan Jain', 'recruiter'],
  ['officer', 'Priya Nair', 'officer', 0],
  ['officer2', 'Arjun Sinha', 'officer', 1],
]
const jobs = [
  [
    'Backend Developer Intern',
    'Stackwave',
    'Remote',
    '',
    0,
    18,
    'JavaScript,Node.js,MongoDB,Git',
    'Build REST endpoints for a team collaboration platform. Pair with a developer to write tests, review pull requests and improve database queries.',
  ],
  [
    'Junior Full Stack Developer',
    'Orbit Labs',
    'Hybrid',
    'Bengaluru',
    1,
    23,
    'JavaScript,Node.js,MongoDB,React,Git',
    'Work across our scheduling app, from responsive React views to Node.js services. Help plan releases and measure the impact of your changes.',
  ],
  [
    'Frontend Developer Intern',
    'Pixelnest',
    'On-site',
    'Pune',
    0,
    11,
    'JavaScript,React',
    'Turn design prototypes into reusable components. Test keyboard navigation and work closely with the design team.',
  ],
  [
    'Junior API Engineer',
    'Stackwave',
    'Remote',
    '',
    1,
    14,
    'Node.js,Express',
    'Implement API integrations for small businesses and maintain examples for our developer documentation.',
  ],
  [
    'Data Engineering Intern',
    'Orbit Labs',
    'Hybrid',
    'Hyderabad',
    0,
    30,
    'MongoDB,Python,SQL',
    'Build data pipelines and automate quality checks for weekly reporting.',
  ],
  [
    'Public Health Data Intern',
    'Aarogya AYUSH Foundation',
    'Hybrid',
    'New Delhi',
    0,
    21,
    'Excel,SQL,Public Health,Data Analysis',
    'Support an AYUSH outreach programme. Clean anonymised survey data and prepare district-level summaries for community health teams.',
  ],
  [
    'Associate Product Designer',
    'Pixelnest',
    'Remote',
    '',
    1,
    17,
    'Figma,UI Design,Communication',
    'Research accessibility needs, sketch interaction flows and prototype onboarding experiences.',
  ],
  [
    'Graduate Software Engineer',
    'Stackwave',
    'On-site',
    'Mumbai',
    1,
    28,
    'Java,SQL,Git,Testing',
    'Develop and test services for internal operations. Collaborate with support engineers to resolve issues.',
  ],
  [
    'Business Analytics Intern',
    'Orbit Labs',
    'Remote',
    '',
    0,
    25,
    'Excel,Power BI,Statistics',
    'Create dashboards for the customer success team and present findings to product managers.',
  ],
  [
    'QA Intern',
    'Pixelnest',
    'Remote',
    '',
    0,
    -3,
    'Testing,Java',
    'Help automate regression testing for our mobile web apps.',
  ],
]
const lessons = [
  [
    'Git',
    'Git essentials · Recording changes',
    'https://git-scm.com/book/en/v2/Git-Basics-Recording-Changes-to-the-Repository',
  ],
  ['React', 'React quick start', 'https://react.dev/learn'],
  ['SQL', 'SQL for beginners', 'https://sqlbolt.com/'],
  ['Python', 'The Python tutorial', 'https://docs.python.org/3/tutorial/'],
  ['JavaScript', 'JavaScript guide', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide'],
  ['Express', 'Build your first Express app', 'https://expressjs.com/en/starter/hello-world.html'],
  ['MongoDB', 'Get started with MongoDB', 'https://www.mongodb.com/docs/manual/tutorial/getting-started/'],
]
const key = (prefix, n) => prefix + String(n).padStart(23, '0')
async function seed() {
  if (process.env.NODE_ENV === 'production') throw Error('Demo data is disabled in production.')
  if (
    !/^skillbridge_(demo|test_[a-z0-9]+)$/.test(mongoose.connection.name) ||
    !['127.0.0.1', 'localhost'].includes(mongoose.connection.host)
  )
    throw Error('Seed requires an isolated local demo or test database.')
  const users = {}
  for (const [i, [alias, name, role, c, skills]] of accounts.entries()) {
    const email = alias + '@skillbridge.test'
    const data = {
      name,
      email,
      role,
      college: colleges[c],
      skills,
      password: await bcrypt.hash(demoPassword, 12),
    }
    if (skills) Object.assign(data, { degree: 'B.Tech', year: new Date().getFullYear() + 1 })
    users[alias] = await User.findOneAndUpdate(
      { _id: key('a', i), email },
      { $set: data },
      { upsert: true, returnDocument: 'after' },
    )
  }
  const posts = []
  for (const [i, [title, company, mode, location, t, days, list, description]] of jobs.entries()) {
    const deadline = new Date(Date.now() + days * 86400000)
    deadline.setUTCHours(23, 59, 59, 999)
    posts.push(
      await Post.findByIdAndUpdate(
        key('b', i),
        {
          $set: {
            owner: users[[1, 4, 5, 8].includes(i) ? 'recruiter2' : 'recruiter']._id,
            title,
            company,
            mode,
            location,
            country: 'India',
            type: t ? 'Entry-level job' : 'Internship',
            deadline,
            skills: list.split(','),
            description,
            closed: false,
          },
        },
        { upsert: true, returnDocument: 'after' },
      ),
    )
  }
  for (const [i, [skill, title, url]] of lessons.entries()) {
    await Resource.updateOne(
      { _id: key('c', i) },
      { $set: { owner: users.recruiter._id, skill, title, url } },
      { upsert: true },
    )
  }
  for (const [alias, i, status] of [
    ['student', 4, 'Applied'],
    ['meera', 5, 'Shortlisted'],
    ['meera', 8, 'Selected'],
    ['dev', 2, 'Selected'],
    ['dev', 1, 'Rejected'],
    ['tanya', 6, 'Selected'],
    ['kabir', 7, 'Shortlisted'],
    ['kabir', 9, 'Rejected'],
  ]) {
    const stages =
      status === 'Rejected'
        ? ['Applied', 'Rejected']
        : ['Applied', 'Shortlisted', 'Selected'].slice(
            0,
            ['Applied', 'Shortlisted', 'Selected'].indexOf(status) + 1,
          )
    const history = stages.map((status, j) => ({ status, at: new Date(Date.now() - (7 - j) * 86400000) }))
    await Application.updateOne(
      { student: users[alias]._id, post: posts[i]._id },
      { $setOnInsert: { status, history } },
      { upsert: true },
    )
  }
  return { users, posts }
}
if (require.main === module && process.env.NODE_ENV === 'production')
  throw Error('Production seeding disabled.')
if (require.main === module)
  connect('mongodb://127.0.0.1:27018/skillbridge_demo')
    .then(seed)
    .then(() => console.log('Seeded demo accounts, opportunities, applications and lessons.'))
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => mongoose.disconnect())
module.exports = { seed }
