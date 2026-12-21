const mongoose = require('mongoose')
const { Schema, model } = mongoose
const id = Schema.Types.ObjectId
const { colleges } = require('./institutions')
const types = ['Internship', 'Entry-level job']
const modes = ['Remote', 'Hybrid', 'On-site']
const skills = [
  'JavaScript',
  'Node.js',
  'MongoDB',
  'Git',
  'React',
  'HTML',
  'CSS',
  'Python',
  'SQL',
  'Excel',
  'Data Analysis',
  'Statistics',
  'Public Health',
  'Java',
  'Figma',
  'UI Design',
  'Communication',
  'Express',
  'Testing',
  'Power BI',
  'C++',
  'AWS',
  'Linux',
  'Networking',
  'Cybersecurity',
  'Machine Learning',
  'Tableau',
  'Kubernetes',
  'Docker',
  'Go',
  'TypeScript',
  'Data Science',
  'AutoCAD',
  'Revit',
  'BIM',
  'Civil Engineering',
  'Structural Engineering',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Finance',
  'Accounting',
  'Recruitment',
  'Sourcing',
  'Talent Acquisition',
  'Marketing',
  'Customer Service',
  'Hospitality',
  'Food Safety',
  'Housekeeping',
  'HVAC',
  'Sales',
  'MS Office',
  'English',
  'Hindi',
  'Graphic Design',
  'Product Design',
  'Product Management',
  'Problem Solving',
  'Teamwork',
  'Customer Support',
  'Research',
  'Project Management',
  'Analysis',
  'Reporting',
  'PowerPoint',
  'Human Resources',
  'Payroll',
  'Quality Assurance',
]
const transitions = {
  Applied: ['Shortlisted', 'Rejected'],
  Shortlisted: ['Selected', 'Rejected'],
  Selected: [],
  Rejected: [],
}
const userSchema = new Schema(
  {
    name: String,
    email: { type: String, unique: true },
    password: { type: String, select: false },
    role: { type: String, enum: ['student', 'recruiter', 'officer'], required: true },
    employer: String,
    college: String,
    degree: String,
    year: Number,
    links: [String],
    skills: [{ type: String, enum: skills }],
    assessment: [{ _id: false, skill: String, correct: Boolean }],
    assessmentScore: Schema.Types.Mixed,
    attempts: { type: [Schema.Types.Mixed], default: [], select: false },
    activeTest: { type: Schema.Types.Mixed, select: false },
    saved: [{ type: id, ref: 'Post' }],
    externalSaved: [String],
    externalLog: [{ _id: false, key: String, title: String, company: String, url: String, at: Date }],
  },
  { timestamps: true },
)
userSchema.index({ 'activeTest.deadline': 1 }, { sparse: true })
const postSchema = new Schema(
  {
    owner: { type: id, ref: 'User', required: true, index: true },
    title: String,
    company: String,
    sourceKey: { type: String, index: true, unique: true, sparse: true },
    sourceUrl: String,
    type: { type: String, enum: types },
    description: String,
    location: String,
    country: String,
    mode: { type: String, enum: modes },
    deadline: Date,
    skills: { type: [{ type: String, enum: skills }], validate: (v) => v.length > 0 },
    closed: { type: Boolean, default: false },
  },
  { timestamps: true },
)
const applicationSchema = new Schema(
  {
    student: { type: id, ref: 'User', required: true },
    post: { type: id, ref: 'Post', required: true },
    status: { type: String, enum: Object.keys(transitions), default: 'Applied' },
    history: [{ _id: false, status: String, at: Date }],
  },
  { timestamps: true },
)
applicationSchema.index({ student: 1, post: 1 }, { unique: true })
const User = model('User', userSchema)
const Post = model('Post', postSchema)
const Application = model('Application', applicationSchema)
const Resource = model(
  'Resource',
  new Schema(
    {
      owner: { type: id, ref: 'User' },
      title: String,
      skill: { type: String, enum: skills },
      url: String,
    },
    { timestamps: true },
  ),
)
function match(required, profile) {
  const matched = required.filter((s) => profile.includes(s))
  return {
    matched,
    missing: required.filter((s) => !profile.includes(s)),
    percent: Math.round((100 * matched.length) / required.length),
  }
}
async function connect(uri) {
  if (!uri) throw Error('Set MONGODB_URI in .env. Run npm run setup for local defaults.')
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 6000 })
  await Promise.all([User, Post, Application, Resource].map((m) => m.init()))
}
module.exports = {
  User,
  Post,
  Application,
  Resource,
  colleges,
  types,
  modes,
  skills,
  transitions,
  match,
  connect,
}
