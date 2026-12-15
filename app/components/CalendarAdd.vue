<script setup lang="ts">
// "Add to calendar" for a countdown: open it in Google Calendar, or download an .ics file that
// Apple Calendar, Outlook and most phones open directly. A date with no time becomes an all-day event;
// with a time it's a one-hour event at that time, in whatever time zone the calendar is set to.
// `repeat` makes it a repeating event (subscriptions that renew every day, week, month, 3 months or year,
// or every `every` days).
import type { Cycle } from '~/utils/renewals'

const props = defineProps<{ title: string, date: string, time?: string, details?: string, label?: string, repeat?: Cycle, every?: number }>()

const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLDivElement>()
const { open, placement, show, hide } = useAnchoredPopover(trigger, menu)
const { play } = useSound()

const pad = (n: number) => String(n).padStart(2, '0')
const compact = (d: Date, withTime: boolean) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${withTime ? `T${pad(d.getHours())}${pad(d.getMinutes())}00` : ''}`

// Start and end in calendar format: all-day events end the next day (exclusive), timed ones an hour later
const range = computed(() => {
  const timed = !!props.time
  const start = new Date(`${props.date}T${props.time || '00:00'}`)
  const end = new Date(start)
  if (timed) end.setHours(end.getHours() + 1)
  else end.setDate(end.getDate() + 1)
  return { start: compact(start, timed), end: compact(end, timed), timed }
})

// The repeat rule. Billing on the 29th–31st falls on the month's last day in shorter months
// (31 Jan → 28 Feb), so those use "the latest of these days that exists" rather than skipping the month.
const rrule = computed(() => {
  if (!props.repeat) return ''
  const [, m, d] = props.date.split('-').map(Number) as [number, number, number]
  if (props.repeat === 'once') return ''
  if (props.repeat === 'weekly') return 'RRULE:FREQ=WEEKLY'
  if (props.repeat === 'daily') return 'RRULE:FREQ=DAILY'
  if (props.repeat === 'custom') return `RRULE:FREQ=DAILY;INTERVAL=${Math.max(1, props.every ?? 1)}`
  if (props.repeat === 'yearly') {
    return m === 2 && d === 29 ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1' : 'RRULE:FREQ=YEARLY'
  }
  const base = props.repeat === 'monthly' ? 'RRULE:FREQ=MONTHLY' : props.repeat === 'halfyearly' ? 'RRULE:FREQ=MONTHLY;INTERVAL=6' : 'RRULE:FREQ=MONTHLY;INTERVAL=3'
  if (d <= 28) return base
  const days = Array.from({ length: d - 27 }, (_, i) => 28 + i).join(',')
  return `${base};BYMONTHDAY=${days};BYSETPOS=-1`
})

const googleUrl = computed(() => {
  const url = new URL('https://calendar.google.com/calendar/render')
  url.searchParams.set('action', 'TEMPLATE')
  url.searchParams.set('text', props.title)
  url.searchParams.set('dates', `${range.value.start}/${range.value.end}`)
  if (props.details) url.searchParams.set('details', props.details)
  if (rrule.value) url.searchParams.set('recur', rrule.value)
  return url.toString()
})

// Text in .ics files escapes commas, semicolons and backslashes, and folds newlines
const icsText = (s: string) => s.replace(/[\\,;]/g, m => `\\${m}`).replace(/\n/g, '\\n')

function downloadIcs() {
  const { start, end, timed } = range.value
  const stamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ousa’s Apps//Countdown//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@ousa-apps`,
    `DTSTAMP:${stamp}`,
    timed ? `DTSTART:${start}` : `DTSTART;VALUE=DATE:${start}`,
    timed ? `DTEND:${end}` : `DTEND;VALUE=DATE:${end}`,
    ...(rrule.value ? [rrule.value] : []),
    `SUMMARY:${icsText(props.title)}`,
    ...(props.details ? [`DESCRIPTION:${icsText(props.details)}`] : []),
    // A reminder the day before
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(props.title)}`,
    'TRIGGER:-P1D',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }))
  a.download = `${props.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'event'}.ics`
  a.click()
  URL.revokeObjectURL(a.href)
  play('copy')
  hide()
}

function toggle() {
  if (open.value) return hide()
  show()
  play('open')
  nextTick(() => menu.value?.querySelector<HTMLElement>('a, button')?.focus())
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    hide({ refocus: true })
  }
}
</script>

<template>
  <span class="calendar-add">
    <button ref="trigger" type="button" class="trigger" :aria-expanded="open" aria-haspopup="menu" @click="toggle">
      <AppIcon name="calendar-plus" />
      {{ label ?? 'Add to calendar' }}
    </button>
    <div ref="menu" popover="manual" class="menu" :class="[`from-${placement}`, { 'is-open': open }]" role="menu" @keydown="onKey">
      <a :href="googleUrl" target="_blank" rel="noopener" role="menuitem" @click="hide()">
        <span class="icon google" aria-hidden="true">G</span>
        <span>Google Calendar<small>Opens in a new tab</small></span>
      </a>
      <button type="button" role="menuitem" @click="downloadIcs">
        <span class="icon" aria-hidden="true"><AnimatedIcon name="download" /></span>
        <span>Apple, Outlook or phone<small>Downloads an .ics file</small></span>
      </button>
    </div>
  </span>
</template>

<style scoped>
.calendar-add {
  display: inline-flex;
}

.trigger {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0;
  font: inherit;
  font-size: var(--text-sm);
  color: inherit;
  background: none;
  border: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.trigger svg {
  width: 1rem;
  height: 1rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.menu {
  position: fixed;
  inset: auto;
  margin: 0;
  width: 16rem;
  padding: 0.35rem;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: 0 18px 40px -12px rgb(var(--shadow) / 0.35), 0 2px 6px rgb(var(--shadow) / 0.08);
}

.menu.is-open {
  animation: menu-in 0.16s cubic-bezier(0.2, 0, 0, 1);
}

.menu a,
.menu button {
  width: 100%;
  padding: 0.55rem 0.6rem;
  display: flex;
  align-items: center;
  gap: 0.65rem;
  font: inherit;
  font-size: var(--text-base);
  font-weight: 600;
  text-align: left;
  color: var(--ink);
  text-decoration: none;
  background: none;
  border: 0;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.menu a:hover,
.menu button:hover,
.menu a:focus-visible,
.menu button:focus-visible {
  background: var(--surface-2);
  outline: none;
}

.menu small {
  display: block;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--ink-3);
}

.icon {
  flex: none;
  width: 2rem;
  height: 2rem;
  display: grid;
  place-items: center;
  font-weight: 800;
  color: var(--ink-2);
  background: var(--surface-2);
  border-radius: var(--radius-sm);
}

.icon.google {
  color: #fff;
  background: #4285f4;
}

.icon svg {
  width: 1.05rem;
  height: 1.05rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@keyframes menu-in {
  from { opacity: 0; translate: 0 -4px; scale: 0.98; }
}

@media (prefers-reduced-motion: reduce) {
  .menu.is-open { animation: none; }
}
</style>
