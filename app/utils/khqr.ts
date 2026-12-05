// KHQR (Cambodia's Bakong payment QR, built on EMVCo merchant QR): read its tag-length-value fields,
// check and fix the CRC in tag 63. Self-check: node scripts/khqr.test.mjs

export interface TlvField {
  tag: string
  value: string
  /** Where the field's tag starts in the whole payload; it ends at start + 4 + value.length */
  start: number
  /** A template tag's own fields (29, 30, 62, 99…), when its value reads cleanly as TLV */
  children?: TlvField[]
}

export interface TlvRead {
  fields: TlvField[]
  /** Why reading stopped early; empty when the whole payload was read */
  error: string
}

// Tags whose value is itself TLV: merchant account templates, additional data, language, Bakong's timestamp
export const isTemplate = (tag: string) => {
  const n = Number(tag)
  return (n >= 26 && n <= 51) || n === 62 || n === 64 || n >= 80
}

export function readTlv(data: string, nested = true, base = 0): TlvRead {
  const fields: TlvField[] = []
  let at = 0
  while (at < data.length) {
    const tag = data.slice(at, at + 2)
    const len = data.slice(at + 2, at + 4)
    if (!/^\d\d$/.test(tag)) return { fields, error: `Character ${at + 1}: “${tag}” isn’t a two-digit tag.` }
    if (!/^\d\d$/.test(len)) return { fields, error: `Tag ${tag} has no two-digit length.` }
    const value = data.slice(at + 4, at + 4 + Number(len))
    if (value.length < Number(len)) return { fields, error: `Tag ${tag} says ${Number(len)} characters but only ${value.length} are left.` }
    const field: TlvField = { tag, value, start: base + at }
    if (nested && isTemplate(tag)) {
      const inner = readTlv(value, false, base + at + 4)
      if (!inner.error && inner.fields.length) field.children = inner.fields
    }
    fields.push(field)
    at += 4 + Number(len)
  }
  return { fields, error: '' }
}

/** CRC-16/IBM-3740 (CCITT-FALSE: poly 0x1021, init 0xFFFF) over the UTF-8 bytes, as 4 hex digits */
export function crc16(text: string) {
  let crc = 0xFFFF
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export type Checksum = { state: 'valid' | 'invalid', found: string, expected: string } | { state: 'missing' }

// Tag 63 is always last and 4 long; its CRC covers everything before it, "6304" included
export function checkCrc(payload: string): Checksum {
  const m = /6304([0-9A-Fa-f]{4})$/.exec(payload)
  if (!m) return { state: 'missing' }
  const found = m[1]!.toUpperCase()
  const expected = crc16(payload.slice(0, -4))
  return { state: found === expected ? 'valid' : 'invalid', found, expected }
}

/** The payload with tag 63 (re)computed: replaces a trailing one, or adds it */
export function withCrc(payload: string) {
  const body = payload.replace(/6304[0-9A-Fa-f]{4}$/, '') + '6304'
  return body + crc16(body)
}

/** Fields back to text, each with its length worked out again */
export const writeTlv = (fields: TlvField[]): string => fields.map((f) => {
  const value = f.children ? writeTlv(f.children) : f.value
  return f.tag + String(value.length).padStart(2, '0') + value
}).join('')

/**
 * The payload with one field (or one inside a template, like 99.01) set to a new value, its lengths redone
 * and the checksum recomputed. A top-level field that's missing is added in tag order; an empty value
 * removes it. Throws when the payload doesn't read cleanly or a value outgrows 99 characters.
 */
export function setField(payload: string, tag: string, sub: string | undefined, value: string) {
  const { fields, error } = readTlv(payload)
  if (error) throw new Error(error)
  let next = fields.filter(f => f.tag !== '63')
  if (sub) {
    const parent = next.find(f => f.tag === tag)
    if (!parent) throw new Error(`The code has no tag ${tag}.`)
    if (!parent.children) throw new Error(`Tag ${tag} doesn’t hold other fields.`)
    const kids = parent.children.some(c => c.tag === sub)
      ? parent.children.map(c => (c.tag === sub ? { ...c, value } : c))
      : [...parent.children, { tag: sub, value, start: 0 }].sort((x, y) => Number(x.tag) - Number(y.tag))
    next = next.map(f => (f === parent ? { ...f, children: kids } : f))
  } else if (!value) {
    next = next.filter(f => f.tag !== tag)
  } else if (next.some(f => f.tag === tag)) {
    next = next.map(f => (f.tag === tag ? { ...f, value, children: undefined } : f))
  } else {
    const at = next.findIndex(f => Number(f.tag) > Number(tag))
    next.splice(at < 0 ? next.length : at, 0, { tag, value, start: 0 })
  }
  if (next.some(f => (f.children ? writeTlv(f.children) : f.value).length > 99)) throw new Error('A field would be longer than 99 characters.')
  return withCrc(writeTlv(next))
}

/**
 * The payload with a new amount (tag 54). A code with an amount is for one payment, so tag 01 becomes 12
 * (dynamic); an empty amount removes tag 54 and makes it reusable again (11, static).
 */
export const setAmount = (payload: string, amount: string) =>
  setField(setField(payload, '54', undefined, amount), '01', undefined, amount ? '12' : '11')

/** The payload paid through another bank: its Bakong ID (field 00) and name (field 02) in tag 29 or 30 */
export function setBank(payload: string, bank: KhBank) {
  const id = bakongId(bank)
  if (!id) throw new Error(`${bank.name} has no Bakong ID here.`)
  const account = readTlv(payload).fields.find(f => f.tag === '29' || f.tag === '30')
  if (!account) throw new Error('The code has no account (tag 29 or 30).')
  return setField(setField(payload, account.tag, '00', id), account.tag, '02', bank.name)
}

/**
 * An expired code made valid again: created becomes `now` and the expiry `now` plus the code's own lifetime
 * (expiry minus created), or 24 hours when that can't be read; `until` sets the expiry instead (1 week,
 * 1 month…). Tag 99 has to be there already.
 */
export function renewTimes(payload: string, now: number, until?: number) {
  const times = readTlv(payload).fields.find(f => f.tag === '99')?.children
  const created = Number(times?.find(c => c.tag === '00')?.value)
  const expires = Number(times?.find(c => c.tag === '01')?.value)
  const life = expires > created ? expires - created : 86_400_000
  const withExpiry = setField(payload, '99', '01', String(until ?? now + life))
  return times?.some(c => c.tag === '00') ? setField(withExpiry, '99', '00', String(now)) : withExpiry
}

const NAMES: Record<string, string> = {
  '00': 'Payload format', '01': 'Static or dynamic', '15': 'UnionPay', '29': 'Individual account', '30': 'Merchant account',
  '52': 'Merchant category (MCC)', '53': 'Currency', '54': 'Amount', '55': 'Tip or fee', '58': 'Country',
  '59': 'Name', '60': 'City', '61': 'Postal code', '62': 'Additional data', '63': 'Checksum (CRC)',
  '64': 'Name in another language', '99': 'Created and expiry time'
}
const CHILD_NAMES: Record<string, Record<string, string>> = {
  29: { '00': 'Bakong account ID', '01': 'Account information', '02': 'Bank' },
  30: { '00': 'Bakong account ID', '01': 'Merchant ID', '02': 'Bank' },
  62: { '01': 'Bill number', '02': 'Mobile number', '03': 'Store label', '07': 'Terminal label', '08': 'Purpose' },
  64: { '00': 'Language', '01': 'Name', '02': 'City' },
  99: { '00': 'Created', '01': 'Expires' }
}

export function tagName(tag: string, parent?: string) {
  if (parent) return CHILD_NAMES[parent]?.[tag] ?? (Number(parent) >= 26 && Number(parent) <= 51 && tag === '00' ? 'Account ID' : 'Field')
  return NAMES[tag] ?? (isTemplate(tag) ? 'Account template' : 'Field')
}

// What each field is for, shown when you hover or tap its name
const ABOUT: Record<string, string> = {
  '00': 'Version of the EMV QR format the code follows. Always 01.',
  '01': '11 means a reusable (static) code where the payer types the amount; 12 means a code for one payment (dynamic), usually with a set amount and an expiry.',
  '15': 'UnionPay merchant account, so UnionPay apps can pay this code too.',
  '29': 'A person’s Bakong account: holds the account ID, account details and the bank.',
  '30': 'A shop’s Bakong account: holds the account ID, merchant ID and the bank.',
  '52': 'Merchant category code: four digits for the kind of business, like 5812 for restaurants. 0000 when not set.',
  '53': 'Currency as an ISO 4217 number: 116 is riel (KHR), 840 is US dollar (USD).',
  '54': 'The amount to pay. When it’s missing, the payer types the amount.',
  '55': 'Whether the payer’s app asks for a tip or adds a convenience fee.',
  '58': 'Country of the merchant as a two-letter code: KH for Cambodia.',
  '59': 'The name the payer sees before paying: the person or shop receiving the money.',
  '60': 'City of the person or shop receiving the money.',
  '61': 'Postal code of the merchant.',
  '62': 'Extra details for the payment: bill number, phone number, store or terminal label, purpose.',
  '63': 'CRC-16 checksum of everything before it. Bank apps refuse a code whose checksum doesn’t match, so any change to the code must recompute it.',
  '64': 'The name and city again in a second language, such as Khmer.',
  '99': 'Bakong timestamps for a one-payment code: when it was made and when it stops working.'
}
const CHILD_ABOUT: Record<string, Record<string, string>> = {
  29: { '00': 'Bakong account ID, like name@bank: where the money goes.', '01': 'The account number or other details at the bank.', '02': 'The bank that holds the account.' },
  30: { '00': 'Bakong account ID, like name@bank: where the money goes.', '01': 'The merchant’s ID at the bank.', '02': 'The bank that holds the account.' },
  62: { '01': 'Bill or invoice number, so the shop can match the payment to it.', '02': 'The merchant’s mobile number.', '03': 'Which shop or branch the code belongs to.', '07': 'Which till or device made the code.', '08': 'What the payment is for, shown to the payer.' },
  64: { '00': 'Language of the alternate name, like km for Khmer.', '01': 'The name in the other language.', '02': 'The city in the other language.' },
  99: { '00': 'When the code was made, in milliseconds since 1 January 1970 (UTC).', '01': 'When the code stops working, in milliseconds since 1 January 1970 (UTC). Bank apps refuse it after this.' }
}

export function tagAbout(tag: string, parent?: string) {
  if (parent) return CHILD_ABOUT[parent]?.[tag] ?? 'A field this page doesn’t know. It’s kept and passed on to the bank as it is.'
  return ABOUT[tag] ?? (isTemplate(tag) ? 'Account details for another payment network that can pay this code.' : 'A field this page doesn’t know. It’s kept and passed on to the bank as it is.')
}

// Cambodian banks, microfinance institutions and wallets on Bakong, for their name and logo. Logos are
// saved in public/banks/<id>.png by scripts/bank-logos.mjs (run it again when one is added or changes).
// Matched on the bank name in the code, or failing that the part after @ in the Bakong account ID.
// Sources: Bakong member list (vattanacbank.com) and Wikipedia's list of banks in Cambodia, December 2026.
export type BankKind = 'Bank' | 'Microfinance' | 'Payments'
export interface KhBank {
  id: string
  name: string
  kind: BankKind
  /** The site its logo comes from; banks without one show a bank icon */
  domain?: string
  /** Head-office SWIFT code, from theswiftcodes.com (active codes, December 2026) */
  bic?: string
  match: RegExp
}

export const KH_BANKS: KhBank[] = [
  { id: 'aba', name: 'ABA Bank', kind: 'Bank', domain: 'ababank.com', bic: 'ABAAKHPP', match: /\baba\b|advanced bank of asia/i },
  { id: 'acleda', name: 'ACLEDA Bank', kind: 'Bank', domain: 'acledabank.com.kh', bic: 'ACLBKHPP', match: /acleda/i },
  { id: 'aeon', name: 'AEON Specialized Bank', kind: 'Bank', domain: 'aeon.com.kh', match: /\baeon\b/i },
  { id: 'agribank', name: 'Agribank Cambodia', kind: 'Bank', domain: 'agribank.com.kh', bic: 'VBAAKHPP', match: /agribank/i },
  { id: 'ardb', name: 'Agricultural and Rural Development Bank', kind: 'Bank', domain: 'www.ardb.com.kh', bic: 'ARDMKHPP', match: /\bardb\b|agricultural and rural/i },
  { id: 'apd', name: 'Asia-Pacific Development Bank', kind: 'Bank', domain: 'apdbank.com.kh', bic: 'ADEOKHPP', match: /asia[- ]?pacific|\bapd\b/i },
  { id: 'bangkok', name: 'Bangkok Bank', kind: 'Bank', domain: 'www.bangkokbank.com', bic: 'BKKBKHPP', match: /bangkok bank/i },
  { id: 'bidc', name: 'BIDC Bank', kind: 'Bank', domain: 'bidc.com.kh', bic: 'IDBCKHPP', match: /\bbidc\b/i },
  { id: 'boc', name: 'Bank of China (Cambodia)', kind: 'Bank', domain: 'bankofchina.com.kh', bic: 'BKCHKHPP', match: /bank of china/i },
  { id: 'bic', name: 'BIC (Cambodia) Bank', kind: 'Bank', domain: 'bicbank.com.kh', bic: 'BIOBKHPP', match: /\bb\.?i\.?c\b/i },
  { id: 'bridge', name: 'BRIDGE Bank', kind: 'Bank', domain: 'bridgebank.com.kh', bic: 'BIDGKHPP', match: /\bbridge\b/i },
  { id: 'bred', name: 'BRED Bank (Cambodia)', kind: 'Bank', domain: 'bredcambodia.com', bic: 'BREDKHP2', match: /\bbred\b/i },
  { id: 'cab', name: 'Cambodia Asia Bank', kind: 'Bank', domain: 'cab.com.kh', bic: 'CABCKHPP', match: /cambodia asia|\bcab\b/i },
  { id: 'postbank', name: 'Cambodia Post Bank', kind: 'Bank', domain: 'cambodiapostbank.com', bic: 'CPBPKHP2', match: /post ?bank/i },
  { id: 'ccb', name: 'Cambodian Commercial Bank', kind: 'Bank', domain: 'scb.co.th', bic: 'SICOKHPP', match: /cambodian commercial|\bccb\b/i },
  { id: 'cpbank', name: 'Cambodian Public Bank', kind: 'Bank', domain: 'cpbebank.com', bic: 'CPBLKHPP', match: /public bank|cpbank/i },
  { id: 'canadia', name: 'Canadia Bank', kind: 'Bank', domain: 'canadiabank.com.kh', bic: 'CADIKHPP', match: /canadia/i },
  { id: 'cathay', name: 'Cathay United Bank (Cambodia)', kind: 'Bank', domain: 'www.cathaybk.com.kh', bic: 'CSBCKHPP', match: /cathay/i },
  { id: 'chief', name: 'CHIEF Commercial Bank', kind: 'Bank', domain: 'www.chiefbank.com.kh', bic: 'CHBCKHPP', match: /\bchief\b/i },
  { id: 'chipmong', name: 'Chip Mong Bank', kind: 'Bank', domain: 'chipmongbank.com', bic: 'CHNOKHPP', match: /chip ?mong/i },
  { id: 'cimb', name: 'CIMB Bank', kind: 'Bank', domain: 'cimbbank.com.kh', bic: 'CIBBKHPP', match: /\bcimb\b/i },
  { id: 'dgb', name: 'DGB Bank', kind: 'Bank', domain: 'dgbcambodia.com', bic: 'DAEBKHPP', match: /\bdgb\b/i },
  { id: 'ftb', name: 'Foreign Trade Bank', kind: 'Bank', domain: 'ftbbank.com', bic: 'FTCCKHPP', match: /foreign trade|\bftb\b/i },
  { id: 'hattha', name: 'Hattha Bank', kind: 'Bank', domain: 'www.hatthabank.com', bic: 'HATHKHPP', match: /hattha/i },
  { id: 'hlb', name: 'Hong Leong Bank (Cambodia)', kind: 'Bank', domain: 'www.hlb.com.kh', bic: 'HLBBKHPP', match: /hong ?leong|\bhlb\b/i },
  { id: 'jtrust', name: 'J Trust Royal Bank', kind: 'Bank', domain: 'jtrustroyal.com', bic: 'TCABKHPP', match: /j ?trust/i },
  { id: 'kasikorn', name: 'Kasikorn Bank (Cambodia)', kind: 'Bank', domain: 'www.kasikornbank.com.kh', bic: 'KASIKHPP', match: /kasikorn/i },
  { id: 'prasac', name: 'KB Prasac Bank', kind: 'Bank', domain: 'kbprasacbank.com.kh', bic: 'CZNBKHPP', match: /prasac|kookmin/i },
  { id: 'krungthai', name: 'Krung Thai Bank', kind: 'Bank', domain: 'krungthai.com', match: /krung ?thai/i },
  { id: 'lolc', name: 'LOLC (Cambodia)', kind: 'Bank', domain: 'lolc.com.kh', bic: 'LOLCKHPP', match: /\blolc\b/i },
  { id: 'maybank', name: 'Maybank (Cambodia)', kind: 'Bank', domain: 'www.maybank2u.com.kh', bic: 'MBBEKHPP', match: /maybank/i },
  { id: 'oriental', name: 'Oriental Bank', kind: 'Bank', domain: 'www.orientalbank.com.kh', bic: 'ORENKHPP', match: /oriental/i },
  { id: 'phillip', name: 'Phillip Bank', kind: 'Bank', domain: 'www.phillipbank.com.kh', bic: 'HDSBKHPP', match: /phillip/i },
  { id: 'ppcbank', name: 'PPCBank', kind: 'Bank', domain: 'ppcbank.com.kh', bic: 'PPCBKHPP', match: /ppc ?bank|phnom penh commercial/i },
  { id: 'prince', name: 'Prince Bank', kind: 'Bank', domain: 'princebank.com.kh', bic: 'PINCKHPP', match: /prince/i },
  { id: 'rhb', name: 'RHB Bank (Cambodia)', kind: 'Bank', domain: 'rhbgroup.com.kh', bic: 'OSKIKHPP', match: /\brhb\b/i },
  { id: 'sacombank', name: 'Sacombank Cambodia', kind: 'Bank', domain: 'sacombank.com.kh', match: /sacombank/i },
  { id: 'sathapana', name: 'Sathapana Bank', kind: 'Bank', domain: 'sathapana.com.kh', bic: 'SBPLKHPP', match: /sathapana/i },
  { id: 'sbi', name: 'SBI Ly Hour Bank', kind: 'Bank', domain: 'sbilhbank.com.kh', bic: 'SBHRKHPP', match: /\bsbi\b|ly ?hour bank/i },
  { id: 'shinhan', name: 'Shinhan Bank (Cambodia)', kind: 'Bank', domain: 'shinhan.com.kh', bic: 'SHBKKHPP', match: /shinhan/i },
  { id: 'stanchart', name: 'Standard Chartered', kind: 'Bank', domain: 'sc.com', match: /standard chartered/i },
  { id: 'ucb', name: 'Union Commercial Bank', kind: 'Bank', domain: 'ucb.com.kh', bic: 'UCBPKHPP', match: /union commercial|\bucb\b/i },
  { id: 'vattanac', name: 'Vattanac Bank', kind: 'Bank', domain: 'vattanacbank.com', bic: 'VBLCKHPP', match: /vattanac/i },
  { id: 'wing', name: 'Wing Bank', kind: 'Bank', domain: 'wingbank.com.kh', bic: 'WIGCKHPP', match: /\bwing\b/i },
  { id: 'woori', name: 'Woori Bank (Cambodia)', kind: 'Bank', domain: 'wooribank.com.kh', bic: 'HVBKKHPP', match: /woori/i },
  { id: 'alpha', name: 'Alpha Commercial Bank', kind: 'Bank', bic: 'APCOKHPP', match: /alpha commercial/i },
  { id: 'booyoung', name: 'Booyoung Khmer Bank', kind: 'Bank', bic: 'BKBCKHPP', match: /booyoung/i },
  { id: 'mekong', name: 'Cambodia Mekong Bank', kind: 'Bank', bic: 'MKGBKHPP', match: /mekong/i },
  { id: 'firstcommercial', name: 'First Commercial Bank', kind: 'Bank', bic: 'FCBKKHPP', match: /first commercial/i },
  { id: 'icbc', name: 'ICBC Phnom Penh', kind: 'Bank', bic: 'ICBKKHPP', match: /\bicbc\b/i },
  { id: 'ibk', name: 'Industrial Bank of Korea', kind: 'Bank', bic: 'IBKOKHPP', match: /industrial bank of korea|\bibk\b/i },
  { id: 'mega', name: 'Mega International Commercial Bank', kind: 'Bank', bic: 'ICBCKHPP', match: /mega international/i },
  { id: 'panda', name: 'Panda Commercial Bank', kind: 'Bank', bic: 'PNCOKHPP', match: /panda/i },
  { id: 'taiwancoop', name: 'Taiwan Cooperative Bank', kind: 'Bank', bic: 'TACBKHPP', match: /taiwan cooperative/i },
  { id: 'amk', name: 'AMK Bank', kind: 'Bank', domain: 'www.amkbank.com.kh', bic: 'AMIUKHPP', match: /\bamk\b/i },
  { id: 'amret', name: 'Amret', kind: 'Microfinance', domain: 'amret.com.kh', match: /amret/i },
  { id: 'wbfinance', name: 'WB Finance', kind: 'Microfinance', domain: 'wbfinance.com.kh', match: /\bwb finance\b/i },
  { id: 'asiaweiluy', name: 'Asia Wei Luy', kind: 'Payments', domain: 'asiaweiluy.com', match: /wei ?luy/i },
  { id: 'coolcash', name: 'CoolCash', kind: 'Payments', domain: 'coolcashcambodia.com', match: /cool ?cash/i },
  { id: 'emoney', name: 'E-Money', kind: 'Payments', domain: 'emoney.com.kh', match: /\be-?money\b/i },
  { id: 'lyhourpay', name: 'Ly Hour Pay Pro', kind: 'Payments', domain: 'lyhourpaypro.com', match: /ly ?hour pay/i },
  { id: 'pipay', name: 'Pi Pay', kind: 'Payments', domain: 'pipay.com', match: /\bpi ?pay\b/i },
  { id: 'speedpay', name: 'Speedpay', kind: 'Payments', domain: 'speedpay.com.kh', match: /speed ?pay/i },
  { id: 'truemoney', name: 'TrueMoney', kind: 'Payments', domain: 'www.truemoney.com.kh', match: /true ?money/i },
  { id: 'bakong', name: 'Bakong', kind: 'Payments', domain: 'bakong.nbc.gov.kh', match: /bakong/i }
]

/**
 * A bank's Bakong ID: its SWIFT code, then "xxx@" and the code's first four letters, all lower case
 * (ABAAKHPP → abaakhppxxx@abaa). Worked out from the pattern every bank's KHQR codes follow.
 */
export const bakongId = (b: KhBank) => b.bic && `${b.bic.toLowerCase()}xxx@${b.bic.slice(0, 4).toLowerCase()}`

export function bankFor(bank?: string, accountId?: string) {
  const suffix = accountId?.includes('@') ? accountId.slice(accountId.indexOf('@') + 1).toLowerCase() : ''
  return (bank && KH_BANKS.find(b => b.match.test(bank))) || (suffix && KH_BANKS.find(b => b.bic?.slice(0, 4).toLowerCase() === suffix)) || undefined
}

export const KHQR_CURRENCIES: Record<string, 'USD' | 'KHR'> = { 840: 'USD', 116: 'KHR' }

/** What a person wants to know about a KHQR, from its fields */
export function khqrSummary(fields: TlvField[]) {
  const get = (tag: string) => fields.find(f => f.tag === tag)
  const account = get('29') ?? get('30')
  const sub = (tag: string) => account?.children?.find(c => c.tag === tag)?.value
  const time = (tag: string) => {
    const v = get('99')?.children?.find(c => c.tag === tag)?.value
    return v && /^\d+$/.test(v) ? Number(v) : undefined
  }
  return {
    kind: account?.tag === '30' ? 'Merchant' : account ? 'Individual' : undefined,
    dynamic: get('01')?.value === '12',
    name: get('59')?.value,
    city: get('60')?.value,
    accountId: sub('00'),
    bank: sub('02'),
    currency: KHQR_CURRENCIES[get('53')?.value ?? ''],
    currencyCode: get('53')?.value,
    amount: get('54')?.value,
    mcc: get('52')?.value,
    createdAt: time('00'),
    expiresAt: time('01')
  }
}
