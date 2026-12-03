// The KHQR "sheet" download: one PNG with the QR, a summary, and every field with its value and what it means.
import { tagAbout, tagName, type TlvField } from './khqr'

export interface SheetInput {
  qr: { size: number, dots: { x: number, y: number }[] }
  title: string
  summary: [string, string][]
  fields: TlvField[]
  payload: string
  /** A readable form of a value, when the raw one needs it (840 → US dollars, a timestamp → a date) */
  readable: (f: TlvField, parent?: TlvField) => string | undefined
}

const W = 1080
const PAD = 64
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Khmer", sans-serif'
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "Noto Sans Khmer", monospace'
const INK = '#1b1f2a'
const INK2 = '#4a5263'
const INK3 = '#6b7385'
const LINE = '#e3e7ee'

type Op = { kind: 'text', x: number, y: number, text: string, font: string, color: string }
  | { kind: 'rect', x: number, y: number, w: number, h: number, color: string, r?: number }

// Breaks on spaces, and inside a word too long for the line (codes and IDs have no spaces)
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, anywhere = false) {
  const lines: string[] = []
  let line = ''
  for (const word of anywhere ? [text] : text.split(/(?<= )/)) {
    if (ctx.measureText(line + word).width <= max) { line += word; continue }
    if (line) lines.push(line.trimEnd())
    line = ''
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > max && line) { lines.push(line); line = '' }
      line += ch
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines.length ? lines : ['']
}

export async function khqrSheet(input: SheetInput): Promise<Blob> {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const ops: Op[] = []
  let y = PAD

  const text = (s: string, x: number, size: number, weight: number, color: string, max: number, font = SANS, lh = 1.45, anywhere = false) => {
    ctx.font = `${weight} ${size}px ${font}`
    for (const l of wrap(ctx, s, max, anywhere)) {
      ops.push({ kind: 'text', x, y: y + size, text: l, font: ctx.font, color })
      y += size * lh
    }
  }

  // Title, then the QR on the left and the summary beside it
  text(input.title, PAD, 40, 700, INK, W - PAD * 2)
  y += 16
  const top = y
  const qrPx = 360
  const cell = qrPx / (input.qr.size + 8)
  ops.push({ kind: 'rect', x: PAD, y: top, w: qrPx, h: qrPx, color: '#fff', r: 16 })
  for (const d of input.qr.dots) ops.push({ kind: 'rect', x: PAD + (d.x + 4) * cell, y: top + (d.y + 4) * cell, w: cell + 0.5, h: cell + 0.5, color: '#000' })
  const sx = PAD + qrPx + 40
  for (const [k, v] of input.summary) {
    text(k.toUpperCase(), sx, 16, 700, INK3, W - sx - PAD)
    text(v, sx, 24, 600, INK, W - sx - PAD)
    y += 8
  }
  y = Math.max(y, top + qrPx) + 40

  // Every field: tag, name, value, then what it means
  text('Every field', PAD, 30, 700, INK, W - PAD * 2)
  y += 8
  const field = (f: TlvField, parent: TlvField | undefined, x: number) => {
    ops.push({ kind: 'rect', x, y, w: W - PAD - x, h: 1, color: LINE })
    y += 18
    const start = y
    ops.push({ kind: 'rect', x, y, w: 56, h: 36, color: '#f3f5f8', r: 6 })
    ops.push({ kind: 'text', x: x + 10, y: y + 26, text: f.tag, font: `700 22px ${MONO}`, color: INK })
    const tx = x + 76
    const max = W - PAD - tx
    text(`${tagName(f.tag, parent?.tag)}  ·  ${f.value.length} character${f.value.length === 1 ? '' : 's'}`, tx, 22, 700, INK, max)
    if (f.children) text(`${f.children.length} fields inside`, tx, 20, 400, INK2, max)
    else text(f.value, tx, 22, 500, INK, max, MONO)
    const readable = input.readable(f, parent)
    if (readable) text(readable, tx, 20, 600, INK2, max)
    const about = tagAbout(f.tag, parent?.tag)
    if (about) text(about, tx, 19, 400, INK3, max)
    y = Math.max(y, start + 40) + 10
    for (const c of f.children ?? []) field(c, f, x + 40)
  }
  for (const f of input.fields) field(f, undefined, PAD)

  y += 24
  text('The code’s text', PAD, 24, 700, INK, W - PAD * 2)
  // Broken anywhere, like the code is read: a space at a line end would otherwise vanish
  text(input.payload, PAD, 18, 400, INK2, W - PAD * 2, MONO, 1.45, true)
  y += PAD - 18

  // Draw at 2× for sharp text
  const scale = 2
  canvas.width = W * scale
  canvas.height = Math.ceil(y) * scale
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, y)
  for (const op of ops) {
    if (op.kind === 'text') {
      ctx.font = op.font
      ctx.fillStyle = op.color
      ctx.fillText(op.text, op.x, op.y)
    } else {
      ctx.fillStyle = op.color
      ctx.beginPath()
      ctx.roundRect(op.x, op.y, op.w, op.h, op.r ?? 0)
      ctx.fill()
    }
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The browser couldn’t make the image.')
  return blob
}
