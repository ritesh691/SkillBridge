// Build a minimal local lookup. Input snapshots and download locations are documented in README.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const data = (file) => path.resolve(__dirname, '../data', file)
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const [institutionFile, postalFile, istemFile] = process.argv.slice(2)
if (!istemFile) throw Error('Pass all_institutions.json, postal data.json and I-STEM JSON paths.')
const institutions = read(institutionFile)
const postal = read(postalFile)[0]
const istem = read(istemFile).institute_output
const colleges = JSON.parse(zlib.gunzipSync(fs.readFileSync(data('colleges.json.gz'))))
const existing = new Set(colleges.map((label) => label.split(' · ').at(-1)))
const curated = read(data('campuses.json'))
// Additional AISHE codes in the unified snapshot. The PM Vidyalaxmi rows omit district.
const districtById = {
  'C-30428': 'Krishna',
  'C-50817': 'Diu',
  'C-47929': 'Dadra and Nagar Haveli',
  'C-59611': 'Daman',
  'C-60284': 'Daman',
  'C-52604': 'Diu',
  'C-63929': 'Diu',
  'C-48563': 'Dadra and Nagar Haveli',
  'C-65956': 'Dadra and Nagar Haveli',
}
const extra = []
const compact = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const districtPins = new Set()
for (const [state, districts] of Object.entries(postal))
  for (const [district, pins] of Object.entries(districts))
    for (const pin of pins) districtPins.add([compact(state), compact(district), pin].join(':'))
const domain = (v) => {
  try {
    const url = new URL(
      'https://' +
        String(v || '')
          .trim()
          .replace(/^https?:\/\//i, ''),
    )
    return url.hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
const byDomain = new Map(),
  counts = new Map()
for (const row of istem) {
  const host = domain(row.institute_website)
  if (host) byDomain.set(host, byDomain.has(host) ? null : row)
}
for (const row of institutions) {
  const host = domain(row.webSite)
  if (host) counts.set(host, (counts.get(host) || 0) + 1)
}
const aliases = {},
  pins = {}
const words = (s) =>
  new Set(
    String(s)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(
        (w) =>
          w.length > 2 &&
          ![
            'and',
            'the',
            'college',
            'institution',
            'university',
            'school',
            'institute',
            'technology',
            'for',
            'engineering',
            'government',
            'medical',
          ].includes(w),
      ),
  )
for (const row of institutions) {
  const { aisheCode: id, stateName, name, webSite, address1 } = row
  if (!existing.has(id) && districtById[id] && (row.instituteName || name)) {
    extra.push([name || row.instituteName, districtById[id], stateName, id].join(' · '))
    existing.add(id)
  }
  if (!existing.has(id) || !name) continue
  const host = domain(webSite)
  const alias = host.split('.')[0]
  if (
    counts.get(host) === 1 &&
    /^[a-z][a-z0-9]{2,13}$/.test(alias) &&
    /\.(ac|edu|org|gov)\.in$/.test(host) &&
    !/^(www|college|university|portal|education|admission|sites|gov|school)$/.test(alias)
  )
    aliases[id] = alias
  if (curated[id]) continue
  const district = compact(row.districtName),
    state = compact(stateName)
  const inDistrict = (pin) => districtPins.has([state, district, pin].join(':'))
  // Only accept a single six-digit candidate from the institution record,
  // never a PIN chosen from a district, phone number or neighbouring campus.
  const candidates = new Set()
  for (const text of [name, address1]) {
    const address = String(text || '').split(
      /\b(?:mob(?:ile)?|phone|tel|fax|ph|contact|telephone|cell)\b/i,
    )[0]
    for (const m of address.matchAll(/(?<!\d)([1-9]\d{2})\s?(\d{3})(?!\d)/g)) candidates.add(m[1] + m[2])
  }
  const other = byDomain.get(host)
  let matched = false
  if (
    other &&
    counts.get(host) === 1 &&
    compact(other.institute_state) === state &&
    compact(other.institute_city) === district &&
    /^[1-9]\d{5}$/.test(other.institute_pincode)
  ) {
    const key = words(name),
      alt = words(other.institute_name)
    const overlap = [...key].filter((x) => alt.has(x) && x !== district)
    if (overlap.length >= 2 || compact(other.institute_name) === compact(name)) {
      matched = true
      candidates.add(other.institute_pincode)
    }
  }
  const [pin] = candidates
  if (candidates.size === 1 && inDistrict(pin)) pins[id] = [pin, matched ? 'I-STEM' : 'AISHE']
}
for (const id of Object.keys(curated)) {
  const entry = curated[id]
  if (!existing.has(id) || !/^[1-9]\d{5}$/.test(entry.pin) || !entry.source.startsWith('https://'))
    throw Error('Invalid campus ' + id)
}
if (Object.keys(pins).length < 1000 || Object.keys(aliases).length < 1000)
  throw Error('Incomplete directory inputs')
fs.writeFileSync(
  data('campus-index.json.gz'),
  zlib.gzipSync(JSON.stringify({ extra, pins, aliases }), { level: 9 }),
)
console.log({
  institutions: existing.size,
  extra: extra.length,
  pins: Object.keys(pins).length + Object.keys(curated).length,
  aliases: Object.keys(aliases).length,
})
