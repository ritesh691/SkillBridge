require('dotenv').config({ quiet: true })
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const fs = require('node:fs')
const path = require('node:path')
const dir = path.resolve('.data/db')
fs.mkdirSync(dir, { recursive: true })
MongoMemoryServer.create({
  binary: {
    version: process.env.MONGOMS_VERSION || '8.0.12',
    downloadDir: path.resolve('.data/mongodb'),
    systemBinary: process.env.MONGOMS_SYSTEM_BINARY || undefined,
  },
  instance: { ip: '127.0.0.1', port: 27018, storageEngine: 'wiredTiger', dbPath: dir },
  portGeneration: false,
})
  .then((db) => {
    console.log('Local MongoDB listening at', db.getUri('skillbridge_live'))
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, async () => {
        await db.stop({ doCleanup: false })
        process.exit(0)
      })
  })
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
