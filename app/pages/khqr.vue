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

// The page's tabs, kept in the address so a link can open Banks or MCC codes
const VIEWS = [
  { value: 'read', label: 'Read', icon: 'lucide:scan-line' },
  { value: 'guide', label: 'Guide', icon: 'lucide:book-open' },
  { value: 'tags', label: 'Tags', icon: 'lucide:tags' },
  { value: 'banks', label: 'Banks', icon: 'lucide:landmark' },
  { value: 'mcc', label: 'MCC codes', icon: 'lucide:store' }
] as const
type View = typeof VIEWS[number]['value']
const view = computed<View>({
  get: () => VIEWS.find(v => v.value === route.query.view)?.value ?? 'read',
  set: v => router.replace({ query: { ...route.query, view: v === 'read' ? undefined : v } })
})
const clean = computed(() => payload.value.trim())
const read = computed(() => readTlv(clean.value))
const crc = computed(() => checkCrc(clean.value))
const info = computed(() => khqrSummary(read.value.fields))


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

// Keep the payload in the address so a code can be shared as a link (once, not per typed-in character)
// Watching typing too catches the end of a scan's type-in, whose last character lands while it's still on
watch([clean, typing], ([d, t]) => t || router.replace({ query: { ...route.query, d: d || undefined } }))

const shown = ref(0)
let typeFrame = 0
const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches

function typeIn(text: string) {
  cancelAnimationFrame(typeFrame)
  view.value = 'read'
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
// Sorted: codes like 0742 don't look like numbers to JavaScript, so Object.entries puts them last
const MCC_LIST = Object.entries(MCC_NAMES).sort(([a], [b]) => a.localeCompare(b))
const mccName = (code: string) => MCC_NAMES[code] ?? 'Not in the standard list'
const MCC_OPTIONS = computed(() => {
  const list = MCC_LIST.map(([value, name]) => ({ value, label: `${value} · ${name}` }))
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

// A link to this code; shared in a chat it previews as a card with the QR, who gets paid and how much
// (server/routes/khqr-og.png.ts). Outranks ToolPage's tags, which describe the page itself.
const site = useSiteUrl()
const shareLink = computed(() => `${site}/khqr?d=${encodeURIComponent(clean.value)}`)
const shareable = computed(() => !!clean.value && read.value.fields.length > 0)
useSeoMeta({
  ogImageAlt: () => (shareable.value ? `KHQR to pay ${info.value.name ?? 'someone'}` : undefined),
  ogTitle: () => (shareable.value ? `Pay ${info.value.name ?? 'someone'} · ${amountText.value}` : undefined),
  ogDescription: () => (shareable.value ? 'A Bakong KHQR payment code. Open to see every field, check it, or download it.' : undefined)
}, { tagPriority: 'high' })
// The link's %40-style escapes would be read as unhead template params (%name), so it's left as written
useHead(() => ({
  meta: shareable.value
    ? [{ property: 'og:image', content: `${site}/khqr-og.png?d=${encodeURIComponent(clean.value)}`, processTemplateParams: false }]
    : []
}), { tagPriority: 'high' })

// ---------- Reading a QR image: a file, a drop, a pasted screenshot, or the camera ----------
const busy = ref(false)
const dragging = ref(false)

// The browser's own reader (Chrome, Android) is native and near-instant; elsewhere jsQR does it
const detector = import.meta.client && 'BarcodeDetector' in window
  ? new (window as any).BarcodeDetector({ formats: ['qr_code'] }) as { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> }
  : undefined

async function jsqrAt(source: CanvasImageSource, w: number, h: number, max: number) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, max / Math.max(w, h))
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { default: jsQR } = await import('jsqr')
  return jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data
}

async function decodeCanvas(source: CanvasImageSource, w: number, h: number, thorough = true) {
  // The built-in reader misses some codes jsQR reads (and fails on some phones), so an empty answer falls through
  if (detector) {
    const found = await detector.detect(source).catch(() => undefined)
    if (found?.length) return found[0].rawValue
  }
  // jsQR time grows with pixels: 800px is about 3x faster than 1200px and reads most codes.
  // A small code in a big photo needs the 1200px pass, but not on every camera frame.
  return await jsqrAt(source, w, h, 800) ?? (thorough && Math.max(w, h) > 800 ? jsqrAt(source, w, h, 1200) : undefined)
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
    const text = v.videoWidth ? await decodeCanvas(v, v.videoWidth, v.videoHeight, false) : undefined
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

// Clipboard text replaces the box, so a code copied from a chat or bank app reads in one tap
async function pasteText() {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (!text) return toast.error('Nothing to paste', { description: 'Your clipboard has no text.' })
    stopTyping()
    payload.value = text
    play('success')
  } catch {
    toast.error('Could not paste', { description: 'Your browser blocked clipboard access. Long-press the box and paste instead.' })
    play('error')
  }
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

// Which tags of the standard this code holds: a top-level tag (or range), or a sub-tag inside one
const codeTags = computed(() => read.value.fields.flatMap(f => [f.tag, ...(f.children ?? []).map(c => `${f.tag}.${c.tag}`)]))
const inCode = (range: string, sub?: string) => codeTags.value.some((t) => {
  const [top, child] = t.split('.')
  return tagCovers(range, top!) && (sub ? child !== undefined && tagCovers(sub, child) : true)
})

// Merchant category codes: all of them to browse, narrowed by number or kind of business
const mccQuery = ref('')
const mccMatches = computed(() => {
  const q = mccQuery.value.trim().toLowerCase()
  return q ? MCC_LIST.filter(([code, name]) => code.startsWith(q) || name.toLowerCase().includes(q) || mccGroup(code).toLowerCase().includes(q)) : MCC_LIST
})
// The matches under their group's heading (the list is sorted, so each group is one run)
const mccGrouped = computed(() => {
  const groups: { name: string, codes: [string, string][] }[] = []
  for (const entry of mccMatches.value) {
    const name = mccGroup(entry[0])
    if (groups.at(-1)?.name !== name) groups.push({ name, codes: [] })
    groups.at(-1)!.codes.push(entry)
  }
  return groups
})

// The How it works tab, shown with a real field from this code (or the sample shop's when there's none)
const guideField = computed(() => {
  const fs = read.value.fields.length ? read.value.fields : readTlv(SHOP).fields
  return fs.find(f => f.tag === '59') ?? fs.find(f => f.tag === '53') ?? fs.find(f => !f.children)
})

</script>

<template>
  <ToolPage header="bar">
    <div class="tabs" role="tablist" aria-label="KHQR">
      <button
        v-for="t in VIEWS"
        :id="`view-tab-${t.value}`"
        :key="t.value"
        type="button"
        role="tab"
        class="tab"
        :aria-selected="view === t.value"
        :aria-controls="`view-${t.value}`"
        @click="view = t.value"
      >
        <AppIcon :name="t.icon" />
        {{ t.label }}
      </button>
    </div>

    <!-- A photo dropped anywhere on the Read tab is read, not just on the drop zone -->
    <div
      v-show="view === 'read'"
      id="view-read"
      class="read"
      :class="{ dragging }"
      role="tabpanel"
      aria-labelledby="view-tab-read"
      @dragover.prevent="dragging = true"
      @dragleave.self.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <!-- Before a code: the scanner, big. After: the code shrinks to a strip above what it holds. -->
      <section class="source panel" :class="{ compact: clean }" aria-label="The code">
        <div v-if="!clean" class="drop" :class="{ busy }">
          <span class="drop-icon" aria-hidden="true"><AppIcon name="scan-line" :size="30" /></span>
          <h2 class="drop-title">Scan a KHQR code</h2>
          <p>Use the camera, choose a photo, or drop or paste a screenshot anywhere here.</p>
          <div class="drop-actions">
            <button type="button" class="btn" @click="cameraOn ? stopCamera() : startCamera()">
              <AppIcon :name="cameraOn ? 'camera-off' : 'camera'" />
              {{ cameraOn ? 'Stop camera' : 'Use camera' }}
            </button>
            <label class="btn btn-quiet">
              <AppIcon name="image" />
              Choose image
              <input type="file" accept="image/*" class="visually-hidden" @change="onPick">
            </label>
          </div>
          <p v-if="busy" class="hint" role="status">Reading the image…</p>
        </div>

        <video v-show="cameraOn" ref="video" class="camera" muted playsinline aria-label="Camera view" />

        <div class="strip">
          <figure v-if="qr" class="qr-big">
            <svg :viewBox="`-2 -2 ${qr.size + 4} ${qr.size + 4}`" role="img" aria-label="The code as a QR image" shape-rendering="crispEdges">
              <rect x="-2" y="-2" :width="qr.size + 4" :height="qr.size + 4" fill="#fff" />
              <!-- Keyed by the size too, so a code that grows redraws rather than shuffling squares -->
              <rect v-for="d in qr.dots" :key="`${qr.size}-${d.key}`" :x="d.x" :y="d.y" width="1" height="1" class="dot" :style="{ '--d': d.x + d.y }" />
            </svg>
            <figcaption>
              <button type="button" class="btn btn-sm" :disabled="saving" title="The QR with who, how much and every field, as one image" @click="downloadSheet">
                <AppIcon name="download" />
                Download with details
              </button>
            </figcaption>
          </figure>
          <div class="field">
            <div class="paste-head">
              <label for="khqr-text" class="field-head">{{ clean ? 'Code text' : 'Or paste the code’s text' }}</label>
              <span class="box-actions">
                <button type="button" class="btn btn-quiet btn-sm" @click="pasteText">
                  <AppIcon name="clipboard-paste" />
                  Paste
                </button>
                <!-- Emptying the box brings the scanner and samples back -->
                <button v-if="clean" type="button" class="btn btn-quiet btn-sm" @click="stopTyping(); payload = ''">
                  <AppIcon name="x" />
                  Clear
                </button>
              </span>
            </div>
            <!-- The mirror behind the box draws the highlight for the field hovered in Every field -->
            <span class="payload-wrap" :class="{ hovering: hovered }">
              <span ref="mirrorEl" class="input payload mirror" aria-hidden="true">{{ marked.before }}<mark v-if="marked.head" class="mark-head">{{ marked.head }}</mark><mark v-if="marked.body" class="mark-body">{{ marked.body }}</mark>{{ marked.after }}</span>
              <textarea id="khqr-text" ref="payloadEl" v-model="payload" class="input payload" rows="2" spellcheck="false" placeholder="000201010211…" @input="stopTyping" @scroll="syncMirror" />
            </span>
            <!-- Taking the code away on the left, starting over on the right -->
            <div v-if="clean" class="text-actions">
              <span class="share-actions" role="group" aria-label="Share this code">
                <button type="button" class="btn btn-quiet btn-sm" @click="copy(clean, 'Code text')">
                  <AppIcon name="copy" />
                  Copy text
                </button>
                <button v-if="shareable" type="button" class="btn btn-quiet btn-sm" @click="copy(shareLink, 'Link')">
                  <AppIcon name="link" />
                  Copy link
                </button>
              </span>
              <button type="button" class="btn btn-sm" @click="stopTyping(); payload = ''">
                <AppIcon name="scan-line" />
                Scan another
              </button>
            </div>
          </div>
        </div>

        <div v-if="!clean" class="samples" role="group" aria-labelledby="samples-title">
          <span id="samples-title" class="field-head">No code handy? Try one</span>
          <div class="sample-grid">
            <button v-for="x in SAMPLES" :key="x.title" type="button" class="sample" @click="typeIn(x.payload)">
              <img :src="`/banks/${x.bank}.png`" alt="" width="28" height="28">
              <span class="sample-text">
                <strong>{{ x.title }}</strong>
                <small :class="{ bad: x.bad }">{{ x.detail }}</small>
              </span>
            </button>
          </div>
        </div>
      </section>

      <div v-if="typing" class="panel empty reading" role="status">
        <span class="pulse" aria-hidden="true"><AppIcon name="scan-line" :size="28" /></span>
        <p>Reading the code…</p>
      </div>

      <div v-else-if="clean" :key="shown" class="result">
        <!-- The payment as a receipt: who and how much up top, the details as rows under a tear line -->
        <article class="card" :data-state="crc.state">
          <header class="card-head">
            <span v-if="editing === 'bank' && editWhere === 'card'" class="inline-edit bank-edit" @keydown.esc="editing = ''">
              <AppSelect :model-value="draftBank" :options="BANK_OPTIONS" searchable placeholder="Pick a bank" aria-label="Bank" @update:model-value="pickBank" />
              <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
            </span>
            <span v-else class="bank">
              <img v-if="bank && !failedLogos.has(bank.id)" :src="`/banks/${bank.id}.png`" :data-bank="bank.id" alt="" width="28" height="28" @error="logoFailed(bank.id)">
              <AppIcon v-else name="landmark" />
              {{ bankName || 'No bank' }}
              <button v-if="hasAccount && !read.error" type="button" class="edit-btn" aria-label="Change bank" title="Change bank" @click="startBankEdit()"><AppIcon name="pencil" /></button>
            </span>

            <span class="eyebrow">Pay to</span>
            <form v-if="editing === '59' && editWhere === 'card'" class="inline-edit" @submit.prevent="saveEdit" @keydown.esc="editing = ''">
              <input id="khqr-edit" v-model="draft" class="input" maxlength="25" aria-label="Name" :aria-invalid="!!draftError">
              <button type="submit" class="btn btn-sm" :disabled="!!draftError">Save</button>
              <button type="button" class="btn btn-quiet btn-sm" @click="editing = ''">Cancel</button>
              <small v-if="draftError" class="edit-error">{{ draftError }}</small>
            </form>
            <h2 v-else class="who editable">
              {{ info.name || 'No name' }}
              <button v-if="!read.error" type="button" class="edit-btn" aria-label="Edit name" title="Edit name" @click="startEdit('59')"><AppIcon name="pencil" /></button>
            </h2>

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
          </header>

          <dl class="rows">
            <div v-if="info.accountId">
              <dt>Account</dt>
              <dd><button type="button" class="bakong-id" title="Copy account ID" @click="copy(info.accountId, 'Account ID')">{{ info.accountId }}<AppIcon name="copy" /></button></dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{{ [info.kind, info.dynamic ? 'One payment' : 'Reusable'].filter(Boolean).join(' · ') }}</dd>
            </div>
            <div v-if="info.mcc && info.mcc !== '0000'">
              <dt>Category</dt>
              <dd>{{ mccName(info.mcc) }} <span class="mono hint">{{ info.mcc }}</span></dd>
            </div>
            <div v-if="info.city">
              <dt>City</dt>
              <dd>{{ info.city }}</dd>
            </div>
            <div v-if="expiry" :class="expiry.expired ? 'bad' : 'good'">
              <dt>Expires</dt>
              <dd :title="expiry.at">
                <RollingNumber :value="expiry.text" />
                <span v-if="expiry.expired && !read.error" class="renew-chip renew">
                  <button type="button" @click="renew()"><AppIcon name="refresh-cw" />Renew for {{ lifetime }}</button>
                  <button type="button" class="renew-more" aria-label="Renew for longer" title="Renew for longer"><AppIcon name="chevron-down" /></button>
                  <span class="renew-menu" role="group" aria-label="Renew for longer">
                    <button v-for="o in RENEW_FOR" :key="o.label" type="button" @click="renew(o)">{{ o.label }} from now</button>
                  </span>
                </span>
              </dd>
            </div>
            <div>
              <dt>Checksum</dt>
              <dd>
                <span class="crc-badge" :data-state="crc.state">
                  <AppIcon :name="crc.state === 'valid' ? 'shield-check' : crc.state === 'invalid' ? 'shield-alert' : 'shield-question'" />
                  {{ crc.state === 'valid' ? 'OK: bank apps accept it' : crc.state === 'invalid' ? 'Wrong' : 'Missing' }}
                </span>
              </dd>
            </div>
          </dl>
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

    </div>

    <!-- The whole standard, so a code's tags can be read against everything that could be there -->
    <TagPlayground v-if="view === 'tags'" :code="clean" class="tags-playground" @open="typeIn" />
    <section v-if="view === 'tags'" id="view-tags" class="panel standard" role="tabpanel" aria-labelledby="view-tab-tags">
      <h2 class="fields-title">Every tag in the standard <span class="hint">EMV QR v1.1 and KHQR</span></h2>
      <p class="hint standard-intro">
        KHQR follows EMVCo’s QR payment standard, used for payment codes worldwide. These are all the tags it defines, and the ones KHQR adds.
        <span class="legend"><span class="pill khqr">KHQR</span> used by Bakong codes<template v-if="clean"> · <span class="pill here">In this code</span></template></span>
      </p>
      <ol class="std-list">
        <li v-for="t in EMV_TAGS" :key="t.tag" class="std" :class="{ here: inCode(t.tag) }">
          <div class="std-head">
            <span class="tag">{{ t.tag }}</span>
            <strong>{{ t.name }}</strong>
            <span v-if="t.need" class="need">{{ t.need }}</span>
            <span v-if="t.khqr" class="pill khqr">KHQR</span>
            <span v-if="inCode(t.tag)" class="pill here">In this code</span>
          </div>
          <p class="std-about">{{ t.about }}</p>
          <p v-if="t.seen" class="std-seen"><AppIcon name="globe" />{{ t.seen }}</p>
          <ol v-if="t.subs" class="std-subs">
            <li v-for="c in t.subs" :key="c.tag" :class="{ here: inCode(t.tag, c.tag) }">
              <span class="tag">{{ c.tag }}</span>
              <span class="std-sub-text">
                <b>{{ c.name }}</b>
                <span v-if="c.khqr" class="pill khqr">KHQR</span>
                <span v-if="inCode(t.tag, c.tag)" class="pill here">In this code</span>
                <small v-if="c.about">{{ c.about }}</small>
              </span>
            </li>
          </ol>
        </li>
      </ol>
    </section>

    <section v-if="view === 'guide'" id="view-guide" class="panel guide" role="tabpanel" aria-labelledby="view-tab-guide">
      <h2>How to read a KHQR code</h2>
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
                <li><b>Point at a row</b> in Every field on the Read tab to see it in the code text: <mark class="mark-head">tag and length</mark> darker, <mark class="mark-body">value</mark> lighter.</li>
                <li><b>Tap a field’s name</b> to learn what it’s for, <AppIcon name="pencil" /> to change it, <AppIcon name="copy" /> to copy it.</li>
              </ul>
            </div>
    </section>

    <section v-if="view === 'banks'" id="view-banks" class="banks" role="tabpanel" aria-labelledby="view-tab-banks">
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

    <section v-if="view === 'mcc'" id="view-mcc" class="banks" role="tabpanel" aria-labelledby="view-tab-mcc">
      <div class="banks-head">
        <h2 id="mcc-title">Merchant category codes <span class="hint">{{ MCC_LIST.length }}</span></h2>
        <input v-model="mccQuery" class="input banks-search" type="search" placeholder="Search by number or business" aria-label="Search merchant categories">
      </div>
      <p class="hint mcc-intro">The four digits in tag 52 say what kind of business gets paid. Tap a code to copy it.</p>
      <section v-for="g in mccGrouped" :key="g.name" class="mcc-group" :aria-label="g.name">
        <h3 class="mcc-group-name">{{ g.name }} <span class="hint">{{ g.codes.length }}</span></h3>
        <ul class="mcc-grid">
          <li v-for="[code, name] in g.codes" :key="code">
            <button type="button" class="bakong-id" :title="`Copy MCC ${code}`" @click="copy(code, `MCC ${code}`)">{{ code }}<AppIcon name="copy" /></button>
            <span>{{ name.replace(/^(Airline|Car rental|Hotel): /, '') }}</span>
          </li>
        </ul>
      </section>
      <p v-if="!mccMatches.length" class="hint">No category matches “{{ mccQuery }}”.</p>
    </section>
  </ToolPage>
</template>

<style scoped>
/* The page's tabs (days.vue's look) */
.tabs {
  display: flex;
  gap: 0.25rem;
  width: fit-content;
  max-width: 100%;
  margin: 0 0 1.5rem;
  padding: 4px;
  overflow-x: auto;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.tab {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.5rem;
  padding: 0 1rem;
  white-space: nowrap;
  font: inherit;
  font-weight: 600;
  color: var(--ink-2);
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color var(--dur-fast), color var(--dur-fast);
}

.tab:hover { color: var(--ink); }
.tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.tab .hint { font-size: var(--text-xs); font-weight: 500; }

.tab[aria-selected='true'] {
  color: var(--ink);
  background: var(--surface);
  box-shadow: 0 1px 2px rgb(var(--shadow) / 0.12), 0 0 0 1px var(--border);
}

/* One column, the width of a receipt and its fields */
.read,
.guide,
.standard,
.tags-playground {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  max-width: 46rem;
  margin-inline: auto;
}

.tabs:first-child { margin-inline: auto; }
/* With a code on a wide screen: the QR and its text stay in view on the left while the fields scroll */
@media (min-width: 901px) {
  .read:has(.source.compact) {
    display: grid;
    grid-template-columns: minmax(17rem, 22rem) minmax(0, 1fr);
    align-items: start;
    max-width: 68rem;
  }

  .source.compact {
    position: sticky;
    top: var(--pin-top, 1rem);
    max-height: calc(100dvh - var(--pin-top, 1rem) - 1rem);
    overflow-y: auto;
  }

  .compact .strip { flex-direction: column; align-items: stretch; }
  .compact .qr-big { width: 100%; }
}

/* ---------- Every tag in the standard ---------- */
.standard { padding: 1.1rem 1.2rem 1.2rem; }
.tags-playground { margin-bottom: 1.25rem; }
.standard-intro { margin: -0.25rem 0 1rem; }
.legend { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; margin-left: 0.25rem; }

.std-list,
.std-subs {
  margin: 0;
  padding: 0;
  list-style: none;
}

.std {
  padding: 0.75rem 0.5rem;
  border-top: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.std.here { background: color-mix(in oklab, var(--green) 6%, transparent); }

.std-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.6rem;
}

.std-head strong { font-size: var(--text-sm); }
.standard .tag { flex: none; white-space: nowrap; }
.need { font-size: var(--text-xs); color: var(--ink-3); }

.std-about,
.std-seen {
  margin: 0.3rem 0 0 3.15rem;
  max-width: 62ch;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.std-seen {
  display: flex;
  gap: 0.4rem;
  color: var(--ink-3);
}

.std-seen .app-icon { flex: none; margin-top: 0.2em; }

.std-subs {
  margin: 0.5rem 0 0 3.15rem;
  padding-left: 0.75rem;
  border-left: 2px solid var(--border);
}

.std-subs li {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.3rem 0.4rem;
  border-radius: var(--radius-sm);
}

.std-subs li.here { background: color-mix(in oklab, var(--green) 8%, transparent); }

.std-sub-text {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.5rem;
  font-size: var(--text-sm);
}

.std-sub-text small { flex-basis: 100%; color: var(--ink-3); }

.pill {
  padding: 0.05rem 0.45rem;
  font-size: var(--text-xs);
  font-weight: 700;
  border-radius: 999px;
  white-space: nowrap;
}

.pill.khqr { color: var(--accent); background: color-mix(in oklab, var(--accent) 12%, var(--surface)); }
.pill.here { color: var(--good-ink); background: color-mix(in oklab, var(--green) 16%, var(--surface)); }

.fields-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  margin: 0 0 0.75rem;
  font-size: var(--text-base);
}

.fields-title .hint { font-weight: 400; }

.source {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.4rem;
  transition: border-color var(--dur-fast), background-color var(--dur-fast);
}

.source.compact { padding: 0.9rem 1rem; }
.read.dragging .source {
  border-color: var(--accent);
  background: color-mix(in oklab, var(--accent) 6%, var(--surface));
}

/* Before a code: a big, calm place to start */
.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 2.5rem 1rem 2.25rem;
  text-align: center;
  color: var(--ink-2);
  border: 1.5px dashed var(--border);
  border-radius: var(--radius);
}

.drop p { margin: 0; max-width: 38ch; }
.drop.busy { opacity: 0.7; }
.read.dragging .drop { border-color: var(--accent); }

.drop-icon {
  display: grid;
  place-items: center;
  width: 4rem;
  height: 4rem;
  color: var(--accent);
  background: color-mix(in oklab, var(--accent) 12%, var(--surface));
  border-radius: 1.1rem;
}

.drop-title {
  margin: 0.25rem 0 0;
  font-size: clamp(1.3rem, 3.5vw, 1.6rem);
  color: var(--ink);
  letter-spacing: -0.01em;
}

.drop-actions { justify-content: center; margin-top: 0.4rem; }

/* After a code: its QR and its text side by side, small */
.strip {
  display: flex;
  align-items: flex-start;
  gap: 1rem;
}

.strip .field { flex: 1; min-width: 0; }

.qr-big {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  width: 9rem;
  margin: 0;
  animation: card-in var(--dur-slow) var(--ease-out) both;
}

.qr-big > svg {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  border-radius: var(--radius-sm);
  box-shadow: 0 0 0 1px var(--border);
}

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

.text-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

/* Scan another fills whatever is left of its line, or the whole line once it wraps */
.text-actions > .btn { flex: 1 0 auto; justify-content: center; }

.box-actions { display: flex; gap: 0.25rem; }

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
  margin-bottom: 0.6rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-bottom: 0;
  border-radius: var(--radius) var(--radius) 0 0;
  box-shadow: 0 12px 32px -20px rgb(0 0 0 / 0.35);
  animation: card-in var(--dur-slow) var(--ease-out) both;
}

/* A thin bar along the top says at a glance whether a bank will take it */
.card::before {
  content: '';
  position: absolute;
  inset: -1px -1px auto;
  height: 4px;
  border-radius: var(--radius) var(--radius) 0 0;
  background: var(--green);
}

.card[data-state='invalid']::before { background: var(--red); }
.card[data-state='missing']::before { background: var(--orange); }

/* The torn bottom edge of a receipt */
.card::after {
  content: '';
  position: absolute;
  inset: 100% -1px auto;
  height: 0.55rem;
  background: radial-gradient(circle at 0.5rem 0, var(--surface) 0.45rem, transparent calc(0.45rem + 0.5px)) 0 0 / 1rem 100% repeat-x;
  filter: drop-shadow(0 1px 0 var(--border));
}

@keyframes card-in {
  from { opacity: 0; transform: translateY(10px) scale(0.98); filter: blur(4px); }
  to { opacity: 1; transform: none; filter: none; }
}

.card-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  padding: 1.6rem 1.4rem 1.4rem;
  text-align: center;
}

.card-head .inline-edit { justify-content: center; width: 100%; }

.who {
  margin: 0;
  font-size: var(--text-lg, 1.15rem);
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.eyebrow {
  margin-top: 0.6rem;
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-3);
}

.bank {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--ink-2);
}

.bank img {
  width: 1.75rem;
  height: 1.75rem;
  object-fit: contain;
  border-radius: 6px;
  background: #fff;
  box-shadow: 0 0 0 1px var(--border);
}

.crc-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.2rem 0.6rem;
  border-radius: 999px;
  font-size: var(--text-xs);
  font-weight: 700;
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
  margin: 0.35rem 0 0;
  font-size: clamp(2.2rem, 7vw, 3.2rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  animation: card-in var(--dur-slow) var(--ease-out) 0.08s both;
}

.amount.open {
  font-size: clamp(1.4rem, 4vw, 1.8rem);
  color: var(--ink-2);
}

/* The details, as receipt lines under a dashed tear line */
.rows {
  margin: 0;
  padding: 0.6rem 1.4rem 1.2rem;
  border-top: 1.5px dashed var(--border);
}

.rows > div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  min-height: 2.75rem;
  padding: 0.35rem 0;
  font-size: var(--text-sm);
  animation: card-in var(--dur) var(--ease-out) both;
}

.rows > div + div { border-top: 1px solid color-mix(in oklab, var(--border) 60%, transparent); }
.rows > div:nth-child(2) { animation-delay: 0.05s; }
.rows > div:nth-child(3) { animation-delay: 0.1s; }
.rows > div:nth-child(4) { animation-delay: 0.15s; }
.rows > div:nth-child(5) { animation-delay: 0.2s; }
.rows > div:nth-child(6) { animation-delay: 0.25s; }

.rows dt { color: var(--ink-3); }

.rows dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 0.4rem 0.6rem;
  min-width: 0;
  margin: 0;
  font-weight: 600;
  text-align: right;
  color: var(--ink);
}

.rows .good dd { color: var(--good-ink); }
.rows .bad dd { color: var(--bad-ink); }
.rows .bakong-id { margin-top: 0; }

/* The renew button sits in the row of tags, as a tag you can press */
.renew-chip {
  border: 1px solid var(--accent);
  border-radius: 999px;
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
.rows > div:has(.renew-menu):is(:hover, :focus-within),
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

.guide { padding: 1.4rem 0.6rem; }
.guide h2 { margin: 0 0.85rem; font-size: var(--text-lg, 1.15rem); }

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
  font-size: var(--text-md);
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
  grid-template-columns: 2.8rem minmax(8rem, 12.5rem) minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  padding: 0.55rem 0;
}

.inner {
  position: relative;
  margin: 0 0 0.5rem 1.15rem;
  padding-left: 1rem;
  border-left: 2px solid color-mix(in oklab, var(--accent) 30%, var(--border));
}

.inner .line {
  grid-template-columns: 2.8rem minmax(7rem, 11rem) minmax(0, 1fr) auto;
  padding: 0.35rem 0;
}

.tag {
  justify-self: start;
  min-width: 2.1rem;
  padding: 0.1rem 0.35rem;
  font-family: var(--font-mono);
  font-size: var(--text-base);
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
  font-size: var(--text-base);
  color: var(--ink-2);
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  animation: field-in var(--dur) var(--ease-out);
}

.inner .about { margin-left: 2.75rem; }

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

.banks { min-height: 20rem; }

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

.mcc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: 0.5rem 1.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mcc-grid li {
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  min-height: 44px;
}

.mcc-grid .bakong-id {
  flex: none;
  margin-top: 0;
  min-width: 4.5ch;
  font-size: var(--text-lg, 1.15rem);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.mcc-grid li > span { font-size: var(--text-sm); color: var(--ink-2); }
.mcc-grid .bakong-id :deep(svg) { width: 0.8rem; height: 0.8rem; opacity: 0.6; }
.mcc-intro { margin: -0.25rem 0 1rem; }
.mcc-group + .mcc-group { margin-top: 1.75rem; }

/* Each group's name stays at the top while its codes scroll under it */
.mcc-group-name {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0 0 0.5rem;
  padding: 0.5rem 0;
  font-size: var(--text-base);
  background: var(--bg);
  border-bottom: 1px solid var(--border);
}

.mcc-group-name .hint { font-weight: 400; }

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

/* Phones: name above value, so long values get the full width */
@media (max-width: 560px) {
  .source { padding: 1rem; }
  .drop { padding: 1.75rem 0.75rem; }
  .card-head { padding: 1.4rem 1rem 1.1rem; }
  .rows { padding-inline: 1rem; }
  .strip { flex-direction: column; align-items: stretch; }
  .qr-big { width: 100%; }
  .std-about, .std-seen, .std-subs { margin-left: 0; }
  .strip { gap: 0.75rem; }
  /* The tabs scroll sideways instead of squeezing */
  .tabs:first-child { width: 100%; }
  .tabs:first-child .tab {
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: 0.2rem;
    min-height: 3.25rem;
    padding: 0.35rem 0.25rem;
    font-size: var(--text-xs);
  }
  .tabs:first-child .tab .app-icon { width: 1.15rem; height: 1.15rem; }
  .standard .fields-title { flex-wrap: wrap; }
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
