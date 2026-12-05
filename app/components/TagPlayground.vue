<script setup lang="ts">
import QRCode from 'qrcode'
import { toast } from 'vue-sonner'

// The Tags tab's playground: build a code tag by tag and see the text, the checks and the QR as you go.
// Tag 63 isn't a row: its checksum is always worked out and added last.
const props = defineProps<{ code: string }>()
const emit = defineEmits<{ open: [payload: string] }>()

interface Row { id: number, tag: string, value: string, children?: Row[] }
let nextId = 0
const row = (tag: string, value = '', children?: Row[]): Row => ({ id: nextId++, tag, value, children })

const BLANK = () => [
  row('00', '01'),
  row('01', '11'),
  row('29', '', [row('00', 'name@bank'), row('02', 'Bank name')]),
  row('52', '0000'),
  row('53', '840'),
  row('58', 'KH'),
  row('59', 'Your name'),
  row('60', 'Phnom Penh')
]
const fromCode = (text: string) => readTlv(text.trim()).fields
  .filter(f => f.tag !== '63')
  .map(f => row(f.tag, f.children ? '' : f.value, f.children?.map(c => row(c.tag, c.value))))

const rows = ref<Row[]>(props.code ? fromCode(props.code) : BLANK())
function start(how: 'code' | 'blank' | 'empty') {
  rows.value = how === 'code' ? fromCode(props.code) : how === 'blank' ? BLANK() : [row('00', '01')]
}

// Names come from the standard: the exact tag first (29, 30, 99), else the range it falls in
const stdFor = (tag: string) => EMV_TAGS.find(t => t.tag === tag) ?? EMV_TAGS.find(t => tagCovers(t.tag, tag))
const subFor = (parent: string, tag: string) => stdFor(parent)?.subs?.find(s => tagCovers(s.tag, tag))
const valueOf = (r: Row): string => r.children ? r.children.map(c => c.tag + String(c.value.length).padStart(2, '0') + c.value).join('') : r.value

// The finished text, one piece per row so a hovered row can light up its part
const pieces = computed(() => rows.value.map((r) => {
  const v = valueOf(r)
  return { id: r.id, text: r.tag + String(v.length).padStart(2, '0') + v }
}))
const payload = computed(() => withCrc(pieces.value.map(p => p.text).join('')))
const crcPiece = computed(() => payload.value.slice(-8))
const hovered = ref<number>()

const problems = computed(() => {
  const out: string[] = []
  const tags = rows.value.map(r => r.tag)
  for (const t of ['00', '52', '53', '58', '59', '60']) if (!tags.includes(t)) out.push(`Tag ${t} (${stdFor(t)?.name}) is required.`)
  if (!tags.some(t => t >= '02' && t <= '51')) out.push('No account: add one of tags 02–51 (KHQR uses 29 for a person, 30 for a shop).')
  if (tags[0] !== '00') out.push('Tag 00 has to come first.')
  for (const r of rows.value) {
    if (!/^\d\d$/.test(r.tag)) out.push(`“${r.tag}” isn’t a two-digit tag.`)
    else if (r.tag === '63') out.push('Leave out tag 63: the checksum is added for you.')
    if (tags.indexOf(r.tag) !== tags.lastIndexOf(r.tag) && tags.indexOf(r.tag) === rows.value.indexOf(r)) out.push(`Tag ${r.tag} is in twice.`)
    const v = valueOf(r)
    if (v.length > 99) out.push(`Tag ${r.tag} is ${v.length} characters; a value can be 99 at most.`)
    if (!v.length) out.push(`Tag ${r.tag} is empty.`)
    for (const c of r.children ?? []) if (!/^\d\d$/.test(c.tag)) out.push(`“${c.tag}” inside ${r.tag} isn’t a two-digit tag.`)
  }
  const get = (t: string) => rows.value.find(r => r.tag === t)?.value
  if (get('01') && !['11', '12'].includes(get('01')!)) out.push('Tag 01 is 11 (reusable) or 12 (one payment).')
  if (get('53') && !/^\d{3}$/.test(get('53')!)) out.push('Tag 53 is a three-digit currency number, like 840 or 116.')
  if (get('58') && !/^[A-Z]{2}$/.test(get('58')!)) out.push('Tag 58 is two capital letters, like KH.')
  if (get('54') && !/^\d+(\.\d+)?$/.test(get('54')!)) out.push('Tag 54 is a number, like 4.50.')
  else if (get('53') === '116' && get('54')?.includes('.')) out.push('Riel (53 = 116) has no cents: bank apps expect a whole amount in 54.')
  if ((get('59')?.length ?? 0) > 25) out.push('Tag 59 can be 25 characters at most.')
  if ((get('60')?.length ?? 0) > 15) out.push('Tag 60 can be 15 characters at most.')
  return out
})

// Add a tag: a single tag as it is, a range as its first number that isn't used yet
// Only what can still go in: a single tag that's already there, or a range with every number taken, is left out
const freeIn = (range: string) => {
  const [from = '', to = from] = range.split('–')
  for (let n = Number(from); n <= Number(to); n++) if (!rows.value.some(r => r.tag === String(n).padStart(2, '0'))) return true
  return false
}
const ADD_OPTIONS = computed(() => EMV_TAGS
  .filter(t => t.tag !== '63' && !t.name.startsWith('Reserved') && freeIn(t.tag))
  .map(t => ({ value: t.tag, label: `${t.tag} · ${t.name}` })))
function addTag(pick: string | number) {
  const range = String(pick)
  if (!range) return
  const [from = '', to = from] = range.split('–')
  let n = Number(from)
  while (n <= Number(to) && rows.value.some(r => r.tag === String(n).padStart(2, '0'))) n++
  if (n > Number(to)) {
    toast.error(`Every tag in ${range} is in use`)
    return
  }
  const tag = String(n).padStart(2, '0')
  const std = stdFor(tag)
  rows.value.push(row(tag, '', isTemplate(tag) || std?.subs ? [row(std?.subs?.[0]?.tag.slice(0, 2) ?? '00')] : undefined))
  rows.value.sort((a, b) => a.tag.localeCompare(b.tag))
}
function addSub(r: Row) {
  const used = new Set(r.children!.map(c => c.tag))
  let n = 0
  while (used.has(String(n).padStart(2, '0'))) n++
  r.children!.push(row(String(n).padStart(2, '0')))
}

const qr = computed(() => {
  try {
    const { size, data } = QRCode.create(payload.value, { errorCorrectionLevel: 'M' }).modules
    let path = ''
    for (let i = 0; i < size * size; i++) if (data[i]) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`
    return { size, path }
  } catch {
    return undefined
  }
})

async function copyCode() {
  try {
    await navigator.clipboard.writeText(payload.value)
    toast.success('Code text copied')
  } catch {
    toast.error('Could not copy', { description: 'Your browser blocked clipboard access.' })
  }
}
</script>

<template>
  <section class="panel playground" aria-labelledby="playground-title">
    <div class="pg-head">
      <h2 id="playground-title">Playground</h2>
      <div class="pg-start" role="group" aria-label="Start from">
        <button v-if="code" type="button" class="btn btn-quiet btn-sm" @click="start('code')"><AppIcon name="scan-line" />This code</button>
        <button type="button" class="btn btn-quiet btn-sm" @click="start('blank')"><AppIcon name="file-plus" />Blank KHQR</button>
        <button type="button" class="btn btn-quiet btn-sm" @click="start('empty')"><AppIcon name="eraser" />Empty</button>
      </div>
    </div>
    <p class="hint">Change a value, add or remove a tag, and watch the code rebuild: each tag’s length and the checksum are worked out for you.</p>

    <ol class="pg-rows">
      <li v-for="(r, i) in rows" :key="r.id" class="pg-row" :class="{ lit: hovered === r.id }" @mouseenter="hovered = r.id" @mouseleave="hovered = undefined" @focusin="hovered = r.id" @focusout="hovered = undefined">
        <div class="pg-line">
          <input v-model="r.tag" class="input pg-tag" maxlength="2" inputmode="numeric" :aria-label="`Tag ${i + 1}`">
          <span class="pg-name">
            {{ stdFor(r.tag)?.name ?? 'Unknown tag' }}
            <small>{{ String(valueOf(r).length).padStart(2, '0') }} long</small>
          </span>
          <input v-if="!r.children" v-model="r.value" class="input pg-value" :aria-label="`Tag ${r.tag} value`" spellcheck="false">
          <span v-else class="pg-value hint">{{ r.children.length }} inside</span>
          <button type="button" class="pg-remove" :aria-label="`Remove tag ${r.tag}`" title="Remove" @click="rows.splice(i, 1)"><AppIcon name="x" /></button>
        </div>
        <ol v-if="r.children" class="pg-subs">
          <li v-for="(c, j) in r.children" :key="c.id" class="pg-line">
            <input v-model="c.tag" class="input pg-tag" maxlength="2" inputmode="numeric" :aria-label="`Tag ${r.tag} sub-tag ${j + 1}`">
            <span class="pg-name">{{ subFor(r.tag, c.tag)?.name ?? 'Field' }}<small>{{ String(c.value.length).padStart(2, '0') }} long</small></span>
            <input v-model="c.value" class="input pg-value" :aria-label="`Tag ${r.tag}.${c.tag} value`" spellcheck="false">
            <button type="button" class="pg-remove" :aria-label="`Remove ${r.tag}.${c.tag}`" title="Remove" @click="r.children.splice(j, 1)"><AppIcon name="x" /></button>
          </li>
          <li><button type="button" class="btn btn-quiet btn-sm" @click="addSub(r)"><AppIcon name="plus" />Sub-tag</button></li>
        </ol>
      </li>
    </ol>

    <div class="pg-add">
      <AppSelect model-value="" :options="ADD_OPTIONS" searchable placeholder="Add a tag…" aria-label="Add a tag" @update:model-value="addTag" />
    </div>

    <div class="pg-out">
      <div class="pg-text">
        <span class="field-head">The code</span>
        <!-- Each tag's piece of the text, the hovered row's lit up -->
        <p class="pg-payload"><span v-for="(p, k) in pieces" :key="p.id" :class="{ lit: hovered === p.id, alt: k % 2 }">{{ p.text }}</span><span class="crc" title="Tag 63, the checksum">{{ crcPiece }}</span></p>
        <ul v-if="problems.length" class="pg-problems" role="status">
          <li v-for="m in problems" :key="m"><AppIcon name="alert-triangle" />{{ m }}</li>
        </ul>
        <p v-else class="pg-ok" role="status"><AppIcon name="shield-check" />Follows the standard. Checksum {{ crcPiece.slice(4) }}.</p>
        <div class="pg-actions">
          <button type="button" class="btn btn-quiet btn-sm" @click="copyCode"><AppIcon name="copy" />Copy</button>
          <button type="button" class="btn btn-sm" @click="emit('open', payload)"><AppIcon name="scan-line" />Open in Read</button>
        </div>
      </div>
      <svg v-if="qr" class="pg-qr" :viewBox="`-2 -2 ${qr.size + 4} ${qr.size + 4}`" role="img" aria-label="This code as a QR image" shape-rendering="crispEdges">
        <rect x="-2" y="-2" :width="qr.size + 4" :height="qr.size + 4" fill="#fff" />
        <path :d="qr.path" fill="#000" />
      </svg>
    </div>
  </section>
</template>

<style scoped>
.playground {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  padding: 1.2rem;
}

.pg-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.pg-head h2 { margin: 0; font-size: var(--text-lg, 1.15rem); }
.pg-start { display: flex; flex-wrap: wrap; gap: 0.25rem; }
.playground > .hint { margin: -0.35rem 0 0; font-size: var(--text-sm); color: var(--ink-3); }

.pg-rows,
.pg-subs {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.pg-row {
  padding: 0.3rem;
  border-radius: var(--radius-sm);
  transition: background-color var(--dur-fast);
}

.pg-row.lit { background: color-mix(in oklab, var(--accent) 7%, transparent); }

.pg-line {
  display: grid;
  grid-template-columns: 3.25rem minmax(8rem, 13rem) minmax(0, 1fr) 2.25rem;
  align-items: center;
  gap: 0.5rem;
}

.pg-subs {
  margin: 0.35rem 0 0.2rem 1.6rem;
  padding-left: 0.75rem;
  border-left: 2px solid var(--border);
}

.pg-tag {
  padding-inline: 0.4rem;
  font-family: var(--font-mono);
  font-weight: 700;
  text-align: center;
}

.pg-name {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.25;
}

.pg-name small { font-weight: 400; color: var(--ink-3); font-size: var(--text-xs); }
.pg-value { font-family: var(--font-mono); min-width: 0; }
span.pg-value { font-family: inherit; }

.pg-remove {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  color: var(--ink-3);
  background: none;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.pg-remove:hover { color: var(--bad-ink); border-color: var(--border); }
.pg-remove:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.pg-add { max-width: 22rem; }

.pg-out {
  display: flex;
  align-items: flex-start;
  gap: 1.25rem;
  padding-top: 1rem;
  border-top: 1px dashed var(--border);
}

.pg-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.pg-payload {
  margin: 0;
  padding: 0.6rem 0.75rem;
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: 1.6;
  word-break: break-all;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.pg-payload .alt { color: var(--ink-2); background: color-mix(in oklab, var(--ink) 5%, transparent); }
.pg-payload .lit { color: var(--ink); background: color-mix(in oklab, var(--accent) 28%, transparent); border-radius: 3px; }
.pg-payload .crc { color: var(--good-ink); font-weight: 700; }

.pg-problems {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--warn-ink);
}

.pg-problems li,
.pg-ok { display: flex; align-items: flex-start; gap: 0.4rem; }
.pg-problems .app-icon,
.pg-ok .app-icon { flex: none; margin-top: 0.2em; }
.pg-ok { margin: 0; font-size: var(--text-sm); font-weight: 600; color: var(--good-ink); }
.pg-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }

.pg-qr {
  flex: none;
  width: 9rem;
  height: auto;
  border-radius: var(--radius-sm);
  box-shadow: 0 0 0 1px var(--border);
}

@media (max-width: 560px) {
  .playground { padding: 1rem; }
  .pg-line { grid-template-columns: 3rem minmax(0, 1fr) 2.25rem; }
  .pg-line .pg-value { grid-column: 1 / -1; }
  .pg-line span.pg-value { display: none; }
  .pg-line .pg-remove { grid-row: 1; grid-column: 3; }
  .pg-subs { margin-left: 0.5rem; }
  .pg-out { flex-direction: column-reverse; align-items: center; }
  .pg-text { width: 100%; }
}
</style>
