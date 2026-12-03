<script setup lang="ts" generic="T extends string | number">
// Dropdown in the app's own style, replacing the browser's <select>.
// Keyboard: arrows move, Enter or Space picks, Esc closes, typing a letter jumps to it.
// Long lists (more than SEARCH_FROM options, or `searchable`) get a search box at the top (CHECKLIST.md #13).
export interface SelectOption<V> { value: V, label: string }

const props = defineProps<{ options: readonly Readonly<SelectOption<T>>[], ariaLabel?: string, placeholder?: string, searchable?: boolean }>()
const SEARCH_FROM = 10
const model = defineModel<T>({ required: true })
defineOptions({ inheritAttrs: false })

const uid = useId()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLDivElement>()
const list = ref<HTMLUListElement>()
const filterInput = ref<HTMLInputElement>()
const { open, placement, show, hide } = useAnchoredPopover(trigger, panel, { matchWidth: true })
const active = ref(0)
const { play } = useSound()

const withSearch = computed(() => props.searchable || props.options.length > SEARCH_FROM)
const filter = ref('')
// What the list shows: every option, or the ones matching the search box
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return props.options.filter(o => !q || o.label.toLowerCase().includes(q))
})
watch(filter, () => (active.value = 0))

const selectedIndex = computed(() => props.options.findIndex(o => o.value === model.value))
const label = computed(() => props.options[selectedIndex.value]?.label ?? props.placeholder ?? '')

function openList() {
  filter.value = ''
  active.value = Math.max(0, selectedIndex.value)
  show()
  play('open')
  nextTick(() => {
    if (withSearch.value) filterInput.value?.focus({ preventScroll: true })
    else list.value?.focus({ preventScroll: true })
    scrollActive()
  })
}

function close(refocus = true) {
  hide({ refocus })
}

function pick(i: number) {
  const option = shown.value[i]
  if (!option) return
  if (option.value !== model.value) {
    model.value = option.value
    play('select')
  }
  close()
}

function scrollActive() {
  list.value?.querySelector<HTMLElement>(`[data-i="${active.value}"]`)?.scrollIntoView({ block: 'nearest' })
}

function move(to: number) {
  active.value = Math.min(shown.value.length - 1, Math.max(0, to))
  nextTick(scrollActive)
}

function onTriggerKey(e: KeyboardEvent) {
  if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
    e.preventDefault()
    openList()
  }
}

let typed = ''
let typedTimer: ReturnType<typeof setTimeout> | undefined

function onListKey(e: KeyboardEvent) {
  const keys: Record<string, () => void> = {
    ArrowDown: () => move(active.value + 1),
    ArrowUp: () => move(active.value - 1),
    Home: () => move(0),
    End: () => move(shown.value.length - 1),
    PageDown: () => move(active.value + 6),
    PageUp: () => move(active.value - 6),
    Enter: () => pick(active.value),
    // In the search box a space is part of what's typed
    ...(withSearch.value ? {} : { ' ': () => pick(active.value) }),
    // Inside a popup, Esc closes only this list, not the popup too
    Escape: () => close()
  }
  const action = keys[e.key]
  if (action) {
    e.preventDefault()
    e.stopPropagation()
    action()
    return
  }
  if (e.key === 'Tab') {
    close(false)
    return
  }
  // Type-ahead: jump to the first option starting with what was typed (the search box filters instead)
  if (!withSearch.value && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
    clearTimeout(typedTimer)
    typed += e.key.toLowerCase()
    typedTimer = setTimeout(() => (typed = ''), 600)
    const i = props.options.findIndex(o => o.label.toLowerCase().startsWith(typed))
    if (i !== -1) move(i)
  }
}
</script>

<template>
  <div class="app-select" v-bind="$attrs">
    <button
      ref="trigger"
      type="button"
      class="input trigger"
      :class="{ open, empty: selectedIndex === -1 }"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="`${uid}-list`"
      :aria-label="ariaLabel ? `${ariaLabel}: ${label}` : undefined"
      @click="open ? close() : openList()"
      @keydown="onTriggerKey"
    >
      <span class="value">{{ label }}</span>
      <AppIcon class="chevron" name="chevron-down" />
    </button>

    <div
      ref="panel"
      popover="manual"
      class="menu"
      :class="[`from-${placement}`, { 'is-open': open, 'has-search': withSearch }]"
    >
      <!-- Phones only, where the list fills the screen: what it's for, and a way out -->
      <div class="sheet-head">
        <strong>{{ ariaLabel ?? placeholder ?? 'Choose one' }}</strong>
        <button type="button" class="sheet-close" aria-label="Close" @click="close()">
          <AppIcon name="x" />
        </button>
      </div>
      <input
        v-if="withSearch"
        ref="filterInput"
        v-model="filter"
        class="filter"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="`${uid}-list`"
        :aria-activedescendant="shown.length ? `${uid}-opt-${active}` : undefined"
        :aria-label="`Search ${ariaLabel ?? 'options'}`"
        placeholder="Search…"
        autocomplete="off"
        spellcheck="false"
        @keydown="onListKey"
      >
      <ul
        :id="`${uid}-list`"
        ref="list"
        class="options scroll-fade"
        role="listbox"
        tabindex="-1"
        :aria-label="ariaLabel"
        :aria-activedescendant="withSearch ? undefined : `${uid}-opt-${active}`"
        @keydown="onListKey"
      >
        <li
          v-for="(o, i) in shown"
          :id="`${uid}-opt-${i}`"
          :key="String(o.value)"
          :data-i="i"
          role="option"
          :aria-selected="o.value === model"
          :class="{ active: i === active }"
          @pointermove="active = i"
          @click.prevent="pick(i)"
        ><!-- .prevent: inside a <label>, the click would also be passed on to the trigger and reopen the list -->
          <span>{{ o.label }}</span>
          <AppIcon v-if="o.value === model" class="check" name="check" />
        </li>
        <li v-if="!shown.length" class="no-match" role="presentation">Nothing matches “{{ filter }}”</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.app-select {
  position: relative;
  min-width: 0;
}

.trigger {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  text-align: left;
  cursor: pointer;
}

.trigger.open {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 22%, transparent);
}

.value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty .value {
  color: var(--ink-3);
}

.chevron {
  flex: none;
  width: 1.1rem;
  height: 1.1rem;
  fill: none;
  stroke: var(--ink-2);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: rotate var(--dur) cubic-bezier(0.2, 0, 0, 1);
}

.open .chevron {
  rotate: 180deg;
}

/* ---------- The list ---------- */
.menu {
  position: fixed;
  inset: auto;
  margin: 0;
  max-height: min(18rem, 60dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0.35rem;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: 0 18px 40px -12px rgb(var(--shadow) / 0.35), 0 2px 6px rgb(var(--shadow) / 0.08);
  outline: none;
}

.menu.has-search {
  display: none;
  flex-direction: column;
  overflow: hidden;
  max-height: min(21rem, 60dvh);
}

.menu.has-search:popover-open {
  display: flex;
}

.filter {
  flex: none;
  min-height: 2.5rem;
  margin-bottom: 0.3rem;
  padding: 0 0.7rem;
  font: inherit;
  font-size: var(--text-md);
  color: var(--ink);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  outline: none;
}

.filter:focus {
  border-color: var(--accent);
}

.options {
  margin: 0;
  padding: 0;
  list-style: none;
  outline: none;
}

.has-search .options {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.no-match {
  justify-content: center;
  color: var(--ink-3);
  cursor: default;
}

.menu.is-open {
  animation: menu-in 0.16s cubic-bezier(0.2, 0, 0, 1);
}

.menu.from-above.is-open {
  animation-name: menu-in-above;
}

li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.55rem 0.7rem;
  font-size: var(--text-base);
  border-radius: var(--radius-sm);
  white-space: nowrap;
  cursor: pointer;
}

/* The list takes the app's colour: the chosen option is lightly tinted with it, and the one under the
   pointer or keyboard a little more. Light enough that the text keeps full contrast in both themes */
li[aria-selected='true'] {
  font-weight: 600;
  color: var(--ink);
  background: color-mix(in oklab, var(--accent) 10%, var(--surface));
}

li.active {
  background: color-mix(in oklab, var(--accent) 18%, var(--surface));
}

.check {
  flex: none;
  width: 1rem;
  height: 1rem;
  fill: none;
  stroke: var(--accent);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@keyframes menu-in {
  from { opacity: 0; translate: 0 -4px; scale: 0.98; }
}

@keyframes menu-in-above {
  from { opacity: 0; translate: 0 4px; scale: 0.98; }
}

.sheet-head { display: none; }

/* Phones: the list fills the screen, with big rows; inline position and size from the popover are overridden */
@media (max-width: 560px) {
  .menu:popover-open {
    display: flex;
    flex-direction: column;
    inset: 0 !important;
    width: auto !important;
    min-width: 0 !important;
    max-width: none;
    height: 100dvh;
    max-height: none !important;
    padding: 0 0.75rem max(0.75rem, env(safe-area-inset-bottom));
    border: 0;
    border-radius: 0;
    box-shadow: none;
    overflow: hidden;
  }

  .menu.is-open,
  .menu.from-above.is-open { animation: sheet-in 0.24s cubic-bezier(0.2, 0, 0, 1); }

  .sheet-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: max(0.5rem, env(safe-area-inset-top)) 0 0.5rem 0.25rem;
    font-size: var(--text-lg, 1.1rem);
  }

  .sheet-close {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    padding: 0;
    font-size: 1.25rem;
    color: var(--ink-2);
    background: var(--surface-2);
    border: 0;
    border-radius: 999px;
    cursor: pointer;
  }

  .filter { min-height: 3rem; margin-bottom: 0.5rem; }

  .options {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  li {
    min-height: 3rem;
    padding: 0.65rem 0.75rem;
    font-size: var(--text-md, 1rem);
    white-space: normal;
  }
}

@keyframes sheet-in {
  from { translate: 0 6%; opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .menu.is-open,
  .menu.from-above.is-open { animation: none; }
  .chevron { transition: none; }
}
</style>
