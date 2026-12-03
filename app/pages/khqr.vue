<script setup lang="ts">
import { toast } from 'vue-sonner'
import QRCode from 'qrcode'
import type { MenuEntry } from '~/composables/useContextMenu'
import type { TlvField } from '~/utils/khqr'

// QR's Read KHQR tab: scan or paste a Cambodian payment QR, see what it holds, check and fix its CRC
const { play } = useSound()
const route = useRoute()
const router = useRouter()

// Example codes, each showing something different: reusable, one payment, and a broken checksum to fix
const SHOP = '00020101021130510016abaakhppxxx@abaa01151211209110909710208ABA Bank5204739253031165802KH5919Ousa Chea by O.CHEA6010PHNOM PENH624068360010PAYWAY@ABA01061894950208031956116304098B'
const SAMPLES = [
  { bank: 'aba', title: 'Shop, any amount', detail: 'Reusable · the payer types it', payload: SHOP },
  { bank: 'aba', title: 'Shop, $4.50', detail: 'One payment · dollars', payload: setAmount(setField(SHOP, '53', undefined, '840'), '4.50') },
  { bank: 'canadia', title: 'Person, $1.00', detail: 'Wrong checksum · try Fix', bad: true, payload: '00020101021229530016cadikhppxxx@cadi011300100053357230212Canadia Bank52040000530384054031.05802KH5911SAT SOVANDY6010Phnom Penh993400131765174265143011317652606651436304F3F6' }
]

const payload = ref(typeof route.query.d === 'string' ? route.query.d : '')
const clean = computed(() => payload.value.trim())
const read = computed(() => readTlv(clean.value))
const crc = computed(() => checkCrc(clean.value))
const info = computed(() => khqrSummary(read.value.fields))

// Keep the payload in the address so a code can be shared as a link (once, not per typed-in character)
watch(clean, d => typing.value || router.replace({ query: { ...route.query, d: d || undefined } }))

// A scanned or picked code types itself into the box, then what it holds animates in. `shown` keys the
// result, so it replays on each load but not while you type by hand.
const payloadEl = ref<HTMLTextAreaElement>()
// The box grows with its text, so a whole code shows without scrolling inside it (4 lines at least)
function fitPayload() {
  const el = payloadEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
}
watch(payload, () => nextTick(fitPayload))
// A narrower box wraps to more lines: refit when its width changes (rotating a phone, resizing)
let lastWidth = 0
const widthWatch = import.meta.client ? new ResizeObserver(([e]) => e && e.contentRect.width !== lastWidth && (lastWidth = e.contentRect.width, fitPayload())) : undefined
onMounted(() => payloadEl.value && widthWatch?.observe(payloadEl.value))
onBeforeUnmount(() => widthWatch?.disconnect())
const typing = ref(false)
const shown = ref(0)
let typeFrame = 0
const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches

function typeIn(text: string) {
  cancelAnimationFrame(typeFrame)
  if (reducedMotion()) {
    payload.value = text
    shown.value++
    return
  }
  typing.value = true
  // By the clock, not by frames: 250 ms whatever the length, even on a slow phone that drops frames
  const start = performance.now()
  let n = 0
  const tick = () => {
    n = Math.min(text.length, Math.ceil(text.length * (performance.now() - start) / 250) || 1)
    payload.value = text.slice(0, n)
    nextTick(() => payloadEl.value && (payloadEl.value.scrollTop = payloadEl.value.scrollHeight))
    if (n < text.length) {
      typeFrame = requestAnimationFrame(tick)
      return
    }
    typing.value = false
    shown.value++
  }
  tick()
}

// Typing over the animation takes the box back
function stopTyping() {
  if (!typing.value) return
  cancelAnimationFrame(typeFrame)
  typing.value = false
}

// Expiry counts down live
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => (clock = setInterval(() => (now.value = Date.now()), 1000)))

function ago(ms: number) {
  const s = Math.round(Math.abs(ms) / 1000)
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  const [n, unit] = s < 60 ? [s, 'second'] : s < 3600 ? [Math.round(s / 60), 'minute'] : s < 86400 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}
const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Phnom_Penh' })
const expiry = computed(() => {
  const at = info.value.expiresAt
  if (!at) return undefined
  const left = at - now.value
  return { expired: left <= 0, text: left > 0 ? `${ago(left)} left` : `Expired ${ago(left)} ago`, at: when(at) }
})

// An expired code renewed from now for as long as it lasted before (24 hours when that can't be read)
const lifetime = computed(() => {
  const { createdAt, expiresAt } = info.value
  return ago(createdAt && expiresAt && expiresAt > createdAt ? expiresAt - createdAt : 86_400_000).replace(/^0m /, '')
})
// Or for a set time from now, from the menu under the renew button
const RENEW_FOR = [
  { label: '1 week', until: (d: Date) => d.setDate(d.getDate() + 7) },
  { label: '1 month', until: (d: Date) => d.setMonth(d.getMonth() + 1) },
  { label: '1 year', until: (d: Date) => d.setFullYear(d.getFullYear() + 1) }
]
function renew(choice?: typeof RENEW_FOR[number]) {
  try {
    const now = Date.now()
    payload.value = renewTimes(clean.value, now, choice?.until(new Date(now)))
    play('success')
    toast.success(`Renewed: valid for ${choice?.label ?? lifetime.value} from now`, { description: 'Created and expiry times updated, with a new checksum.' })
    ;(document.activeElement as HTMLElement | null)?.blur() // closes the menu
  } catch (e) {
    toast.error('Couldn’t renew it', { description: e instanceof Error ? e.message : undefined })
    play('error')
  }
}

// ---------- Editing: name, amount and the two times. Each change rebuilds the code with a new checksum ----------
function applyEdit(tag: string, sub: string | undefined, value: string, done: string) {
  try {
    payload.value = setField(clean.value, tag, sub, value)
    play('success')
    toast.success(done, { description: 'Checksum updated, so bank apps still accept it.' })
    return true
  } catch (e) {
    toast.error('Couldn’t change that', { description: e instanceof Error ? e.message : undefined })
    play('error')
    return false
  }
}

const editing = ref<'59' | '54' | '53' | '52' | 'bank' | ''>('')
const draft = ref('')
// Picking a bank sets its Bakong ID and name together (tag 29 or 30, fields 00 and 02)
const BANK_OPTIONS = KH_BANKS.filter(b => b.bic).map(b => ({ value: b.id, label: `${b.name} · ${bakongId(b)}` }))
const hasAccount = computed(() => read.value.fields.some(f => f.tag === '29' || f.tag === '30'))
const draftBank = ref('')
// From the card, or from the Bank or Bakong ID row in Every field (editRow says which, to open under it)
const editRow = ref('')
function startBankEdit(row = '') {
  draftBank.value = bank.value?.id ?? ''
  editWhere.value = row ? 'field' : 'card'
  editRow.value = row
  editing.value = 'bank'
}
const isBankRow = (parent: string, tag: string) => (parent === '29' || parent === '30') && (tag === '00' || tag === '02')
function pickBank(id: string) {
  const b = KH_BANKS.find(x => x.id === id)
  if (!b || b.id === bank.value?.id) {
    editing.value = ''
    return
  }
  try {
    payload.value = setBank(clean.value, b)
    editing.value = ''
    play('success')
    toast.success(`Now paid through ${b.name}`, { description: `Bakong ID ${bakongId(b)}. Checksum updated.` })
  } catch (e) {
    toast.error('Couldn’t change the bank', { description: e instanceof Error ? e.message : undefined })
    play('error')
  }
}

// Tag 52, the kind of business, from a searchable list; a code not in the list keeps its own entry
const mccName = (code: string) => MCC_NAMES[code] ?? 'Not in the standard list'
const MCC_OPTIONS = computed(() => {
  const list = Object.entries(MCC_NAMES).map(([value, name]) => ({ value, label: `${value} · ${name}` }))
  const now = info.value.mcc
  return now && !MCC_NAMES[now] ? [{ value: now, label: `${now} · ${mccName(now)}` }, ...list] : list
})
function pickMcc(code: string) {
  editing.value = ''
  if (code === info.value.mcc) return
  applyEdit('52', undefined, code, `Category set to ${code}, ${mccName(code)}`)
}

// Tag 53 on its own, from its row in Every field. Riel has no cents, so a decimal amount is rounded with it.
function pickCurrency(code: '840' | '116') {
  editing.value = ''
  if (code === info.value.currencyCode) return
  try {
    let next = setField(clean.value, '53', undefined, code)
    const amount = info.value.amount
    if (code === '116' && amount?.includes('.')) next = setAmount(next, String(Math.round(Number(amount))))
    payload.value = next
    play('success')
    toast.success(`Currency changed to ${code === '116' ? 'riel (KHR)' : 'dollars (USD)'}`, { description: 'Checksum updated, so bank apps still accept it.' })
  } catch (e) {
    toast.error('Couldn’t change the currency', { description: e instanceof Error ? e.message : undefined })
    play('error')
  }
}

// The amount's currency (tag 53), picked beside it
const CURRENCIES = [{ value: '840', label: 'USD $' }, { value: '116', label: 'KHR ៛' }] as const
const draftCurrency = ref<'840' | '116'>('840')
// Riel has no cents: switching to KHR rounds the amount to a whole number
watch(draftCurrency, (c) => {
  const v = draft.value.trim()
  if (c === '116' && v.includes('.') && Number.isFinite(Number(v))) draft.value = String(Math.round(Number(v)))
})
const draftError = computed(() => {
  const v = draft.value.trim()
  if (editing.value === '59') return !v ? 'Enter a name.' : v.length > 25 ? 'At most 25 characters, so every bank app can show it.' : ''
  if (editing.value === '54') {
    if (!v) return ''
    if (!/^\d+(\.\d+)?$/.test(v) || Number(v) <= 0) return 'Enter an amount like 12.50, or leave it empty.'
    if (draftCurrency.value === '116' && v.includes('.')) return 'Riel amounts are whole numbers.'
    if ((v.split('.')[1]?.length ?? 0) > 2) return 'At most 2 decimal places.'
    if (v.length > 13) return 'At most 13 characters.'
  }
  return ''
})

// Where the editor opened: on the card, or in the field's row in Every field
const editWhere = ref<'card' | 'field'>('card')
function startEdit(tag: '59' | '54', where: 'card' | 'field' = 'card') {
  editWhere.value = where
  editing.value = tag
  draft.value = (tag === '59' ? info.value.name : info.value.amount) ?? ''
  draftCurrency.value = info.value.currencyCode === '116' ? '116' : '840'
  nextTick(() => document.getElementById('khqr-edit')?.focus())
}

function saveEdit() {
  if (draftError.value) return
  const v = draft.value.trim()
  if (editing.value === '59') {
    if (applyEdit('59', undefined, v, 'Name changed')) editing.value = ''
    return
  }
  // Amount and currency together, applied in one go so a failure leaves the code as it was
  const currencyChanged = draftCurrency.value !== info.value.currencyCode
  const done = !v
    ? 'Amount removed: now reusable, the payer types it'
    : !info.value.dynamic ? 'Amount added: now a one-payment code' : currencyChanged ? 'Amount and currency changed' : 'Amount changed'
  try {
    const withCurrency = currencyChanged ? setField(clean.value, '53', undefined, draftCurrency.value) : clean.value
    payload.value = setAmount(withCurrency, v)
    editing.value = ''
    play('success')
    toast.success(done, { description: 'Checksum updated, so bank apps still accept it.' })
  } catch (e) {
    toast.error('Couldn’t change that', { description: e instanceof Error ? e.message : undefined })
    play('error')
  }
}

// Times are shown and picked in Phnom Penh time (UTC+7, no daylight saving)
const PP = 7 * 3600_000
const ppDate = (ms: string) => new Date(Number(ms) + PP).toISOString().slice(0, 10)
const ppTime = (ms: string) => new Date(Number(ms) + PP).toISOString().slice(11, 16)
function setTime(sub: string, current: string, date: string, time: string) {
  const ms = Date.parse(`${date}T${time}:00Z`) - PP
  if (Number.isNaN(ms) || String(ms) === current) return
  applyEdit('99', sub, String(ms), sub === '01' ? 'Expiry time changed' : 'Created time changed')
}

const amountText = computed(() => {
  const { amount, currency, currencyCode } = info.value
  if (!amount) return 'Any amount'
  const n = Number(amount)
  return currency && Number.isFinite(n) ? formatMoney(n, currency) : `${amount} (currency ${currencyCode ?? '?'})`
})

// ---------- Reading a QR image: a file, a drop, a pasted screenshot, or the camera ----------
const busy = ref(false)
const dragging = ref(false)

async function decodeCanvas(source: CanvasImageSource, w: number, h: number) {
  const canvas = document.createElement('canvas')
  // Big photos are scaled down; jsQR is slow on 12-megapixel frames and doesn't need them
  const scale = Math.min(1, 1200 / Math.max(w, h))
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { default: jsQR } = await import('jsqr')
  return jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data
}

function useScanned(text: string) {
  typeIn(text)
  play('success')
  toast.success('QR code read')
}

async function readImage(file?: File | null) {
  if (!file) return
  if (!file.type.startsWith('image/')) {
    toast.error('That file isn’t an image')
    play('error')
    return
  }
  busy.value = true
  try {
    const bitmap = await createImageBitmap(file)
    const text = await decodeCanvas(bitmap, bitmap.width, bitmap.height)
    bitmap.close()
    if (!text) throw new Error('none')
    useScanned(text)
  } catch {
    toast.error('No QR code found in that image', { description: 'Try a sharper or closer crop of the code.' })
    play('error')
  } finally {
    busy.value = false
  }
}

function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  readImage(input.files?.[0])
  input.value = ''
}

function onDrop(e: DragEvent) {
  dragging.value = false
  readImage(e.dataTransfer?.files[0])
}

// A screenshot pasted anywhere on the page is read; pasted text goes where it's typed as usual
function onPaste(e: ClipboardEvent) {
  const file = [...(e.clipboardData?.items ?? [])].find(i => i.type.startsWith('image/'))?.getAsFile()
  if (!file) return
  e.preventDefault()
  readImage(file)
}
onMounted(() => document.addEventListener('paste', onPaste))

const video = ref<HTMLVideoElement>()
const cameraOn = ref(false)
let stream: MediaStream | undefined
let frame = 0

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
  } catch {
    toast.error('Couldn’t open the camera', { description: 'Allow camera access, or choose a photo of the code instead.' })
    play('error')
    return
  }
  cameraOn.value = true
  await nextTick()
  video.value!.srcObject = stream
  await video.value!.play()
  const tick = async () => {
    const v = video.value
    if (!cameraOn.value || !v) return
    const text = v.videoWidth ? await decodeCanvas(v, v.videoWidth, v.videoHeight) : undefined
    if (text) {
      stopCamera()
      useScanned(text)
      return
    }
    frame = requestAnimationFrame(tick)
  }
  tick()
}

function stopCamera() {
  cameraOn.value = false
  cancelAnimationFrame(frame)
  stream?.getTracks().forEach(t => t.stop())
  stream = undefined
}

onBeforeUnmount(() => {
  stopCamera()
  cancelAnimationFrame(typeFrame)
  clearTimeout(copiedTimer)
  clearInterval(clock)
  document.removeEventListener('paste', onPaste)
})

// ---------- Actions ----------
function fixCrc() {
  payload.value = withCrc(clean.value)
  play('success')
  toast.success('Checksum fixed', { description: 'A bank app will now accept this code.' })
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    play('copy')
    toast.success(`${what} copied`)
    return true
  } catch {
    toast.error('Could not copy', { description: 'Your browser blocked clipboard access.' })
    play('error')
    return false
  }
}


// Each field's place in the whole list, for the staggered entrance
const order = computed(() => {
  const map = new Map<TlvField, number>()
  let i = 0
  for (const f of read.value.fields) {
    map.set(f, i++)
    for (const c of f.children ?? []) map.set(c, i++)
  }
  return map
})
// Hovering a field in Every field highlights it in the box: its tag and length darker, its value lighter.
// Offsets are in the trimmed text, so they shift by any spaces the box starts with.
const hovered = ref<TlvField>()
const mirrorEl = ref<HTMLElement>()
const marked = computed(() => {
  const text = payload.value
  const f = hovered.value
  if (!f) return { before: text, head: '', body: '', after: '' }
  const at = f.start + text.length - text.trimStart().length
  const end = at + 4 + f.value.length
  return { before: text.slice(0, at), head: text.slice(at, at + 4), body: text.slice(at + 4, end), after: text.slice(end) }
})

function syncMirror() {
  if (mirrorEl.value && payloadEl.value) mirrorEl.value.scrollTop = payloadEl.value.scrollTop
}

// The box scrolls to bring a hovered field into view when it's out of sight
async function hoverField(f?: TlvField) {
  hovered.value = f
  if (!f) return
  await nextTick()
  const mark = mirrorEl.value?.querySelector('mark')
  const box = payloadEl.value
  if (!mark || !box) return
  const top = mark.offsetTop - box.clientTop
  if (top < box.scrollTop || top + mark.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTop = top - box.clientHeight / 3
    syncMirror()
  }
}

// Field explanations opened by tapping a name (hover shows the same text as a tooltip)
const opened = ref(new Set<string>())
function toggleAbout(key: string) {
  const next = new Set(opened.value)
  if (!next.delete(key)) next.add(key)
  opened.value = next
}

// The copy button's tooltip shows what it will copy, long values cut short in the middle
// Copy offers the value alone, the field with its tag and length, or (for a sub-tag) its whole parent field.
// Each option shows the start and end of what it copies.
const { openMenu } = useContextMenu()
const tlv = (f: TlvField) => f.tag + String(f.value.length).padStart(2, '0') + f.value
const short = (v: string) => (v.length > 22 ? `${v.slice(0, 12)}…${v.slice(-6)}` : v)
function copyMenu(e: MouseEvent, f: TlvField, parent?: TlvField) {
  const key = parent ? `${parent.tag}.${f.tag}` : f.tag
  const name = tagName(f.tag, parent?.tag)
  const items: MenuEntry[] = [
    { label: 'Value only', icon: 'copy', hint: short(f.value), run: () => copyField(key, f.value, name) },
    { label: parent ? `Sub-tag ${key}` : `Whole tag ${f.tag}`, icon: 'copy', hint: short(tlv(f)), run: () => copyField(key, tlv(f), `Tag ${key}`) }
  ]
  if (parent) items.push({ label: `Whole tag ${parent.tag}`, icon: 'copy', hint: short(tlv(parent)), run: () => copyField(key, tlv(parent), `Tag ${parent.tag}`) })
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  openMenu(matchMedia('(pointer: coarse)').matches ? null : { clientX: Math.max(8, r.right - 260), clientY: r.bottom + 4 }, items, `Copy ${name}`)
}

// The copy button turns into a tick for a moment
const copied = ref('')
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copyField(key: string, value: string, name: string) {
  if (!(await copy(value, name))) return
  copied.value = key
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = ''), 1500)
}

// The bank, with its logo; a code without a bank name is still known by its Bakong ID
const bank = computed(() => bankFor(info.value.bank, info.value.accountId))
const bankName = computed(() => info.value.bank || bank.value?.name)
// Logos saved in public/banks (scripts/bank-logos.mjs); a bank without one shows a bank icon
const failedLogos = ref(new Set<string>())
const logoFailed = (id: string) => (failedLogos.value = new Set(failedLogos.value).add(id))
// A logo that failed before the page came alive missed its error event; catch those once mounted
onMounted(() => document.querySelectorAll<HTMLImageElement>('img[data-bank]').forEach(img => img.complete && !img.naturalWidth && logoFailed(img.dataset.bank!)))

// The code drawn as a QR under step 1, once there's text and it isn't typing itself in. Each dark square
// is its own element keyed by where it sits, so when the text changes only the squares that changed
// pop in, rippling out from the top-left corner; a change of size redraws the whole code the same way.
const qr = computed(() => {
  if (!clean.value || typing.value) return undefined
  try {
    const { size, data } = QRCode.create(clean.value, { errorCorrectionLevel: 'M' }).modules
    const dots: { key: number, x: number, y: number }[] = []
    for (let i = 0; i < size * size; i++) if (data[i]) dots.push({ key: i, x: i % size, y: Math.floor(i / size) })
    return { size, dots }
  } catch {
    return undefined
  }
})

// One PNG to keep or send: the QR, who and how much, and every field with its value and meaning
const saving = ref(false)
function readable(f: TlvField, parent?: TlvField) {
  if (parent?.tag === '99' && /^\d{10,13}$/.test(f.value)) return `${when(Number(f.value.padEnd(13, '0')))}, Phnom Penh time`
  if (parent) return undefined
  if (f.tag === '01') return f.value === '12' ? 'One payment (dynamic)' : f.value === '11' ? 'Reusable (static)' : undefined
  if (f.tag === '52') return mccName(f.value)
  if (f.tag === '53') return f.value === '840' ? 'US dollars (USD)' : f.value === '116' ? 'Cambodian riel (KHR)' : undefined
  if (f.tag === '63') return crc.value.state === 'valid' ? 'Checksum matches' : crc.value.state === 'invalid' ? `Wrong: the contents work out to ${crc.value.expected}` : undefined
}
async function downloadSheet() {
  if (!qr.value) return
  saving.value = true
  try {
    const blob = await khqrSheet({
      qr: qr.value,
      title: `KHQR: ${info.value.name ?? 'payment code'}`,
      summary: ([
        ['Pays', [info.value.name, info.value.city].filter(Boolean).join(', ')],
        ['Bank', bankName.value ?? ''],
        ['Amount', amountText.value],
        ['Account', info.value.accountId ?? ''],
        ['Expires', expiry.value ? `${expiry.value.at} (${expiry.value.text})` : ''],
        ['Checksum', crc.value.state === 'valid' ? 'OK' : crc.value.state === 'invalid' ? 'Wrong, bank apps will refuse it' : 'Missing']
      ] as [string, string][]).filter(([, v]) => v),
      fields: read.value.fields,
      payload: clean.value,
      readable
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = dated(`khqr-${(info.value.name ?? 'code').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'code'}`, 'png')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    play('success')
    toast.success('Downloaded', { description: 'The QR with every field and what it means, as one image.' })
  } catch (e) {
    toast.error('Couldn’t make the image', { description: e instanceof Error ? e.message : undefined })
    play('error')
  } finally {
    saving.value = false
  }
}

// Every bank and wallet the page knows, to browse
const bankQuery = ref('')
const openBank = ref('')
const KINDS = { Bank: 'Bank', Microfinance: 'Microfinance', Payments: 'Wallet or payments' }
const shownBanks = computed(() => {
  const q = bankQuery.value.trim().toLowerCase()
  return q ? KH_BANKS.filter(b => `${b.name} ${b.kind} ${b.domain ?? ''} ${bakongId(b) ?? ''}`.toLowerCase().includes(q)) : KH_BANKS
})

// The reading guide under the QR, shown with a real field from this code. It starts closed and
// stays the way you leave it.
const guideOpen = useRemembered('khqr-guide-open', false, v => typeof v === 'boolean')
const guideField = computed(() => {
  const fs = read.value.fields
  return fs.find(f => f.tag === '59') ?? fs.find(f => f.tag === '53') ?? fs.find(f => !f.children)
})

const initial = computed(() => (info.value.name ?? '?').trim().charAt(0).toUpperCase() || '?')
</script>

<template>
  <ToolPage header="bar">
    <div class="workspace">
      <Step v-sticky-fit :n="1" title="Scan or paste a KHQR code" class="input-step">
        <div class="panel group">
          <div
            class="drop"
            :class="{ dragging, busy }"
            @dragover.prevent="dragging = true"
            @dragleave.prevent="dragging = false"
            @drop.prevent="onDrop"
          >
            <AppIcon name="scan-line" :size="22" />
            <p>Drop a photo or screenshot of the code here, or paste one.</p>
            <div class="drop-actions">
              <label class="btn btn-quiet btn-sm">
                <AppIcon name="image" />
                Choose image
                <input type="file" accept="image/*" class="visually-hidden" @change="onPick">
              </label>
              <button type="button" class="btn btn-quiet btn-sm" @click="cameraOn ? stopCamera() : startCamera()">
                <AppIcon :name="cameraOn ? 'camera-off' : 'camera'" />
                {{ cameraOn ? 'Stop camera' : 'Use camera' }}
              </button>
            </div>
            <p v-if="busy" class="hint" role="status">Reading the image…</p>
          </div>

          <video v-show="cameraOn" ref="video" class="camera" muted playsinline aria-label="Camera view" />

          <div class="field">
            <!-- Copy sits by the text it copies -->
            <div class="paste-head">
              <label for="khqr-text" class="field-head">Or paste the code’s text</label>
              <span v-if="clean" class="paste-actions">
                <button type="button" class="btn btn-quiet btn-sm" @click="copy(clean, 'Code text')">
                  <AppIcon name="copy" />
                  Copy text
                </button>
                <button type="button" class="btn btn-quiet btn-sm" @click="stopTyping(); payload = ''">
                  <AppIcon name="x" />
                  Clear
                </button>
              </span>
            </div>
            <!-- The mirror behind the box draws the highlight for the field hovered in Every field -->
            <span class="payload-wrap" :class="{ hovering: hovered }">
              <span ref="mirrorEl" class="input payload mirror" aria-hidden="true">{{ marked.before }}<mark v-if="marked.head" class="mark-head">{{ marked.head }}</mark><mark v-if="marked.body" class="mark-body">{{ marked.body }}</mark>{{ marked.after }}</span>
              <textarea id="khqr-text" ref="payloadEl" v-model="payload" class="input payload" rows="4" spellcheck="false" placeholder="000201010211…" @input="stopTyping" @scroll="syncMirror" />
            </span>
          </div>

          <div class="samples" role="group" aria-labelledby="samples-title">
            <span id="samples-title" class="field-head">No code handy? Try one</span>
            <div class="sample-grid">
              <button v-for="x in SAMPLES" :key="x.title" type="button" class="sample" :aria-pressed="clean === x.payload" @click="typeIn(x.payload)">
                <img :src="`/banks/${x.bank}.png`" alt="" width="28" height="28">
                <span class="sample-text">
                  <strong>{{ x.title }}</strong>
                  <small :class="{ bad: x.bad }">{{ x.detail }}</small>
                </span>
              </button>
            </div>
          </div>

          <figure v-if="qr" class="qr-preview">
            <svg :viewBox="`-2 -2 ${qr.size + 4} ${qr.size + 4}`" role="img" aria-label="The code as a QR image" shape-rendering="crispEdges">
              <rect x="-2" y="-2" :width="qr.size + 4" :height="qr.size + 4" fill="#fff" />
              <!-- Keyed by the size too, so a code that grows redraws rather than shuffling squares -->
              <rect v-for="d in qr.dots" :key="`${qr.size}-${d.key}`" :x="d.x" :y="d.y" width="1" height="1" class="dot" :style="{ '--d': d.x + d.y }" />
            </svg>
            <figcaption class="qr-caption">
              <span class="hint">This text as a QR code</span>
              <button type="button" class="btn btn-sm" :disabled="saving" @click="downloadSheet">
                <AppIcon name="download" />
                Download with details
              </button>
            </figcaption>
          </figure>
        </div>

          <details v-if="clean && guideField" class="panel guide" :open="guideOpen" @toggle="guideOpen = ($event.target as HTMLDetailsElement).open">
            <summary><AppIcon name="book-open" />How to read it</summary>
            <div class="guide-body">
              <p>A KHQR code is one long line of text made of fields, one after another. Each field has three parts:</p>
              <div v-if="guideField" class="anatomy" aria-hidden="true">
                <span class="part part-tag"><b>{{ guideField.tag }}</b><small>Tag<br>which field</small></span>
                <span class="part part-len"><b>{{ String(guideField.value.length).padStart(2, '0') }}</b><small>Length<br>characters that follow</small></span>
                <span class="part part-val"><b>{{ guideField.value }}</b><small>Value<br>{{ tagName(guideField.tag) }}</small></span>
              </div>
              <p v-if="guideField" class="hint">
                So <code>{{ tlv(guideField) }}</code> reads as tag {{ guideField.tag }}, {{ guideField.value.length }} characters long, holding “{{ guideField.value }}”. The next field starts right after it.
              </p>
              <ul class="guide-list">
                <li><b>Indented fields</b> sit inside another field (29, 30, 62, 99) and are read the same way.</li>
                <li><b>Tag 63</b> always comes last: a checksum of everything before it. Change anything and it has to be worked out again; editing here does that for you.</li>
                <li><b>Point at a row</b> in Every field to see it in the text box above: <mark class="mark-head">tag and length</mark> darker, <mark class="mark-body">value</mark> lighter.</li>
                <li><b>Tap a field’s name</b> to learn what it’s for, <AppIcon name="pencil" /> to change it, <AppIcon name="copy" /> to copy it.</li>
              </ul>
            </div>
          </details>
      </Step>

      <Step title="What it holds" class="result-step">
        <div v-if="!clean" class="panel empty">
          <AppIcon name="qr-code" :size="28" />
          <p>Scan a KHQR code or paste its text to see who it pays, how much, and whether a bank app will accept it.</p>
        </div>

        <div v-else-if="typing" class="panel empty reading" role="status">
          <span class="pulse" aria-hidden="true"><AppIcon name="scan-line" :size="28" /></span>
          <p>Reading the code…</p>
        </div>

        <div v-else :key="shown" class="result">
          <!-- The payment, the way the payer's bank app would show it -->
          <article class="card" :data-state="crc.state">
            <header class="card-head">
              <span class="avatar" aria-hidden="true">{{ initial }}</span>
              <div class="who">
                <span class="eyebrow">Pays</span>
                <form v-if="editing === '59' && editWhere === 'card'" class="inline-edit" @submit.prevent="saveEdit" @keydown.esc="editing = ''">
                  <input id="khqr-edit" v-model="draft" class="input" maxlength="25" aria-label="Name" :aria-invalid="!!draftError">
                  <button type="submit" class="btn btn-sm" :disabled="!!draftError">Save</button>
                  <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                  <small v-if="draftError" class="edit-error">{{ draftError }}</small>
                </form>
                <h3 v-else class="editable">
                  {{ info.name || 'No name' }}
                  <button v-if="!read.error" type="button" class="edit-btn" aria-label="Edit name" title="Edit name" @click="startEdit('59')"><AppIcon name="pencil" /></button>
                </h3>
                <span v-if="editing === 'bank' && editWhere === 'card'" class="inline-edit bank-edit" @keydown.esc="editing = ''">
                  <AppSelect :model-value="draftBank" :options="BANK_OPTIONS" searchable placeholder="Pick a bank" aria-label="Bank" @update:model-value="pickBank" />
                  <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                </span>
                <span v-else class="sub">
                  <span v-if="bankName" class="bank">
                    <img v-if="bank && !failedLogos.has(bank.id)" :src="`/banks/${bank.id}.png`" :data-bank="bank.id" alt="" width="20" height="20" @error="logoFailed(bank.id)">
                    <AppIcon v-else name="landmark" />
                    {{ bankName }}
                  </span>
                  <button v-if="hasAccount && !read.error" type="button" class="edit-btn" aria-label="Change bank" title="Change bank" @click="startBankEdit()"><AppIcon name="pencil" /></button>
                  <span v-if="bankName && info.city" aria-hidden="true">·</span>
                  <span v-if="info.city">{{ info.city }}</span>
                  <span v-if="!bankName && !info.city">No bank or city</span>
                </span>
              </div>
              <span class="crc-badge" :data-state="crc.state">
                <AppIcon :name="crc.state === 'valid' ? 'shield-check' : crc.state === 'invalid' ? 'shield-alert' : 'shield-question'" />
                {{ crc.state === 'valid' ? 'Checksum OK' : crc.state === 'invalid' ? 'Bad checksum' : 'No checksum' }}
              </span>
            </header>

            <form v-if="editing === '54' && editWhere === 'card'" class="inline-edit amount-edit" @submit.prevent="saveEdit" @keydown.esc="editing = ''">
              <AppSelect v-model="draftCurrency" class="currency" aria-label="Currency" :options="CURRENCIES" />
              <span class="money input">
                <span class="unit" aria-hidden="true">{{ draftCurrency === '116' ? '៛' : '$' }}</span>
                <input id="khqr-edit" v-model="draft" inputmode="decimal" placeholder="Any amount" aria-label="Amount" :aria-invalid="!!draftError">
              </span>
              <button type="submit" class="btn btn-sm" :disabled="!!draftError">Save</button>
              <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
              <small v-if="draftError" class="edit-error">{{ draftError }}</small>
              <small v-else class="hint">With an amount it’s a one-payment (dynamic) code; empty, a reusable one where the payer types it.</small>
            </form>
            <p v-else class="amount num editable" :class="{ open: !info.amount }">
              {{ amountText }}
              <button v-if="!read.error" type="button" class="edit-btn" aria-label="Edit amount" title="Edit amount" @click="startEdit('54')"><AppIcon name="pencil" /></button>
            </p>

            <ul class="chips">
              <li v-if="info.kind"><AppIcon :name="info.kind === 'Merchant' ? 'store' : 'user'" />{{ info.kind }}</li>
              <li><AppIcon :name="info.dynamic ? 'zap' : 'repeat'" />{{ info.dynamic ? 'One payment' : 'Reusable' }}</li>
              <li v-if="info.mcc && info.mcc !== '0000'" :title="`MCC ${info.mcc}`"><AppIcon name="tag" />{{ mccName(info.mcc) }}</li>
              <li v-if="expiry" :class="expiry.expired ? 'bad' : 'good'" :title="expiry.at">
                <AppIcon :name="expiry.expired ? 'clock-alert' : 'clock'" />
                <RollingNumber :value="expiry.text" />
              </li>
              <li v-if="expiry?.expired && !read.error" class="renew-chip renew">
                <button type="button" @click="renew()"><AppIcon name="refresh-cw" />Renew for {{ lifetime }} from now</button>
                <button type="button" class="renew-more" aria-label="Renew for longer" title="Renew for longer"><AppIcon name="chevron-down" /></button>
                <span class="renew-menu" role="group" aria-label="Renew for longer">
                  <button v-for="o in RENEW_FOR" :key="o.label" type="button" @click="renew(o)">{{ o.label }} from now</button>
                </span>
              </li>
            </ul>

            <button v-if="info.accountId" type="button" class="account" title="Copy account ID" @click="copy(info.accountId, 'Account ID')">
              <span class="eyebrow">Account</span>
              <span class="mono">{{ info.accountId }}</span>
              <AppIcon name="copy" class="account-copy" />
            </button>
          </article>

          <div v-if="crc.state !== 'valid'" class="verdict" :data-state="crc.state" role="status">
            <AppIcon :name="crc.state === 'invalid' ? 'shield-alert' : 'shield-question'" :size="20" />
            <p class="verdict-text">
              <template v-if="crc.state === 'invalid'">The code says <code>{{ crc.found }}</code>, its contents work out to <code>{{ crc.expected }}</code>. Bank apps will refuse it.</template>
              <template v-else>Tag 63 is missing, so bank apps can’t check the code.</template>
            </p>
            <button type="button" class="btn btn-sm" @click="fixCrc">Fix checksum</button>
          </div>

          <p v-if="read.error" class="warning" role="alert">{{ read.error }} The fields before it are shown below.</p>

          <section class="panel fields" aria-labelledby="fields-title">
            <h3 id="fields-title" class="fields-title">Every field <span class="hint">{{ order.size }} fields</span></h3>

            <ol class="tree">
              <li v-for="f in read.fields" :key="f.tag" class="node" :style="{ '--i': order.get(f) }">
                <div class="line" @mouseenter="hoverField(f)" @mouseleave="hoverField()" @focusin="hoverField(f)" @focusout="hoverField()">
                  <span class="tag">{{ f.tag }}</span>
                  <button type="button" class="name" :title="tagAbout(f.tag)" :aria-expanded="opened.has(f.tag)" @click="toggleAbout(f.tag)">{{ tagName(f.tag) }}<AppIcon name="info" class="info" /></button>
                  <span v-if="f.children" class="hint">{{ f.children.length }} inside</span>
                  <span v-else class="value">{{ f.value }}<small v-if="f.tag === '52'" class="mcc-name">{{ mccName(f.value) }}</small></span>
                  <span class="row-actions">
                    <button v-if="f.tag === '52' && !read.error" type="button" class="copy" aria-label="Change category" title="Change category" @click="editWhere = 'field'; editing = '52'">
                      <AppIcon name="pencil" />
                    </button>
                    <button v-if="f.tag === '53' && !read.error" type="button" class="copy" aria-label="Change currency" title="Change currency" @click="editWhere = 'field'; editing = '53'">
                      <AppIcon name="pencil" />
                    </button>
                    <button v-if="(f.tag === '54' || f.tag === '59') && !read.error" type="button" class="copy" :aria-label="`Edit ${tagName(f.tag)}`" title="Edit" @click="startEdit(f.tag, 'field')">
                      <AppIcon name="pencil" />
                    </button>
                    <button type="button" class="copy" :class="{ done: copied === f.tag }" :aria-label="`Copy ${tagName(f.tag)}`" aria-haspopup="menu" title="Copy…" @click="copyMenu($event, f)">
                      <AppIcon :name="copied === f.tag ? 'check' : 'copy'" />
                    </button>
                  </span>
                </div>
                <p v-if="opened.has(f.tag)" class="about">{{ tagAbout(f.tag) }}</p>
                <span v-if="f.tag === '52' && editing === '52'" class="inline-edit row-edit bank-edit" @keydown.esc="editing = ''">
                  <AppSelect :model-value="f.value" :options="MCC_OPTIONS" searchable placeholder="Search by number or business" aria-label="Merchant category" @update:model-value="pickMcc" />
                  <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                </span>
                <span v-if="f.tag === '53' && editing === '53'" class="inline-edit row-edit currency-edit" @keydown.esc="editing = ''">
                  <AppSelect :model-value="f.value === '116' ? '116' : '840'" :options="CURRENCIES" aria-label="Currency" @update:model-value="pickCurrency" />
                  <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                  <small v-if="info.amount?.includes('.')" class="hint">Riel has no cents: switching to KHR rounds the amount to a whole number.</small>
                </span>
                <form v-if="f.tag === '54' && editing === '54' && editWhere === 'field'" class="inline-edit amount-edit row-edit" @submit.prevent="saveEdit" @keydown.esc="editing = ''">
                  <AppSelect v-model="draftCurrency" class="currency" aria-label="Currency" :options="CURRENCIES" />
                  <span class="money input">
                    <span class="unit" aria-hidden="true">{{ draftCurrency === '116' ? '៛' : '$' }}</span>
                    <input id="khqr-edit" v-model="draft" inputmode="decimal" placeholder="Any amount" aria-label="Amount" :aria-invalid="!!draftError">
                  </span>
                  <button type="submit" class="btn btn-sm" :disabled="!!draftError">Save</button>
                  <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                  <small v-if="draftError" class="edit-error">{{ draftError }}</small>
                  <small v-else class="hint">With an amount it’s a one-payment (dynamic) code; empty, a reusable one where the payer types it.</small>
                </form>
    <form v-if="f.tag === '59' && editing === '59' && editWhere === 'field'" class="inline-edit row-edit" @submit.prevent="saveEdit" @keydown.esc="editing = ''">
                      <input id="khqr-edit" v-model="draft" class="input" maxlength="25" aria-label="Name" :aria-invalid="!!draftError">
                      <button type="submit" class="btn btn-sm" :disabled="!!draftError">Save</button>
                      <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                      <small v-if="draftError" class="edit-error">{{ draftError }}</small>
                    </form>
                <ol v-if="f.children" class="tree inner">
                  <li v-for="c in f.children" :key="c.tag" class="node" :style="{ '--i': order.get(c) }">
                    <div class="line" @mouseenter="hoverField(c)" @mouseleave="hoverField()" @focusin="hoverField(c)" @focusout="hoverField()">
                      <span class="tag">{{ c.tag }}</span>
                      <button type="button" class="name" :title="tagAbout(c.tag, f.tag)" :aria-expanded="opened.has(`${f.tag}.${c.tag}`)" @click="toggleAbout(`${f.tag}.${c.tag}`)">{{ tagName(c.tag, f.tag) }}<AppIcon name="info" class="info" /></button>
                      <span class="value">{{ c.value }}</span>
                      <span class="row-actions">
                        <button v-if="isBankRow(f.tag, c.tag) && !read.error" type="button" class="copy" aria-label="Change bank" title="Change bank" @click="startBankEdit(`${f.tag}.${c.tag}`)">
                          <AppIcon name="pencil" />
                        </button>
                        <button type="button" class="copy" :class="{ done: copied === `${f.tag}.${c.tag}` }" :aria-label="`Copy ${tagName(c.tag, f.tag)}`" aria-haspopup="menu" title="Copy…" @click="copyMenu($event, c, f)">
                          <AppIcon :name="copied === `${f.tag}.${c.tag}` ? 'check' : 'copy'" />
                        </button>
                      </span>
                    </div>
                    <p v-if="opened.has(`${f.tag}.${c.tag}`)" class="about">{{ tagAbout(c.tag, f.tag) }}</p>
                    <span v-if="editing === 'bank' && editWhere === 'field' && editRow === `${f.tag}.${c.tag}`" class="inline-edit bank-edit row-edit" @keydown.esc="editing = ''">
                      <AppSelect :model-value="draftBank" :options="BANK_OPTIONS" searchable placeholder="Pick a bank" aria-label="Bank" @update:model-value="pickBank" />
                      <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
                    </span>
                    <div v-if="f.tag === '99' && /^\d{10,13}$/.test(c.value) && !read.error" class="when">
                      <span class="hint">Phnom Penh time</span>
                      <DatePicker :model-value="ppDate(c.value)" :aria-label="`${tagName(c.tag, f.tag)} date`" @update:model-value="setTime(c.tag, c.value, $event, ppTime(c.value))" />
                      <TimePicker :model-value="ppTime(c.value)" :step="1" :aria-label="`${tagName(c.tag, f.tag)} time`" @update:model-value="setTime(c.tag, c.value, ppDate(c.value), $event)" />
                      <span v-if="c.tag === '01' && expiry?.expired" class="renew renew-row">
                        <button type="button" class="btn btn-sm" @click="renew()">
                          <AppIcon name="refresh-cw" />
                          Renew for {{ lifetime }} from now
                        </button>
                        <button type="button" class="btn btn-sm renew-more" aria-label="Renew for longer" title="Renew for longer"><AppIcon name="chevron-down" /></button>
                        <span class="renew-menu" role="group" aria-label="Renew for longer">
                          <button v-for="o in RENEW_FOR" :key="o.label" type="button" @click="renew(o)">{{ o.label }} from now</button>
                        </span>
                      </span>
                    </div>
                  </li>
                </ol>
              </li>
            </ol>
          </section>
        </div>
      </Step>
    </div>

    <section class="banks" aria-labelledby="banks-title">
      <div class="banks-head">
        <h2 id="banks-title">Banks and wallets that take KHQR <span class="hint">{{ KH_BANKS.length }}</span></h2>
        <input v-model="bankQuery" class="input banks-search" type="search" placeholder="Search by name or Bakong ID" aria-label="Search banks">
      </div>
      <ul v-if="shownBanks.length" class="bank-grid">
        <li v-for="b in shownBanks" :key="b.id" class="bank-card" :class="{ open: openBank === b.id }">
          <!-- Phones only: the logo alone, tapped to open the bank's details across the row -->
          <button type="button" class="bank-logo" :aria-label="b.name" :aria-expanded="openBank === b.id" @click="openBank = openBank === b.id ? '' : b.id">
            <img v-if="!failedLogos.has(b.id)" :src="`/banks/${b.id}.png`" :data-bank="b.id" alt="" width="40" height="40" loading="lazy" @error="logoFailed(b.id)">
            <template v-else>
              <AppIcon name="landmark" />
              <small>{{ b.name.split(' ')[0] }}</small>
            </template>
          </button>
          <img v-if="!failedLogos.has(b.id)" :src="`/banks/${b.id}.png`" :data-bank="b.id" alt="" width="32" height="32" loading="lazy" @error="logoFailed(b.id)">
          <span v-else class="bank-fallback" aria-hidden="true"><AppIcon name="landmark" /></span>
          <span class="bank-text">
            <strong>{{ b.name }}</strong>
            <small>{{ KINDS[b.kind] }}<template v-if="b.bic"> · SWIFT {{ b.bic }}</template></small>
            <button v-if="bakongId(b)" type="button" class="bakong-id" :title="`Copy Bakong ID ${bakongId(b)}`" @click="copy(bakongId(b)!, `${b.name} Bakong ID`)">
              {{ bakongId(b) }}<AppIcon name="copy" />
            </button>
          </span>
        </li>
      </ul>
      <p v-else class="hint">No bank called “{{ bankQuery }}”.</p>
    </section>
  </ToolPage>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: minmax(300px, 0.8fr) minmax(0, 1.2fr);
  gap: 2rem 2.5rem;
  align-items: start;
}

.group {
  padding: 1.4rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  padding: 1.5rem 1rem;
  text-align: center;
  color: var(--ink-2);
  border: 1.5px dashed var(--border);
  border-radius: var(--radius);
  transition: border-color var(--dur-fast), background-color var(--dur-fast);
}

.drop p { margin: 0; }
.drop.dragging {
  border-color: var(--accent);
  background: color-mix(in oklab, var(--accent) 8%, var(--surface));
}
.drop.busy { opacity: 0.7; }

.samples {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.sample-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: 0.5rem;
}

.sample {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-height: 44px;
  padding: 0.6rem 0.7rem;
  font: inherit;
  text-align: left;
  color: var(--ink);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: border-color var(--dur-fast), background-color var(--dur-fast), transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast);
}

@media (hover: hover) {
  .sample:hover {
    border-color: color-mix(in oklab, var(--accent) 50%, var(--border));
    transform: translateY(-1px);
    box-shadow: 0 6px 16px -10px rgb(0 0 0 / 0.35);
  }
}

.sample:active { transform: scale(0.98); }
.sample:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.sample[aria-pressed='true'] {
  border-color: var(--accent);
  background: color-mix(in oklab, var(--accent) 8%, var(--surface));
  box-shadow: 0 0 0 1px var(--accent);
}

.sample img {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  object-fit: contain;
  border-radius: 6px;
  background: #fff;
  box-shadow: 0 0 0 1px var(--border);
}

.sample-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.sample-text strong { font-size: var(--text-sm); }
.sample-text small { font-size: var(--text-xs); color: var(--ink-3); }
.sample-text small.bad { color: var(--bad-ink); }

.paste-actions {
  display: flex;
  flex: none;
  white-space: nowrap;
  gap: 0.25rem;
}

.drop-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.paste-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 2rem;
}

.drop-actions label:has(input:focus-visible) {
  outline: 3px solid color-mix(in oklab, var(--accent) 55%, transparent);
  outline-offset: 2px;
}

.camera {
  width: 100%;
  max-height: 320px;
  object-fit: cover;
  background: #000;
  border-radius: var(--radius);
}

.payload {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: var(--text-sm);
  word-break: break-all;
  resize: none;
  overflow-y: hidden;
  /* Same text width whether or not a scrollbar shows, so the mirror lines up with the box */
  scrollbar-gutter: stable;
}

.payload-wrap {
  position: relative;
  display: grid;
}

/* Same classes as the box, so the same padding, border and font; only its marks are seen */
.mirror {
  position: absolute;
  inset: 0;
  overflow: hidden;
  white-space: pre-wrap;
  color: transparent;
  border-color: transparent;
  pointer-events: none;
  resize: none;
}

.payload-wrap textarea {
  position: relative;
  background: transparent;
}

.mirror mark {
  color: transparent;
  border-radius: 3px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  animation: mark-in var(--dur) var(--ease-out);
}

/* While a field is hovered the mirror draws the text: the rest fades back, the field stands out */
.hovering textarea { color: transparent; caret-color: var(--ink); }
.hovering .mirror { color: var(--ink-3); }
.hovering .mirror mark { color: var(--ink); }

.mark-head {
  background: color-mix(in oklab, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 1px var(--accent);
}

.mark-body {
  background: color-mix(in oklab, var(--accent) 26%, transparent);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--accent) 60%, transparent);
}

@keyframes mark-in {
  from { background-color: color-mix(in oklab, var(--accent) 75%, transparent); }
}

.hint {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.empty {
  display: grid;
  place-items: center;
  gap: 0.75rem;
  min-height: 16rem;
  padding: 2rem;
  text-align: center;
  color: var(--ink-3);
}

.empty p {
  max-width: 34ch;
  margin: 0;
}

.reading { color: var(--accent); }
.pulse { display: grid; animation: pulse 0.9s var(--ease-in-out) infinite alternate; }

@keyframes pulse {
  from { opacity: 0.35; transform: scale(0.92); }
  to { opacity: 1; transform: scale(1); }
}

.result {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* ---------- The payment card ---------- */
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1.1rem;
  padding: 1.4rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background:
    radial-gradient(120% 90% at 100% 0%, color-mix(in oklab, var(--accent) 14%, transparent), transparent 60%),
    var(--surface);
  box-shadow: 0 1px 1px rgb(0 0 0 / 0.04), 0 12px 32px -18px rgb(0 0 0 / 0.35);
  animation: card-in var(--dur-slow) var(--ease-out) both;
}

/* A thin bar along the top says at a glance whether a bank will take it */
.card::before {
  content: '';
  position: absolute;
  inset: -1px -1px auto;
  height: 3px;
  border-radius: var(--radius) var(--radius) 0 0;
  background: var(--green);
}

.card[data-state='invalid']::before { background: var(--red); }
.card[data-state='missing']::before { background: var(--orange); }

@keyframes card-in {
  from { opacity: 0; transform: translateY(10px) scale(0.98); filter: blur(4px); }
  to { opacity: 1; transform: none; filter: none; }
}

.card-head {
  display: flex;
  align-items: flex-start;
  gap: 0.85rem;
}

.avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 50%;
  font-size: 1.15rem;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, var(--accent), color-mix(in oklab, var(--accent) 60%, #000));
}

.who {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.who h3 {
  margin: 0.05rem 0 0.1rem;
  font-size: var(--text-lg, 1.15rem);
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.eyebrow {
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-3);
}

.sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.4rem;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.bank {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 600;
  color: var(--ink);
}

.bank img {
  width: 1.25rem;
  height: 1.25rem;
  object-fit: contain;
  border-radius: 4px;
  background: #fff;
  box-shadow: 0 0 0 1px var(--border);
}

.crc-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  font-size: var(--text-xs);
  font-weight: 700;
  white-space: nowrap;
  animation: pop var(--dur-slow) var(--ease-spring) 0.25s both;
}

.crc-badge[data-state='valid'] { color: var(--good-ink); background: color-mix(in oklab, var(--green) 14%, var(--surface)); }
.crc-badge[data-state='invalid'] { color: var(--bad-ink); background: color-mix(in oklab, var(--red) 14%, var(--surface)); }
.crc-badge[data-state='missing'] { color: var(--warn-ink); background: color-mix(in oklab, var(--orange) 14%, var(--surface)); }

@keyframes pop {
  from { opacity: 0; transform: scale(0.6); }
  to { opacity: 1; transform: none; }
}

.amount {
  margin: 0;
  font-size: clamp(1.9rem, 5vw, 2.6rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  animation: card-in var(--dur-slow) var(--ease-out) 0.08s both;
}

.amount.open {
  font-size: clamp(1.4rem, 4vw, 1.8rem);
  color: var(--ink-2);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.chips li {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.6rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--ink-2);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 999px;
  animation: card-in var(--dur) var(--ease-out) both;
}

.chips li:nth-child(1) { animation-delay: 0.14s; }
.chips li:nth-child(2) { animation-delay: 0.18s; }
.chips li:nth-child(3) { animation-delay: 0.22s; }
.chips li:nth-child(4) { animation-delay: 0.26s; }
.chips li.good { color: var(--good-ink); }

/* The renew button sits in the row of tags, as a tag you can press */
.chips li.renew-chip {
  padding: 0;
  border-color: var(--accent);
  background: color-mix(in oklab, var(--accent) 10%, var(--surface));
}

.renew-chip button {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2rem;
  padding: 0 0.7rem;
  color: var(--accent);
  border-radius: 999px;
  cursor: pointer;
}

.renew-chip button:hover { text-decoration: underline; }
.renew-chip .renew-more { padding: 0 0.5rem 0 0.1rem; }

/* The longer choices open under the button on hover, or when it has focus (a tap on the arrow, or Tab) */
.renew {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.renew-row { gap: 1px; }
.renew-row .btn:first-child { border-radius: var(--radius-sm) 0 0 var(--radius-sm); }
.renew-row .renew-more { padding-inline: 0.5rem; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }

.renew-menu {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 5;
  display: none;
  flex-direction: column;
  min-width: 100%;
  padding: 0.35rem;
  margin-top: 0.3rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: 0 12px 28px -12px rgb(0 0 0 / 0.35);
  animation: field-in var(--dur) var(--ease-out);
}

/* A bridge over the gap, so moving the pointer down to the menu doesn't close it */
.renew-menu::before {
  content: '';
  position: absolute;
  inset: -0.4rem 0 100%;
}

.renew:hover .renew-menu,
.renew:focus-within .renew-menu { display: flex; }

/* The card, the tags and the field rows each draw as their own layer (their entrance animations do that),
   so the menu's z-index only counts inside them and whatever comes next would paint over it.
   While it's open, lift every layer it sits in above its neighbours. */
.card:has(.renew:is(:hover, :focus-within)),
.chips li:has(.renew-menu):is(:hover, :focus-within),
.node:has(.renew:is(:hover, :focus-within)) {
  position: relative;
  z-index: 20;
}

.renew-menu button {
  all: unset;
  min-height: 2.25rem;
  padding: 0 0.7rem;
  display: flex;
  align-items: center;
  white-space: nowrap;
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 500;
  border-radius: 4px;
  cursor: pointer;
}

.renew-menu button:hover,
.renew-menu button:focus-visible { background: color-mix(in oklab, var(--accent) 12%, var(--surface)); color: var(--accent); }
.renew-chip button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chips li.bad { color: var(--bad-ink); }

.account {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 44px;
  padding: 0.55rem 0.8rem;
  font: inherit;
  text-align: left;
  color: var(--ink);
  background: var(--surface-2);
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  cursor: copy;
  transition: border-color var(--dur-fast), background-color var(--dur-fast);
}

.account:hover { border-color: var(--accent); }
.account:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.account .mono { overflow-wrap: anywhere; }
.account-copy { color: var(--ink-3); }

.mono,
code {
  font-family: var(--font-mono);
}

/* ---------- Checksum problem ---------- */
.verdict {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.9rem 1rem;
  border-radius: var(--radius-sm);
  animation: card-in var(--dur-slow) var(--ease-out) 0.1s both;
}

.verdict-text {
  flex: 1;
  margin: 0;
  font-size: var(--text-sm);
}

.verdict[data-state='invalid'] { color: var(--bad-ink); background: color-mix(in oklab, var(--red) 10%, var(--surface)); }
.verdict[data-state='missing'] { color: var(--warn-ink); background: color-mix(in oklab, var(--orange) 10%, var(--surface)); }

.warning {
  margin: 0;
  padding: 0.7rem 0.9rem;
  font-size: var(--text-sm);
  color: var(--warn-ink);
  background: color-mix(in oklab, var(--orange) 10%, var(--surface));
  border-radius: var(--radius-sm);
}


.num { font-variant-numeric: tabular-nums; }

/* ---------- Every field, as a tree ---------- */
.fields {
  padding: 1.1rem 1.2rem 1.2rem;
}

.fields-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  margin: 0 0 0.75rem;
  font-size: var(--text-base);
}

.fields-title .hint { font-weight: 400; }

.guide {
  margin-top: 1rem;
  padding: 0.25rem 0.4rem;
}

.guide summary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 44px;
  padding: 0 0.85rem;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}

.guide summary::-webkit-details-marker { display: none; }
.guide summary::after {
  content: '';
  width: 0.45rem;
  height: 0.45rem;
  margin-left: auto;
  border: solid var(--ink-3);
  border-width: 0 2px 2px 0;
  rotate: 45deg;
  translate: 0 -2px;
  transition: rotate var(--dur) var(--ease-out);
}

.guide[open] summary::after { rotate: 225deg; translate: 0 2px; }
.guide summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--radius-sm); }

.guide-body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0 0.85rem 0.9rem;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.guide-body p { margin: 0; }
.guide-body code { overflow-wrap: anywhere; }

/* One field taken apart, in the same colours as the highlight in the text box */
.anatomy {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.part {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
}

.part b {
  padding: 0.3rem 0.55rem;
  font-family: var(--font-mono);
  font-size: var(--text-base);
  color: var(--ink);
  border-radius: 5px;
  overflow-wrap: anywhere;
}

.part small {
  font-size: var(--text-xs);
  line-height: 1.3;
  color: var(--ink-3);
}

.part-tag b,
.part-len b,
.guide-list .mark-head { background: color-mix(in oklab, var(--accent) 38%, var(--surface)); }
.part-val { flex: 1 1 8rem; }
.part-val b,
.guide-list .mark-body { background: color-mix(in oklab, var(--accent) 18%, var(--surface)); }

.guide-list {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0;
  padding-left: 1.1rem;
}

.guide-list b { color: var(--ink); }
.guide-list mark { padding: 0 0.25rem; color: var(--ink); border-radius: 3px; }
.guide-list .app-icon { vertical-align: -0.15em; color: var(--ink); }

.tree {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}

/* Fields drop in one after another, top to bottom; the delay stops growing after 14 */
.node {
  animation: field-in var(--dur) var(--ease-out) both;
  animation-delay: calc(0.18s + min(var(--i), 14) * 28ms);
}

@keyframes field-in {
  from { opacity: 0; transform: translateX(-6px); }
  to { opacity: 1; transform: none; }
}

.tree > .node + .node { border-top: 1px solid var(--border); }

.line {
  display: grid;
  grid-template-columns: 2.6rem minmax(7rem, 11rem) minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  padding: 0.4rem 0;
}

.inner {
  position: relative;
  margin: 0 0 0.5rem 1.15rem;
  padding-left: 1rem;
  border-left: 2px solid color-mix(in oklab, var(--accent) 30%, var(--border));
}

.inner .line {
  grid-template-columns: 2.6rem minmax(6rem, 9.6rem) minmax(0, 1fr) auto;
  padding: 0.25rem 0;
}

.tag {
  justify-self: start;
  min-width: 2.1rem;
  padding: 0.1rem 0.35rem;
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  text-align: center;
  /* Ink on a light chip: 15:1 in light mode, 13:1 in dark, where the accent tint was much fainter */
  color: var(--ink);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 5px;
}

/* A field that holds others (29, 30, 62, 99) gets the accent edge, so the tree's parents stand out */
.node:has(> .inner) > .line .tag {
  border-color: var(--accent);
  box-shadow: inset 3px 0 0 var(--accent);
}

/* The name explains itself: dotted underline on hover says there's more to read */
.name {
  all: unset;
  justify-self: start;
  color: var(--ink-2);
  cursor: help;
  text-decoration: underline dotted transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color var(--dur-fast), color var(--dur-fast);
}

.name:hover,
.name[aria-expanded='true'] {
  color: var(--ink);
  text-decoration-color: currentColor;
}

.name { display: inline-flex; align-items: center; gap: 0.3rem; }
.info { flex: none; color: var(--accent); opacity: 0.7; transition: opacity var(--dur-fast); }
.name:hover .info,
.name[aria-expanded='true'] .info { opacity: 1; }

.name:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
.node:has(> .inner) > .line .name { color: var(--ink); font-weight: 600; }

.value {
  font-family: var(--font-mono);
  overflow-wrap: anywhere;
}

.copy {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  color: var(--ink-2);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: color var(--dur-fast), background-color var(--dur-fast), border-color var(--dur-fast), opacity var(--dur-fast);
}

.copy:hover { color: var(--accent); border-color: var(--accent); }
.copy:active { transform: scale(0.94); }
.copy:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.copy.done { color: var(--good-ink); border-color: currentColor; }

.line:hover { background: linear-gradient(to right, transparent, var(--surface-2) 2.4rem); }

.about {
  margin: -0.1rem 0 0.5rem 3.15rem;
  max-width: 60ch;
  padding: 0.5rem 0.7rem;
  font-size: var(--text-sm);
  color: var(--ink-2);
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  animation: field-in var(--dur) var(--ease-out);
}

.inner .about { margin-left: 2.75rem; }

.qr-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
}

/* Full width of the panel, square */
.qr-caption {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
}

.qr-preview > svg {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  border-radius: var(--radius-sm);
  box-shadow: 0 0 0 1px var(--border);
}

.dot {
  fill: #000;
  transform-box: fill-box;
  transform-origin: center;
  animation: dot-in 0.32s var(--ease-spring) both;
  animation-delay: calc(min(var(--d), 120) * 4ms);
}

@keyframes dot-in {
  from { opacity: 0; transform: scale(0.2); fill: var(--accent); }
  60% { fill: var(--accent); }
}

.banks {
  margin-top: 3.5rem;
}

.banks-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  margin-bottom: 1rem;
}

.banks-head h2 {
  margin: 0;
  font-size: var(--text-lg, 1.15rem);
}

.banks-head .hint { font-weight: 400; }
.banks-search { width: min(100%, 18rem); }

.bank-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 0.6rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bank-card {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.7rem 0.8rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.bank-card img,
.bank-fallback {
  flex: none;
  width: 2rem;
  height: 2rem;
  object-fit: contain;
  border-radius: 6px;
  background: #fff;
  box-shadow: 0 0 0 1px var(--border);
}

.bank-logo { display: none; }

/* Phones: a grid of logos; the one tapped opens across the full row with its name and IDs */
@media (max-width: 560px) {
  /* dense: the logos after an opened bank fill the gap it leaves on the row above */
  .bank-grid { grid-template-columns: repeat(auto-fill, minmax(4.25rem, 1fr)); grid-auto-flow: dense; }
  .bank-card { padding: 0; border: 0; background: none; }
  .bank-card > img,
  .bank-card > .bank-fallback,
  .bank-card:not(.open) > .bank-text { display: none; }

  .bank-logo {
    display: grid;
    place-items: center;
    align-content: center;
    gap: 0.15rem;
    width: 100%;
    aspect-ratio: 1;
    padding: 0.5rem;
    font: inherit;
    color: var(--ink-3);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: border-color var(--dur-fast), transform var(--dur-fast) var(--ease-out);
  }

  .bank-logo:active { transform: scale(0.95); }
  .bank-logo:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .bank-card .bank-logo img { width: 100%; height: 100%; object-fit: contain; border-radius: 6px; box-shadow: none; }
  .bank-logo small { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.65rem; }

  .bank-card.open {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem;
    background: color-mix(in oklab, var(--accent) 6%, var(--surface));
    border: 1px solid var(--accent);
    border-radius: var(--radius-sm);
    animation: field-in var(--dur) var(--ease-out);
  }

  .bank-card.open .bank-logo { flex: none; width: 3.5rem; border-color: var(--accent); }
}

.bank-fallback {
  display: grid;
  place-items: center;
  color: var(--ink-3);
  background: var(--surface-2);
}

.bank-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.bank-text strong {
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.bank-text small { color: var(--ink-3); }

.bakong-id {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  justify-self: start;
  margin-top: 0.2rem;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--accent);
  cursor: copy;
  border-radius: 3px;
  overflow-wrap: anywhere;
}

.bakong-id:hover { text-decoration: underline; }
.bakong-id:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.editable {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.edit-btn {
  flex: none;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  font-size: 1rem;
  color: var(--ink-3);
  background: none;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: color var(--dur-fast), border-color var(--dur-fast);
}

.edit-btn:hover { color: var(--accent); border-color: var(--border); }
.edit-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

.inline-edit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.2rem 0;
}

.inline-edit > .input,
.inline-edit > .money { flex: 1 1 10rem; min-width: 0; }
.inline-edit small { flex-basis: 100%; }
.edit-error { color: var(--bad-ink); }

.amount-edit .money {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.amount-edit .money input {
  all: unset;
  flex: 1;
  min-width: 0;
  font-size: 1.4rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.amount-edit .unit { color: var(--ink-3); font-weight: 700; }
.amount-edit .currency { flex: none; width: 7.5rem; }
.row-actions {
  display: flex;
  gap: 0.25rem;
}

.row-edit {
  margin: 0 0 0.6rem 3.15rem;
  padding: 0.6rem;
  background: var(--surface-2);
  border-radius: var(--radius-sm);
}

.inner .row-edit { margin-left: 2.75rem; }

.mcc-name {
  display: block;
  font-family: var(--font);
  font-size: var(--text-xs);
  color: var(--ink-3);
}

.currency-edit > :first-child { flex: 0 1 10rem; }

.bank-edit > :first-child { flex: 1 1 14rem; min-width: 0; }

.when {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 0.5rem 2.75rem;
}

/* Wide screens: step 1 stays in view while a long field list scrolls past */
@media (min-width: 901px) {
  .input-step {
    position: sticky;
    top: var(--pin-top);
  }
}

/* Touch screens: every button on the page is a full 44px to tap */
@media (pointer: coarse) {
  .copy,
  .edit-btn { width: 2.75rem; height: 2.75rem; }
  .btn-sm,
  .renew-chip button,
  .renew-menu button { min-height: 2.75rem; }
  .renew-more,
  .renew-chip .renew-more { min-width: 2.75rem; justify-content: center; }
  /* Field names and Bakong IDs are one line of text: an invisible margin makes them a 44px tap without moving anything */
  .name,
  .bakong-id { position: relative; }
  .name::before,
  .bakong-id::before { content: ''; position: absolute; inset: -0.75rem -0.3rem; }
}

@media (max-width: 900px) {
  .workspace { grid-template-columns: minmax(0, 1fr); }
}

/* Phones: name above value, so long values get the full width */
@media (max-width: 560px) {
  .card { padding: 1.1rem; }
  /* The badge gets its own line under the name, so the name and its pencil keep the width */
  .card-head { flex-wrap: wrap; }
  .who { flex-basis: calc(100% - 4rem); }
  .crc-badge { order: 3; }
  .paste-head { align-items: flex-start; }
  .line,
  .inner .line {
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: 0.15rem;
  }
  .line .value,
  .line > .hint { grid-column: 2; }
  .about,
  .inner .about,
  .when,
  .row-edit { margin-left: 0; }
  .line .row-actions { grid-row: 1 / span 2; grid-column: 3; }
  .verdict { flex-wrap: wrap; }
}
</style>
