// node scripts/khqr.test.mjs: self-check for app/utils/khqr.ts (the QR app's KHQR tab)
import assert from 'node:assert/strict'
import { KH_BANKS, bakongId, bankFor, checkCrc, crc16, khqrSummary, readTlv, renewTimes, setAmount, setBank, setField, tagAbout, withCrc, writeTlv } from '../app/utils/khqr.ts'

// The CRC-16/IBM-3740 check value
assert.equal(crc16('123456789'), '29B1')

const merchant = '00020101021130510016abaakhppxxx@abaa01151211209110909710208ABA Bank5204739253031165802KH5919Ousa Chea by O.CHEA6010PHNOM PENH624068360010PAYWAY@ABA01061894950208031956116304098B'
const remit = '00020101021229530016cadikhppxxx@cadi011300100053357230212Canadia Bank52040000530384054031.05802KH5911SAT SOVANDY6010Phnom Penh993400131765174265143011317652606651436304F3F6'

assert.equal(checkCrc(merchant).state, 'valid')
assert.equal(withCrc(merchant), merchant)
assert.equal(readTlv(merchant).error, '')
assert.equal(readTlv(remit).error, '')
// This sample's CRC is wrong as given (its data computes to BCF6), the case the Fix button is for
assert.deepEqual(checkCrc(remit), { state: 'invalid', found: 'F3F6', expected: 'BCF6' })
assert.equal(checkCrc(withCrc(remit)).state, 'valid')

const m = khqrSummary(readTlv(merchant).fields)
assert.equal(m.kind, 'Merchant')
assert.equal(m.dynamic, false)
assert.equal(m.accountId, 'abaakhppxxx@abaa')
assert.equal(m.bank, 'ABA Bank')
assert.equal(m.currency, 'KHR')

const r = khqrSummary(readTlv(remit).fields)
assert.equal(r.kind, 'Individual')
assert.equal(r.dynamic, true)
assert.equal(r.amount, '1.0')
assert.equal(r.currency, 'USD')
assert.equal(r.expiresAt, 1765260665143)

// A changed field breaks a good CRC; withCrc mends it
const edited = merchant.replace('ABA Bank', 'ABA BANK')
assert.deepEqual(checkCrc(edited), { state: 'invalid', found: '098B', expected: checkCrc(withCrc(edited)).found })
assert.equal(checkCrc(withCrc(edited)).state, 'valid')
assert.equal(checkCrc('000201').state, 'missing')
assert.equal(withCrc('000201'), '0002016304' + crc16('0002016304'))

// Each field knows where it sits in the payload, nested ones included
const fields = readTlv(merchant).fields
for (const f of [...fields, ...fields.flatMap(f => f.children ?? [])]) {
  assert.equal(merchant.slice(f.start, f.start + 4 + f.value.length), f.tag + String(f.value.length).padStart(2, '0') + f.value)
}

// Writing the fields back gives the same text; setting a time redoes the lengths and the checksum
assert.equal(writeTlv(readTlv(merchant).fields), merchant)
const later = setField(remit, '99', '01', '1800000000000')
assert.equal(checkCrc(later).state, 'valid')
assert.equal(khqrSummary(readTlv(later).fields).expiresAt, 1800000000000)
assert.equal(khqrSummary(readTlv(later).fields).createdAt, 1765174265143)
const short = setField(remit, '99', '01', '5')
assert.equal(readTlv(short).fields.find(f => f.tag === '99').value.length, 34 - 12)
assert.equal(checkCrc(short).state, 'valid')
assert.throws(() => setField(merchant, '99', '01', '1'), /no tag 99/)

assert.throws(() => setField('0002', '00', undefined, '01'), /says/)
// An amount added to a reusable code goes in tag order (after 53, before 58); clearing it takes it out
const priced = setField(merchant, '54', undefined, '12.50')
assert.deepEqual(readTlv(priced).fields.map(f => f.tag).slice(4, 7), ['53', '54', '58'])
assert.equal(khqrSummary(readTlv(priced).fields).amount, '12.50')
assert.equal(checkCrc(priced).state, 'valid')
assert.equal(setField(priced, '54', undefined, ''), merchant)
assert.equal(khqrSummary(readTlv(setField(merchant, '59', undefined, 'Ousa Shop')).fields).name, 'Ousa Shop')
assert.throws(() => setField(merchant, '59', undefined, 'x'.repeat(100)), /99/)
// Adding an amount makes the code dynamic; removing it makes it static again
const charged = khqrSummary(readTlv(setAmount(merchant, '5000')).fields)
assert.equal(charged.dynamic, true)
assert.equal(charged.amount, '5000')
assert.equal(setAmount(setAmount(merchant, '5000'), ''), merchant)
assert.equal(checkCrc(setAmount(merchant, '5000')).state, 'valid')
// Switching bank sets its Bakong ID and name together, and adds the name when the code had none
const moved = khqrSummary(readTlv(setBank(merchant, bankFor('ACLEDA Bank'))).fields)
assert.equal(moved.accountId, 'aclbkhppxxx@aclb')
assert.equal(moved.bank, 'ACLEDA Bank')
assert.equal(checkCrc(setBank(remit, bankFor('Wing Bank'))).state, 'valid')
const nameless = withCrc('000201010211' + '3020' + '0016abaakhppxxx@abaa') // tag 30 with an ID but no bank name
const named = setField(nameless, '30', '02', 'ABA Bank')
assert.deepEqual(readTlv(named).fields.find(f => f.tag === '30').children.map(c => c.tag), ['00', '02'])
assert.equal(checkCrc(named).state, 'valid')
assert.throws(() => setBank('000201010211', bankFor('ABA Bank')), /no account/)

// Renewing keeps the code's own lifetime (24 h for this one), counted from now
const renewed = khqrSummary(readTlv(renewTimes(remit, 1_800_000_000_000)).fields)
assert.equal(renewed.createdAt, 1_800_000_000_000)
assert.equal(renewed.expiresAt, 1_800_000_000_000 + 86_400_000)
assert.equal(checkCrc(renewTimes(remit, 1_800_000_000_000)).state, 'valid')
assert.throws(() => renewTimes(merchant, 1), /no tag 99/)
assert.equal(khqrSummary(readTlv(renewTimes(remit, 1_800_000_000_000, 1_900_000_000_000)).fields).expiresAt, 1_900_000_000_000)

// Broken input says why, and keeps what it read
const cut = readTlv('000201010212295300')
assert.equal(cut.fields.length, 2)
assert.match(cut.error, /Tag 29 says 53/)
assert.match(readTlv('hello').error, /two-digit tag/)

// Non-ASCII is hashed as UTF-8 bytes, so a Khmer name changes the CRC differently from its char codes
assert.notEqual(crc16('ក'), crc16('ក'.charCodeAt(0).toString()))

// Every field has an explanation, known or not
assert.match(tagAbout('63'), /checksum/)
assert.match(tagAbout('00', '29'), /Bakong/)
assert.match(tagAbout('68', '62'), /doesn’t know/)

// Banks are known by their name, or by the Bakong ID when the name is missing
assert.equal(bankFor('ABA Bank')?.domain, 'ababank.com')
assert.equal(bankFor(undefined, 'cadikhppxxx@cadi')?.name, 'Canadia Bank')
assert.equal(bankFor('Bank of Somewhere', 'someone@xyzz'), undefined)
assert.equal(bankFor('Cambodia Bank'), undefined) // "aba" inside a word isn't ABA
// Every bank's own name finds that bank, not one listed before it with a similar name
for (const b of KH_BANKS) assert.equal(bankFor(b.name)?.id, b.id, `${b.name} matched ${bankFor(b.name)?.id}`)
assert.equal(new Set(KH_BANKS.map(b => b.id)).size, KH_BANKS.length)
// Bakong IDs follow the SWIFT code, matching the two banks' real codes above
assert.equal(bakongId(bankFor('ABA Bank')), 'abaakhppxxx@abaa')
assert.equal(bakongId(bankFor('Canadia Bank')), 'cadikhppxxx@cadi')
assert.equal(bankFor(undefined, 'someone@aclb')?.name, 'ACLEDA Bank')
assert.equal(bankFor('KB Kookmin Bank Cambodia')?.id, 'prasac')
// No two banks share the four letters a Bakong ID ends in
const tails = KH_BANKS.filter(b => b.bic).map(b => b.bic.slice(0, 4))
assert.equal(new Set(tails).size, tails.length)

console.log('khqr: ok')
