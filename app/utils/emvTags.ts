// Every tag the EMVCo QR standard (Merchant-Presented Mode, v1.1) defines, which KHQR builds on,
// plus the ones KHQR adds. `khqr` marks what Bakong codes use; `seen` lists countries' schemes that
// use a template, as examples rather than a full list.
export interface EmvSub { tag: string, name: string, about?: string, khqr?: boolean }
export interface EmvTag {
  tag: string // one tag, or a range like 02–03
  name: string
  about: string
  need?: 'Required' | 'Optional' | 'Conditional'
  khqr?: boolean
  seen?: string
  subs?: EmvSub[]
}

const ACCOUNT_SUBS: EmvSub[] = [
  { tag: '00', name: 'Globally unique identifier', about: 'Who the template is for: an app ID or a reversed domain like SG.PAYNOW.' },
  { tag: '01–99', name: 'Payment network fields', about: 'Defined by the network named in 00: account, merchant ID, bank and so on.' }
]

export const EMV_TAGS: EmvTag[] = [
  { tag: '00', name: 'Payload format indicator', need: 'Required', khqr: true, about: 'Version of the format. Always 01, and always first.' },
  { tag: '01', name: 'Point of initiation method', need: 'Optional', khqr: true, about: '11: a reusable (static) code. 12: a code for one payment (dynamic).' },
  { tag: '02–03', name: 'Visa', about: 'Visa merchant account. Used where card networks issue QR codes, such as India’s Bharat QR.' },
  { tag: '04–05', name: 'Mastercard', about: 'Mastercard merchant account.' },
  { tag: '06–08', name: 'Reserved by EMVCo', about: 'Kept for future card networks.' },
  { tag: '09–10', name: 'Discover', about: 'Discover merchant account.' },
  { tag: '11–12', name: 'American Express', about: 'Amex merchant account.' },
  { tag: '13–14', name: 'JCB', about: 'JCB merchant account.' },
  { tag: '15–16', name: 'UnionPay', khqr: true, about: 'UnionPay merchant account. Some KHQR shop codes carry tag 15 so UnionPay apps can pay them too.' },
  { tag: '17–25', name: 'Reserved by EMVCo', about: 'Kept for future card networks.' },
  {
    tag: '26–51',
    name: 'Merchant account templates',
    khqr: true,
    about: 'Free for national schemes and banks: each one holds an account for one network. A code can hold several, so many apps can pay it.',
    seen: 'Cambodia KHQR 29 (person) and 30 (shop) · Thailand PromptPay 29 and 30 · Singapore PayNow 26 · Indonesia QRIS 26 onwards and 51 · Vietnam VietQR 38',
    subs: ACCOUNT_SUBS
  },
  { tag: '29', name: 'Bakong individual account (KHQR)', khqr: true, about: 'KHQR’s template for a person.', subs: [
    { tag: '00', name: 'Bakong account ID', khqr: true, about: 'Like name@bank: where the money goes.' },
    { tag: '01', name: 'Account information', khqr: true, about: 'The account number or other details at the bank.' },
    { tag: '02', name: 'Acquiring bank', khqr: true, about: 'The bank that holds the account.' }
  ] },
  { tag: '30', name: 'Bakong merchant account (KHQR)', khqr: true, about: 'KHQR’s template for a shop.', subs: [
    { tag: '00', name: 'Bakong account ID', khqr: true, about: 'Like shop@bank: where the money goes.' },
    { tag: '01', name: 'Merchant ID', khqr: true, about: 'The shop’s ID at its bank.' },
    { tag: '02', name: 'Acquiring bank', khqr: true, about: 'The bank that holds the account.' }
  ] },
  { tag: '52', name: 'Merchant category code', need: 'Required', khqr: true, about: 'Four digits for the kind of business (ISO 18245). See the MCC codes tab.' },
  { tag: '53', name: 'Transaction currency', need: 'Required', khqr: true, about: 'ISO 4217 number. KHQR allows 116 (riel) and 840 (US dollar).' },
  { tag: '54', name: 'Transaction amount', need: 'Conditional', khqr: true, about: 'The amount to pay. Missing: the payer types it.' },
  { tag: '55', name: 'Tip or convenience indicator', need: 'Optional', about: '01: the app asks for a tip. 02: a fixed fee in 56. 03: a percentage fee in 57.' },
  { tag: '56', name: 'Convenience fee, fixed', need: 'Conditional', about: 'The fee amount when 55 is 02.' },
  { tag: '57', name: 'Convenience fee, percentage', need: 'Conditional', about: 'The fee percentage when 55 is 03.' },
  { tag: '58', name: 'Country code', need: 'Required', khqr: true, about: 'Two letters (ISO 3166): KH for Cambodia.' },
  { tag: '59', name: 'Merchant name', need: 'Required', khqr: true, about: 'Who gets paid, as the payer sees it. Up to 25 characters.' },
  { tag: '60', name: 'Merchant city', need: 'Required', khqr: true, about: 'The merchant’s city. Up to 15 characters.' },
  { tag: '61', name: 'Postal code', need: 'Optional', about: 'The merchant’s postal code.' },
  {
    tag: '62',
    name: 'Additional data',
    need: 'Optional',
    khqr: true,
    about: 'Extra details about the payment, each in its own sub-tag.',
    subs: [
      { tag: '01', name: 'Bill number', khqr: true, about: 'Invoice or bill to match the payment to.' },
      { tag: '02', name: 'Mobile number', khqr: true, about: 'The merchant’s or customer’s phone number, as the scheme defines.' },
      { tag: '03', name: 'Store label', khqr: true, about: 'Which shop or branch.' },
      { tag: '04', name: 'Loyalty number', about: 'A loyalty card number.' },
      { tag: '05', name: 'Reference label', about: 'Reference for the merchant or customer.' },
      { tag: '06', name: 'Customer label', about: 'Who the customer is, such as an account at the shop.' },
      { tag: '07', name: 'Terminal label', khqr: true, about: 'Which till or device made the code.' },
      { tag: '08', name: 'Purpose of transaction', khqr: true, about: 'What the payment is for.' },
      { tag: '09', name: 'Additional consumer data request', about: 'Asks the payer’s app for details: A address, M mobile, E email.' },
      { tag: '10', name: 'Merchant tax ID', about: 'Added in EMV QR v1.1.' },
      { tag: '11', name: 'Merchant channel', about: 'Three characters for where and how the code is shown (added in v1.1).' },
      { tag: '12–49', name: 'Reserved by EMVCo' },
      { tag: '50–99', name: 'Payment system templates', about: 'Free for schemes to add their own data.' }
    ]
  },
  { tag: '63', name: 'CRC', need: 'Required', khqr: true, about: 'CRC-16/CCITT-FALSE checksum of everything before it. Always last.' },
  {
    tag: '64',
    name: 'Merchant information, other language',
    need: 'Optional',
    khqr: true,
    about: 'The name and city again in a second language, such as Khmer.',
    subs: [
      { tag: '00', name: 'Language preference', khqr: true, about: 'Two letters (ISO 639), like km.' },
      { tag: '01', name: 'Merchant name', khqr: true },
      { tag: '02', name: 'Merchant city', khqr: true },
      { tag: '03–99', name: 'Reserved by EMVCo' }
    ]
  },
  { tag: '65–79', name: 'Reserved by EMVCo', about: 'Kept for future versions of the standard.' },
  {
    tag: '80–99',
    name: 'Unreserved templates',
    about: 'Free for anyone, such as a scheme or bank adding its own data.',
    khqr: true,
    subs: ACCOUNT_SUBS
  },
  { tag: '99', name: 'Created and expiry time (KHQR)', khqr: true, about: 'KHQR uses this unreserved template for one-payment codes.', subs: [
    { tag: '00', name: 'Created', khqr: true, about: 'Milliseconds since 1 January 1970, UTC.' },
    { tag: '01', name: 'Expires', khqr: true, about: 'Bank apps refuse the code after this time.' }
  ] }
]

// Whether a tag (or a range like 26–51) covers a two-digit tag
export function tagCovers(range: string, tag: string) {
  const [from = '', to = from] = range.split('–')
  return tag >= from && tag <= to
}
