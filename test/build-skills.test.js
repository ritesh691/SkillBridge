const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')
const test = require('node:test')

const src = readFileSync(join(__dirname, '../public/app.js'), 'utf8')
const metrics = vm.runInNewContext(src.slice(src.indexOf('function buildSkillsMetrics('), src.indexOf('function skillMetric(')) + '; buildSkillsMetrics')
test('Build Skills uses actual role, quiz and resource counts', () => {
  const role = {skills: ['JS', 'Node', 'MongoDB', 'Git'], matched: ['JS', 'Node', 'MongoDB'], missing: ['Git']}
  const result = metrics(role, [{correct: true}, {correct: false}, {correct: true}], [{skill: 'Git'}, {skill: 'Git'}])
  assert.equal(result.match, 75)
  assert.equal(result.assessment, 67)
  assert.equal(result.coverage, 100)
  assert.equal(result.covered, 1)
  assert.equal(metrics(role, [], []).coverage, 0)
})
test('Build Skills distinguishes unavailable, zero and full coverage', () => {
  assert.equal(metrics(null, [], []).match, null)
  assert.equal(metrics(null, [], []).assessment, null)
  assert.equal(metrics(null, [{correct: false}], []).assessment, 0)
  const result = metrics({skills: ['Git'], matched: ['Git'], missing: []}, [], [])
  assert.equal(result.match, 100)
  assert.equal(result.coverage, null)
})

