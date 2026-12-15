// Budget in Excel: the "portable xlsx" layout another budget app exports (format com.budget.portable-xlsx).
// A Records sheet whose first columns are for people and the rest (hidden) for machines, Categories and
// Subcategories, and a hidden _Manifest. Writing fills that layout; reading takes any .xlsx and returns
// rows keyed by lower-cased header, like parseCSV, from the Records sheet or else the first visible one.
import type { ZipEntry } from '../zip'
import type { BudgetCategory, BudgetTransaction, Currency, PaymentMethod } from './types'

// ---------- Read ----------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
const unescapeXml = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e] ?? m)
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
// All the text runs inside a string cell or shared string (rich text splits one string into several)
const textOf = (xml: string) => [...xml.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(m => unescapeXml(m[1]!)).join('')
const colIndex = (ref: string) => [.../^[A-Z]+/.exec(ref)![0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1

export function xlsxRows(files: { path: string, content: string }[]): Record<string, string>[] {
  const file = (p: string) => files.find(f => f.path === p)?.content
  const wb = file('xl/workbook.xml')
  if (!wb) throw new Error('That isn’t an Excel workbook.')
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => ({
    name: unescapeXml(attr(m[0], 'name') ?? ''),
    hidden: /hidden/i.test(attr(m[0], 'state') ?? ''),
    rid: attr(m[0], 'r:id')
  }))
  const sheet = sheets.find(s => s.name.toLowerCase() === 'records') ?? sheets.find(s => !s.hidden)
  const rel = [...(file('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)].find(m => attr(m[0], 'Id') === sheet?.rid)
  const target = rel && attr(rel[0], 'Target')
  const xml = target && file(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  if (!xml) throw new Error('That workbook has no sheet to read.')

  const shared = [...(file('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]!))
  const grid: string[][] = []
  for (const row of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = []
    for (const c of (row[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1]!, 'r')
      const type = attr(c[1]!, 't')
      const inner = c[2] ?? ''
      const v = /<v>([^<]*)<\/v>/.exec(inner)?.[1]
      cells[ref ? colIndex(ref) : cells.length] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? textOf(inner) : unescapeXml(v ?? '')
    }
    grid.push(Array.from(cells, x => x ?? ''))
  }
  const [head, ...body] = grid.filter(r => r.some(c => c.trim()))
  if (!head) return []
  const keys = head.map(h => h.trim().toLowerCase())
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()]).filter(([k]) => k)))
}

// ---------- Write ----------

type Cell = string | number | boolean | null | undefined
interface Sheet {
  name: string
  headers: string[]
  rows?: Cell[][]
  hidden?: boolean
  /** Columns from here on are the machine ones, hidden as in the original (0-based) */
  machineFrom: number
}

// Every sheet of the format, in its order, with its columns; the ones Budget has no data for go out empty
const h = (s: string) => s.split('|')
const LAYOUT: Sheet[] = [
  { name: '_Manifest', hidden: true, machineFrom: 9, headers: h('key|value') },
  { name: 'Records', machineFrom: 12, headers: h('Ledger|Category|Subcategory|Currency|Price|Account|Recorder|Date|Time|Tag|Note|Transaction|source_uid|record_type|transfer_type|ledger_id|ledger_name|category_id|category_name|subcategory_id|subcategory_name|legacy_label|account_id|account_name|recorder_id|recorder_name|creator_user_id|last_modified_user_id|occurred_at_utc|timezone|original_currency|original_amount|system_currency|system_amount|account_currency|account_amount|ledger_currency|ledger_amount|note|is_income|is_repayment|parent_record_id|booking_id|ignore|ignore_from_expend|has_been_debited|status|source_has_image|created_by_method|created_at_utc|modified_at_utc|dependency_only|merchant') },
  { name: 'AccountTransactions', machineFrom: 7, headers: h('From|To|Currency|Price|Date|Time|Note|source_uid|entry_type|transfer_type|counterpart_entry_id|account_id|account_name|counterpart_account_id|counterpart_account_name|recorder_id|recorder_name|creator_user_id|last_modified_user_id|occurred_at_utc|timezone|is_income|is_repayment|original_currency|original_amount|system_currency|system_amount|account_currency|account_amount|counterpart_currency|counterpart_amount|note|booking_id|ignore|ignore_from_expend|has_been_debited|status|source_has_image|created_by_method|created_at_utc|modified_at_utc|dependency_only') },
  { name: 'Ledgers', hidden: true, machineFrom: 0, headers: h('source_uid|name|default_account_id|default_account_name|status|is_default|sort_order|created_at_utc|modified_at_utc|icon_name|color_hex') },
  { name: 'Categories', hidden: true, machineFrom: 0, headers: h('source_uid|ledger_id|ledger_name|name|is_income|status|is_default|sort_order|labels_json|created_at_utc|modified_at_utc|icon_name|color_hex') },
  { name: 'Subcategories', hidden: true, machineFrom: 0, headers: h('source_uid|category_id|category_name|name|is_default|sort_order|created_at_utc|modified_at_utc') },
  { name: 'Accounts', hidden: true, machineFrom: 0, headers: h('source_uid|name|bank_name|currency|account_type|bank_type|card_id|credit_limit|liability|start_date_utc|reset_date_utc|zero_mode|in_assets|hidden_assets|statement_day|repayment_date_utc|has_reminder|bill_day|include_bill_day|has_migrated_data|changelog_start_date_utc|status|is_default|sort_order|created_at_utc|modified_at_utc|icon_name|color_hex') },
  { name: 'Users', hidden: true, machineFrom: 0, headers: h('source_uid|display_name|start_date_utc|created_at_utc|modified_at_utc|is_current_user|color_hex') },
  { name: 'SubscriptionModels', hidden: true, machineFrom: 9, headers: h('Ledger|Name|Account|Note|Currency|Amount|Cycle|First Bill|Due Date|source_uid|ledger_id|ledger_name|account_id|account_name|user_id|name|note|currency|amount|period|payment_date_utc|end_date_utc|jumped_ids_json|status|is_default|sort_order|created_at_utc|modified_at_utc|dependency_only|icon|color') },
  { name: 'SubscriptionRecords', machineFrom: 7, headers: h('Subscription|Account|Date|Currency|Amount|Recorder|Note|source_uid|subscription_id|currency|amount|account_id|recorder_id|occurred_at_utc|note|has_been_debited|is_default|sort_order|created_at_utc|modified_at_utc') },
  { name: 'Savings', hidden: true, machineFrom: 9, headers: h('Name|Type|Currency|Initial Saving|Saving Goal|Start Date|Due Date|Default Amount|Saving Cycle|source_uid|name|icon|color|mode|currency|source_account_id|source_account_name|target_account_id|target_account_name|base_value|target_value|base_date_utc|target_date_utc|per_value|cycle_json|sort_order|created_at_utc|modified_at_utc') },
  { name: 'SavingRecords', machineFrom: 8, headers: h('Save Goal|Transaction|Date|Currency|Amount|Source Account|Dest Account|Note|source_uid|saving_id|status|currency|value|occurred_at_utc|source_account_id|source_account_name|target_account_id|target_account_name|note|has_been_debited|created_at_utc|modified_at_utc') },
  { name: 'Loans', machineFrom: 8, headers: h('Borrow/Lend|Counterparty|Amount|Currency|Happening Date|Due Date|Account|Note|source_uid|loan_type|amount|currency|target|loan_date_utc|end_date_utc|note|nick_name|icon_name|color_hex|account_id|account_name|in_assets|hidden_assets|status|sort_order|created_at_utc|modified_at_utc') },
  { name: 'LoanRecords', machineFrom: 7, headers: h('Counterparty|Type|Amount|Currency|Account|Date|Note|source_uid|loan_id|loan_type|amount|currency|account_id|account_name|occurred_at_utc|note|created_at_utc|modified_at_utc') },
  { name: 'RecordLabels', hidden: true, machineFrom: 0, headers: h('record_id|label|sort_order') },
  { name: 'Attachments', hidden: true, machineFrom: 0, headers: h('attachment_id|owner_type|owner_id|sheet_name|cell_reference|image_index|file_name|content_type|byte_count|sha256') }
]

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))

function cellXml(v: Cell, ref: string, style = '') {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${style}><v>${v}</v></c>` : ''
  if (typeof v === 'boolean') return `<c r="${ref}"${style} t="b"><v>${v ? 1 : 0}</v></c>`
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
}

function sheetXml(s: Sheet) {
  const all = [s.headers, ...(s.rows ?? [])]
  const last = `${colName(s.headers.length - 1)}${all.length}`
  // People's columns are wide enough to read; machine columns start hidden, as in the original
  const cols = s.headers.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i < s.machineFrom ? 18.7 : 24.7}"${i >= s.machineFrom ? ' hidden="1"' : ''} customWidth="1"/>`).join('')
  const rows = all.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cellXml(v, `${colName(x)}${y + 1}`, y ? '' : ' s="1"')).join('')}</row>`).join('')
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`
}

function workbookFiles(sheets: Sheet[]): ZipEntry[] {
  const first = sheets.findIndex(s => !s.hidden)
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  return [
    { path: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>`
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join('') + '</Types>' },
    { path: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { path: 'xl/workbook.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<bookViews><workbookView activeTab="${first}"/></bookViews><sheets>`
      + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')
      + '</sheets><definedNames>'
      + sheets.map((s, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(s.name)}'!$A$1:$${colName(s.headers.length - 1)}$${(s.rows?.length ?? 0) + 1}</definedName>`).join('')
      + '</definedNames></workbook>' },
    { path: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    // Two styles: plain, and the bold header on a pale blue fill
    { path: 'xl/styles.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    ...sheets.map((s, i) => ({ path: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(s) }))
  ]
}

export interface BudgetXlsxInput {
  transactions: BudgetTransaction[]
  categories: BudgetCategory[]
  methods: PaymentMethod[]
  primaryCurrency: Currency
  /** The amount in the primary currency, or undefined when there's no rate */
  toPrimary: (t: BudgetTransaction) => number | undefined
  /** true when the transactions are a filtered selection, not the whole history */
  filtered: boolean
  timezone?: string
  now?: Date
}

const LEDGER = { id: 'budget', name: 'Budget' }
const pad = (n: number) => String(n).padStart(2, '0')
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** The files of a .xlsx (pass them to makeZip) holding these transactions and every category */
export function budgetXlsx(o: BudgetXlsxInput): ZipEntry[] {
  const now = o.now ?? new Date()
  const tz = o.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const byId = new Map(o.categories.map(c => [c.id, c]))
  const name = (id: string) => byId.get(id)?.name ?? ''
  const method = (id: string) => o.methods.find(m => m.id === id)?.name ?? ''
  const sheets = LAYOUT.map(s => ({ ...s, rows: [] as Cell[][] }))
  const sheet = (n: string) => sheets.find(s => s.name === n)!

  const records = [...o.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  sheet('Records').rows = records.map((t) => {
    // Budget keeps the day only; the time is when it was logged, if it was logged that same day
    const logged = new Date(t.createdAt)
    const time = !Number.isNaN(logged.getTime()) && localDay(logged) === t.date ? `${pad(logged.getHours())}:${pad(logged.getMinutes())}` : ''
    const income = t.kind === 'income'
    return [
      LEDGER.name, name(t.categoryId), name(t.subcategoryId), t.currency, String(t.amount), method(t.method), '', t.date, time,
      t.tags.join('; '), t.note, income ? 'Income' : 'Expense',
      t.id, t.kind, 0, LEDGER.id, LEDGER.name, t.categoryId, name(t.categoryId), t.subcategoryId, name(t.subcategoryId), '',
      t.method, method(t.method), '', '', '', '', new Date(`${t.date}T${time || '00:00'}:00`).toISOString(), tz,
      t.currency, t.amount, o.primaryCurrency, o.toPrimary(t), '', 0, '', 0, t.note, income, false, '', '', false, false, true, 0, 0, '',
      t.createdAt, t.updatedAt, false, t.merchant
    ]
  })
  const tops = o.categories.filter(c => !c.parentId)
  sheet('Categories').rows = tops.map(c => [c.id, LEDGER.id, LEDGER.name, c.name, c.kind === 'income', 0, !!c.builtin, c.order, '[]', c.createdAt, c.updatedAt, c.icon, ''])
  sheet('Subcategories').rows = o.categories.filter(c => c.parentId).map(c => [c.id, c.parentId, name(c.parentId!), c.name, !!c.builtin, c.order, c.createdAt, c.updatedAt])
  sheet('Ledgers').rows = [[LEDGER.id, LEDGER.name, '', '', 0, true, 0, now.toISOString(), now.toISOString(), '', '']]

  const count = (n: string) => sheet(n).rows.length
  sheet('_Manifest').rows = Object.entries({
    format_id: 'com.budget.portable-xlsx', schema_version: 7, export_id: crypto.randomUUID(), app_version: 'ousa-app budget', app_build: '',
    exported_at_utc: now.toISOString(), timezone: tz, base_currency: o.primaryCurrency,
    scope: o.filtered ? 'filtered_records' : 'selected_ledgers_full_history', range_start_utc: '', range_end_utc: '', range_end_exclusive: false,
    date_encoding: 'iso8601_utc_fractional_seconds', amount_encoding: 'xlsx_number_double', null_encoding: 'blank_cell', source_uid_encoding: 'budget_record_id',
    image_column_prefix: 'remark_image_', image_scope: 'transaction_remarks_only', images_embedded: false, native_import_requires_ai: false,
    derived_caches_included: false, cloud_sync_state_included: false, sharing_permissions_included: false,
    capabilities: 'stable_ids,typed_amounts,utc_dates,relationships',
    ...Object.fromEntries(['Records', 'AccountTransactions', 'Ledgers', 'Categories', 'Subcategories', 'Accounts', 'Users', 'SubscriptionModels', 'SubscriptionRecords', 'Savings', 'SavingRecords', 'Loans', 'LoanRecords', 'RecordLabels', 'Attachments']
      .map(n => [`${n.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toLowerCase()}_count`, count(n)])),
    sheet_count: sheets.length
  })
  return workbookFiles(sheets)
}
