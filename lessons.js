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
module.exports = lessons.map(([skill, title, url]) => ({ skill, title, url }))
