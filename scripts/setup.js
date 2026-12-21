const fs = require('node:fs')
const crypto = require('node:crypto')
if (!fs.existsSync('.env')) {
  const template = fs.readFileSync('.env.example', 'utf8')
  fs.writeFileSync(
    '.env',
    template.replace('SESSION_SECRET=', 'SESSION_SECRET=' + crypto.randomBytes(48).toString('hex')),
    { flag: 'wx' },
  )
  console.log('Created .env with a random session secret.')
} else console.log('Keeping existing .env')
