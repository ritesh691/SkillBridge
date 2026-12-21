// Use the same AISHE mirror snapshot as the directory. Keep only public
// classification fields, never staff contacts or street addresses.
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { gzipSync } = require('node:zlib')
const records = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const types = {}
for (const row of records) {
  if (!['colleges', 'universities', 'standalones'].includes(row.institutionCategory)) continue
  if (!/^[CSU]-\d+$/.test(row.aisheCode)) continue
  // The source export spells management "manegement".
  types[row.aisheCode] = [row.institutionType, row.manegement ?? row.management ?? null]
}
if (!types['C-46385'] || !types['U-0120']) throw Error('Unexpected institution data format')
writeFileSync(join(__dirname, '../data/institution-types.json.gz'), gzipSync(JSON.stringify(types)))
console.log(Object.keys(types).length, 'institution classifications saved')
