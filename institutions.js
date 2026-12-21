const fs = require('node:fs')
const { gunzipSync } = require('node:zlib')
const path = require('node:path')
const read = (file) => JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname, 'data', file))))
const { extra, aliases, pins } = read('campus-index.json.gz')
const types = read('institution-types.json.gz')
const groups = {
  private: 'Private colleges',
  government: 'Government colleges',
  other: 'Other colleges',
  university: 'Universities',
  standalone: 'Standalone institutes',
}
function groupFor(code) {
  if (code.startsWith('U-')) return 'university'
  if (code.startsWith('S-')) return 'standalone'
  const management = types[code]?.[1]
  if (management?.startsWith('Private ')) return 'private'
  if (['State Government', 'Central Government', 'Local Body'].includes(management)) return 'government'
  return 'other'
}
const curated = require('./data/campuses.json')
const directory = read('colleges.json.gz').concat(extra)
const names = new Set(directory)
const normalize = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim()
const byId = new Map()
// Keep the original database value for joins and officer permissions. Presentation
// removes unlabeled postal/phone numbers copied into legacy institution names.
function displayName(name) {
  return (
    name
      .replace(
        /\b(?:mob(?:ile)?|phone|tel|fax|ph|contact|telephone|cell)\.?\s*(?:no\.?)?\s*[:.-]?\s*\d[\s\S]*$/i,
        '',
      )
      .replace(/(?:pin(?:\s*code)?\s*[:.-]?\s*)?(?<!\d)\d{3}\s?\d{3}(?!\d)/gi, '')
      .replace(/^\s*["']|[\s,"\-]+$/g, '')
      .trim() || 'Institution'
  )
}
const index = directory.map((label) => {
  const [original, district, state, code] = label.split(' · ')
  if (byId.has(code)) throw Error('Duplicate AISHE ID ' + code)
  byId.set(code, label)
  const record = curated[code]
  const name = normalize(displayName(original))
  const abbr = name
    .split(' ')
    .filter((w) => !['of', 'and', 'the', 'for', 'in'].includes(w))
    .map((w) => w[0])
    .join('')
  const alias = normalize(record?.alias || aliases[code] || '')
  const pin = record?.pin || pins[code]?.[0] || ''
  return {
    label,
    code,
    alias,
    abbr,
    name,
    pin,
    key: [
      name,
      normalize(record?.name || ''),
      normalize(record?.searchTerms || ''),
      normalize(district + ' ' + state + ' ' + code),
      alias,
      abbr,
      aliases[code] || '',
      pin,
    ].join(' '),
  }
})
const alphabetical = [...index].sort((a, b) => a.name.localeCompare(b.name)).map((entry) => entry.label)
function details(label) {
  if (!names.has(label)) return null
  const [original, district, state, code] = label.split(' · ')
  const record = curated[code]
  const [institutionType, management] = types[code] || []
  return {
    name: record?.name || displayName(original),
    applicationName: record?.applicationName,
    institutionType,
    management,
    code,
    district,
    state,
    pin: record?.pin || pins[code]?.[0] || null,
    pinSource: record?.source || pins[code]?.[1] || null,
  }
}
function matches(term) {
  const q = normalize(
    String(term || '')
      .slice(0, 120)
      .replace(/\b(?:[a-z]\.){2,}[a-z]?\b/gi, (s) => s.replaceAll('.', '')),
  )
  if (q.length < 2) return []
  const id = q.match(/^(?:aishe )?([csu]) ?(\d+)$/)
  if (id) {
    const exact = byId.get(id[1].toUpperCase() + '-' + id[2])
    if (exact) return [exact]
  }
  const parts = [...new Set(q.split(' '))]
  const withoutCollege = parts.filter((part) => part !== 'college').join(' ')
  const pin = parts.find((w) => /^\d{6}$/.test(w))
  const ranked = [[], [], [], [], []]
  for (const entry of index) {
    if (pin && pin !== entry.pin) continue
    // "RKGIT college" should also find an institute with that acronym. Keep
    // specific qualifiers like "pharmacy", a district, or a PIN mandatory.
    const named = entry.alias && (entry.alias === withoutCollege || parts.includes(entry.alias))
    const abbreviated = parts.some((w) => w.length >= 3 && entry.abbr === w)
    if (!parts.every((w) => entry.key.includes(w) || (w === 'college' && (named || abbreviated)))) continue
    const rank =
      entry.alias === q || entry.name === q || (entry.alias && entry.alias === withoutCollege)
        ? 0
        : named || abbreviated
          ? 1
          : entry.name.startsWith(q)
            ? 2
            : curated[entry.code]?.name && normalize(curated[entry.code].name).startsWith(q)
              ? 3
              : 4
    ranked[rank].push(entry.label)
  }
  return ranked.flat()
}
const groupsByLabel = new Map(index.map(({ label, code }) => [label, groupFor(code)]))
function page(term, offset, browse = false, group = '') {
  const found = browse && !String(term ?? '').trim() ? alphabetical : matches(term)
  const labels = group ? found.filter((label) => groupsByLabel.get(label) === group) : found
  const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
  const rows = labels.slice(start, start + 20).map(details)
  return { rows, total: labels.length }
}
module.exports = {
  search: (term) => matches(term).slice(0, 15),
  details,
  page,
  groups,
  colleges: ['U-0306', 'U-0456'].map((code) => byId.get(code)),
  count: directory.length,
  valid: (s) => names.has(s),
  byCode: (code) => byId.get(code),
}
