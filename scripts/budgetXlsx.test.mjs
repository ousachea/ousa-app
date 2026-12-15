// node scripts/budgetXlsx.test.mjs [path/to/Budget.xlsx]: self-check for app/utils/budget/xlsx.ts
// Writes a workbook, reads it back through the zip reader, and, given a real export, reads that too.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { budgetXlsx, xlsxRows } from '../app/utils/budget/xlsx.ts'
import { makeZip, makeZipDeflated, readZip } from '../app/utils/zip.ts'

const now = '2026-12-01T05:20:52.622Z'
const cat = (id, name, parentId = null) => ({ id, name, parentId, kind: 'expense', icon: '🍱', color: 'c1', order: 1, createdAt: now, updatedAt: now })
const tx = (id, amount, note, extra = {}) => ({
  id, kind: 'expense', amount, currency: 'USD', categoryId: 'daily', subcategoryId: 'daily.food', date: '2026-12-01',
  note, method: 'cash', merchant: '', tags: [], createdAt: now, updatedAt: now, ...extra
})
const files = budgetXlsx({
  transactions: [tx('a', 1.5, 'Drink'), tx('b', 1.5, 'Drink'), tx('c', 4000, 'Tea & <milk> "hot"', { currency: 'KHR', tags: ['x', 'y'], merchant: 'Café' })],
  categories: [cat('daily', 'Daily'), cat('daily.food', 'Food 🍱', 'daily')],
  methods: [{ id: 'cash', name: 'Cash' }],
  primaryCurrency: 'USD',
  toPrimary: t => (t.currency === 'USD' ? t.amount : t.amount / 4000),
  filtered: false
})
assert.ok(files.some(f => f.path === 'xl/worksheets/sheet16.xml'), 'all 16 sheets')

const back = xlsxRows(await readZip(makeZip(files)))
assert.equal(back.length, 3)
const c = back.find(r => r.source_uid === 'c')
assert.equal(c.category, 'Daily')
assert.equal(c.subcategory, 'Food 🍱')
assert.equal(c.price, '4000')
assert.equal(c.currency, 'KHR')
assert.equal(c.note, 'Tea & <milk> "hot"')
assert.equal(c.tag, 'x; y')
assert.equal(c.merchant, 'Café')
assert.equal(c.account, 'Cash')
assert.equal(c.record_type, 'expense')
assert.equal(c.system_amount, '1')
assert.equal(c.is_income, '0')
assert.deepEqual(back.map(r => r.source_uid).sort(), ['a', 'b', 'c'], 'same-looking rows keep their own ids')
assert.deepEqual(xlsxRows(await readZip(await makeZipDeflated(files))), back, 'compressed reads the same')

// Shared strings and rich text, the way Excel itself saves
assert.deepEqual(xlsxRows([
  { path: 'xl/workbook.xml', content: '<workbook><sheets><sheet name="Hidden" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Sheet1" sheetId="2" r:id="rId2"/></sheets></workbook>' },
  { path: 'xl/_rels/workbook.xml.rels', content: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>' },
  { path: 'xl/sharedStrings.xml', content: '<sst><si><t>Date</t></si><si><r><t>Am</t></r><r><t>ount</t></r></si><si><t>A &amp; B</t></si></sst>' },
  { path: 'xl/worksheets/sheet2.xml', content: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3"><v>46000</v></c><c r="B3" t="s"><v>2</v></c><c r="C3"><v>2.5</v></c></row></sheetData></worksheet>' }
]), [{ date: '46000', amount: '2.5' }])

const real = process.argv[2]
if (real) {
  const rows = xlsxRows(await readZip(new Blob([await readFile(real)])))
  console.log(`${real}: ${rows.length} records; first:`, Object.fromEntries(['date', 'price', 'currency', 'category', 'subcategory', 'note', 'record_type', 'source_uid'].map(k => [k, rows[0][k]])))
  assert.equal(new Set(rows.map(r => r.source_uid)).size, rows.length, 'every record has its own id')
}
console.log('budgetXlsx: all checks passed')
