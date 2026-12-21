const { createApp } = require('../server')
if (process.env.NODE_ENV === 'production') throw Error('Demo is disabled in production.')
createApp('mongodb://127.0.0.1:27018/skillbridge_demo', true).then((app) =>
  app.listen(3001, '127.0.0.1', () => console.log('Fictional demo only · http://127.0.0.1:3001')),
)
