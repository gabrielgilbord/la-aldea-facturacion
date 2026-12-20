<script setup lang="ts">
import { ChevronsUpDown, Star } from '@lucide/vue'
import { computed, nextTick, ref } from 'vue'
import { matches } from '@/domain/search'
import type { Client } from '@/domain/types'
import { useDataStore } from '@/stores/data'

const props = defineProps<{ selected: Client | null; fallbackName?: string; invalid?: boolean }>()
const emit = defineEmits<{ select: [client: Client]; create: [name: string] }>()
const data = useDataStore()

const open = ref(false)
const query = ref('')
const active = ref(0)

const results = computed(() =>
  data.clients.filter((client) => matches(query.value, client.name, client.taxId, client.usualReference, client.city)).slice(0, 50))
/** La última opción siempre es crear, con el texto buscado como nombre. */
const optionCount = computed(() => results.value.length + 1)
const shown = computed(() => (open.value ? query.value : props.selected?.name ?? props.fallbackName ?? ''))

function show() {
  if (open.value) return
  open.value = true
  query.value = ''
  active.value = Math.max(0, results.value.findIndex((client) => client.id === props.selected?.id))
}
function hide() {
  open.value = false
}
function choose(index: number) {
  const client = results.value[index]
  hide()
  if (client) emit('select', client)
  else emit('create', query.value.trim())
}
function move(step: number) {
  if (!open.value) return show()
  active.value = (active.value + step + optionCount.value) % optionCount.value
  void nextTick(() => document.getElementById(`cliente-opcion-${active.value}`)?.scrollIntoView({ block: 'nearest' }))
}
function onInput(event: Event) {
  open.value = true
  query.value = (event.target as HTMLInputElement).value
  active.value = 0
}
function onEnter(event: KeyboardEvent) {
  if (!open.value) return
  event.preventDefault()
  choose(active.value)
}
function onEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  hide()
}
</script>

<template>
  <div class="picker">
    <input
      id="cliente" class="input picker__input" role="combobox" name="invoice-client" autocomplete="off"
      placeholder="Busca por nombre o NIF…" aria-autocomplete="list" aria-controls="cliente-opciones" :aria-expanded="open"
      :aria-activedescendant="open ? `cliente-opcion-${active}` : undefined" :aria-invalid="invalid" :value="shown"
      @focus="show" @click="show" @blur="hide" @input="onInput" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
      @keydown.enter="onEnter" @keydown.esc="onEscape"
    />
    <ChevronsUpDown class="picker__icon" :size="16" aria-hidden="true" />
    <ul v-show="open" id="cliente-opciones" class="picker__list" role="listbox" aria-label="Clientes" @mousedown.prevent>
      <li
        v-for="(client, index) in results" :id="`cliente-opcion-${index}`" :key="client.id" role="option" class="option"
        :class="{ 'option--active': index === active }" :aria-selected="client.id === selected?.id"
        @mousemove="active = index" @click="choose(index)"
      >
        <span class="option__name">{{ client.name }}</span>
        <span class="option__meta">{{ [client.taxId, client.city].filter(Boolean).join(', ') }}</span>
        <Star v-if="client.favorite" class="option__star" :size="14" fill="currentColor" aria-label="Favorito" />
      </li>
      <li v-if="!results.length && query" class="option__none" role="presentation">Ningún cliente coincide con «{{ query }}».</li>
      <li
        :id="`cliente-opcion-${results.length}`" role="option" class="option option--create" aria-selected="false"
        :class="{ 'option--active': active === results.length }" @mousemove="active = results.length" @click="choose(results.length)"
      >Crear cliente{{ query.trim() ? ` «${query.trim()}»` : '' }}</li>
    </ul>
  </div>
</template>

<style scoped>
.picker { position: relative; }
.picker__input { padding-right: 36px; font-weight: var(--weight-medium); text-overflow: ellipsis; }
.picker__icon { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: var(--text-soft); pointer-events: none; }
.picker__list {
  position: absolute; z-index: var(--z-menu); inset: calc(100% + 4px) 0 auto; max-height: 320px; overflow: auto; overscroll-behavior: contain;
  padding: var(--s1); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-float);
}
.option { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; padding: var(--s2) var(--s3); border-radius: 4px; cursor: pointer; }
.option--active { background: var(--accent-soft); }
.option__name { font-weight: var(--weight-medium); overflow-wrap: anywhere; }
.option__meta { grid-column: 1; font-size: var(--size-sm); color: var(--text-soft); }
.option__star { grid-area: 1 / 2 / span 2; color: #7a6a00; }
.option--create { color: var(--accent); font-weight: var(--weight-medium); border-top: 1px solid var(--border); border-radius: 0 0 4px 4px; margin-top: var(--s1); min-height: 40px; }
.option__none { padding: var(--s3); color: var(--text-soft); }
</style>
