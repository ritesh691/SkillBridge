// Build a searchable, local-only directory from GeoNames CC BY 4.0 exports.
// Source names and rebuild instructions are in README.md.
const fs = require('node:fs')
const path = require('node:path')
const folder = process.argv[2]
if (!folder) throw Error('Pass the GeoNames input folder.')
const rows = (file) =>
  fs
    .readFileSync(path.join(folder, file + '.txt'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('\t'))
const countries = new Map(rows('countryInfo').map((row) => [row[0], row[4]]))
const regions = new Map(rows('admin1CodesASCII').map((row) => [row[0], row[2]]))
const cities = rows('cities15000')
  .filter((row) => row[2] && countries.has(row[8]))
  .sort((a, b) => Number(b[14]) - Number(a[14]))
  .map((row) => {
    const region = regions.get(row[8] + '.' + row[10])
    return [...new Set([row[2], region, countries.get(row[8])].filter(Boolean))].join(', ')
  })
const labels = [...new Set([...countries.values(), ...cities])]
if (!labels.includes('Ghaziabad, Uttar Pradesh, India') || !labels.includes('Noida, Uttar Pradesh, India'))
  throw Error('Check the GeoNames input format before replacing the directory.')
fs.writeFileSync(path.join(__dirname, '../public/places.json'), JSON.stringify(labels))
console.log(countries.size, 'country/territory codes,', new Set(cities).size, 'distinct place labels')
