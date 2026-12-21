// Run the actual page scripts with a small DOM stand-in. All requests use the
// caller's isolated HTTP session. No browser cookies or default server are used.
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = async function assessmentUI(request) {
  const script = (name) => readFileSync(join(__dirname, '../public', name), 'utf8')
  const writes = []
  const noop = () => {}
  const main = { focus: noop, setAttribute: noop, removeAttribute: noop, querySelectorAll: () => [] }
  const dialog = {
    open: false,
    addEventListener: noop,
    querySelectorAll: () => [],
    querySelector: () => null,
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
    },
  }
  const elements = {
    main,
    dialog,
    '#bar': {},
    '#demoFlag': {},
    '#toast': {},
    '.skip': { addEventListener: noop },
  }
  const context = {
    URLSearchParams,
    document: {
      body: { classList: { toggle: noop } },
      querySelector: (s) => elements[s] || null,
      querySelectorAll: () => [],
      addEventListener: noop,
    },
    location: { hash: '#assessment', search: '' },
    window: { addEventListener: noop, scrollTo: noop },
    lucide: { createIcons: noop },
    performance,
    setInterval: noop,
    clearInterval: noop,
    setTimeout: noop,
    clearTimeout: noop,
    fetch: async (url, options) => {
      assert.ok(url.startsWith('/api/'))
      const path = url.slice(5)
      if (options.method !== 'GET') writes.push(path)
      const result = await request(path, options.method, options.body ? JSON.parse(options.body) : {})
      return { ok: true, json: async () => result }
    },
  }
  const app = script('app.js')
  const { load, action } = vm.runInNewContext(
    script('student.js') + '\n' + app.slice(0, app.lastIndexOf('\nload()')) + '\n;({ load, action })',
    context,
  )
  await load()
  return {
    main,
    dialog,
    writes,
    async click(name) {
      const html = (dialog.open ? dialog : main).innerHTML
      const button = html.match(new RegExp('data-act="' + name + '" data-id="([^"]*)"'))
      assert.ok(button, 'Expected visible button ' + name)
      await action(name, button[1])
    },
  }
}
