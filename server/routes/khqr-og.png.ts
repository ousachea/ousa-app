import { defineEventHandler, getQuery, redirect, setResponseHeader } from 'h3'
import { useStorage } from 'nitro/storage'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import QRCode from 'qrcode'
import { bankFor, khqrSummary, readTlv } from '../../app/utils/khqr'
import { formatMoney } from '../../app/utils/exchange'

// The share image for a KHQR link (/khqr?d=<code>): 1200×630 with the QR, who gets paid, how much and the bank.
// A link without a readable code gets the page's own card from public/og.
const INK = '#1b1f2a'
const INK3 = '#6b7385'
const RED = '#e1232e' // KHQR's red

let ready: Promise<Buffer[]> | undefined
function setup() {
  ready ??= (async () => {
    const assets = useStorage('assets:server')
    const [wasm, ...fonts] = await Promise.all([
      import('@resvg/resvg-wasm/index_bg.wasm?module' as string).then(m => m.default),
      assets.getItemRaw<Buffer>('og/bricolage-500.ttf'),
      assets.getItemRaw<Buffer>('og/bricolage-800.ttf')
    ])
    // A reloaded route (dev hot reload) finds the shared wasm already set up
    await initWasm(wasm).catch((e: Error) => { if (!/Already initialized/.test(e.message)) throw e })
    return fonts.map(f => Buffer.from(f!))
  })()
  return ready
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const TEXT_X = 626
const TEXT_W = 478 // to the card's right padding

type Measure = (text: string, size: number, weight: number) => number

// Real text widths, from resvg laying the text out on its own
function measurer(fonts: Buffer[]): Measure {
  return (text, size, weight) => {
    const r = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="300"><text x="0" y="200" font-family="Bricolage Grotesque" font-size="${size}" font-weight="${weight}">${esc(text)}</text></svg>`, { font: { fontBuffers: fonts, loadSystemFonts: false } })
    const width = r.getBBox()?.width ?? 0
    r.free()
    return width
  }
}

// The text as it is if it fits, otherwise cut short with an ellipsis
function clip(text: string, size: number, weight: number, measure: Measure) {
  if (measure(text, size, weight) <= TEXT_W) return text
  let t = text
  while (t.length > 1 && measure(`${t}…`, size, weight) > TEXT_W) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

// A name shrinks to fit one line, then wraps to two, then is cut short on the second
function fitName(name: string, measure: Measure) {
  for (const size of [68, 60, 52]) if (measure(name, size, 800) <= TEXT_W) return { size, lines: [name] }
  const size = 48
  const words = name.split(' ')
  let first = ''
  while (words.length && measure(`${first} ${words[0]}`.trim(), size, 800) <= TEXT_W) first = `${first} ${words.shift()}`.trim()
  // One word too long for a line (no spaces): it breaks wherever the line runs out
  if (!first) return { size, lines: [clip(name, size, 800, measure)] }
  return { size, lines: words.length ? [first, clip(words.join(' '), size, 800, measure)] : [first] }
}

export function khqrCardSvg(payload: string, measure: Measure) {
  const info = khqrSummary(readTlv(payload).fields)
  const { size, data } = QRCode.create(payload, { errorCorrectionLevel: 'M' }).modules
  const cell = 470 / (size + 4)
  let dots = ''
  for (let i = 0; i < size * size; i++) if (data[i]) dots += `M${i % size + 2} ${Math.floor(i / size) + 2}h1v1h-1z`

  const name = fitName(info.name?.trim() || 'Someone', measure)
  const n = Number(info.amount)
  const amountText = !info.amount
    ? 'Any amount'
    : info.currency && Number.isFinite(n) ? formatMoney(n, info.currency).replace(' ៛', ' riel') : info.amount
  const amountSize = [76, 64, 54].find(s => measure(amountText, s, 800) <= TEXT_W) ?? 54
  const amount = clip(amountText, amountSize, 800, measure)
  const bank = bankFor(info.bank, info.accountId)?.name ?? info.bank
  const meta = clip([bank, info.kind].filter(Boolean).join(' · '), 30, 500, measure)

  // Each line sits below the last, so a two-line name pushes the amount down
  let y = 170
  const line = (text: string, size: number, weight: number, fill: string, gap: number) =>
    `<text x="${TEXT_X}" y="${(y += gap)}" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(text)}</text>`
  const texts = [
    `<text x="${TEXT_X}" y="${y}" font-size="34" font-weight="500" fill="${INK3}">Pay</text>`,
    ...name.lines.map((t, i) => line(t, name.size, 800, INK, i ? name.size * 1.08 : name.size * 1.1 + 10)),
    line(amount, amountSize, 800, RED, amountSize * 1.15 + 8),
    line(meta, 30, 500, INK3, 50)
  ]

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#e8ebf0"/>
  <clipPath id="card"><rect x="48" y="48" width="1104" height="534" rx="32"/></clipPath>
  <g clip-path="url(#card)"><rect x="48" y="48" width="1104" height="534" fill="#fff"/><rect x="48" y="48" width="1104" height="12" fill="${RED}"/></g>
  <g transform="translate(96 86) scale(${cell})" shape-rendering="crispEdges"><path d="${dots}" fill="${INK}"/></g>
  <g font-family="Bricolage Grotesque">
    ${texts.join('\n    ')}
    <text x="${TEXT_X}" y="530" font-size="26" font-weight="500" fill="${INK3}">KHQR · Ousa’s Apps</text>
  </g>
</svg>`
}

export default defineEventHandler(async (event) => {
  const d = getQuery(event).d
  // KHQR codes are well under 512 characters; anything else isn't one
  if (typeof d !== 'string' || d.length > 512 || !/^000201/.test(d) || !readTlv(d).fields.length) return redirect('/og/khqr.png', 302)
  const fonts = await setup()
  // wasm objects aren't garbage collected, so each is freed once used
  const resvg = new Resvg(khqrCardSvg(d, measurer(fonts)), { font: { fontBuffers: fonts, defaultFontFamily: 'Bricolage Grotesque', loadSystemFonts: false } })
  const image = resvg.render()
  const png = image.asPng()
  image.free()
  resvg.free()
  setResponseHeader(event, 'content-type', 'image/png')
  // The image depends only on the code in the address, so it can be kept a long time
  setResponseHeader(event, 'cache-control', 'public, max-age=86400, s-maxage=31536000, immutable')
  return png
})
