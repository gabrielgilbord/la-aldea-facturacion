<script setup lang="ts">
import { ArrowDown, ArrowUp, EllipsisVertical } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useInvoiceActions } from '@/composables/useInvoiceActions'
import { formatEuro } from '@/domain/money'
import { formatDate } from '@/domain/periods'
import { computeTotals } from '@/domain/totals'
import type { Invoice } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import AppMenu from './AppMenu.vue'
import StatusTag from './StatusTag.vue'

export type SortKey = 'numero' | 'fecha' | 'importe'
const props = defineProps<{ invoices: Invoice[]; caption: string; selectable?: boolean; sort?: { key: SortKey; desc: boolean } }>()
const emit = defineEmits<{ sort: [key: SortKey] }>()
const selected = defineModel<Set<string>>('selected', { default: () => new Set() })

const PAGE_SIZE = 100
const data = useDataStore()
const { itemsFor } = useInvoiceActions()
const limit = ref(PAGE_SIZE)
watch(() => props.invoices, () => { limit.value = PAGE_SIZE })

const rows = computed(() => props.invoices.slice(0, limit.value).map((invoice) => ({
  invoice,
  client: data.clientOf(invoice)?.name || 'Sin cliente',
  concept: [...new Set([invoice.concept, ...invoice.sections.map((section) => section.center)].map((text) => text.trim()).filter(Boolean))].join(', ') || invoice.reference,
  total: computeTotals(invoice).total,
  to: invoice.status === 'draft' ? { name: 'invoice-edit', params: { id: invoice.id } } : { name: 'invoice', params: { id: invoice.id } },
})))
const allSelected = computed(() => props.invoices.length > 0 && props.invoices.every((invoice) => selected.value.has(invoice.id)))
const someSelected = computed(() => !allSelected.value && props.invoices.some((invoice) => selected.value.has(invoice.id)))

let anchor = -1
/** Con Mayúsculas se marca el tramo entre la última casilla pulsada y esta. */
function toggle(index: number, event: MouseEvent) {
  const next = new Set(selected.value)
  const checked = (event.target as HTMLInputElement).checked
  const from = event.shiftKey && anchor >= 0 ? Math.min(anchor, index) : index
  const to = event.shiftKey && anchor >= 0 ? Math.max(anchor, index) : index
  for (const { invoice } of rows.value.slice(from, to + 1)) {
    if (checked) next.add(invoice.id)
    else next.delete(invoice.id)
  }
  anchor = index
  selected.value = next
}
const toggleAll = () => { selected.value = allSelected.value ? new Set() : new Set(props.invoices.map((invoice) => invoice.id)) }
const ariaSort = (key: SortKey) => (props.sort?.key === key ? (props.sort.desc ? 'descending' : 'ascending') : undefined)
</script>

<template>
  <div class="wrap">
    <table class="table">
      <caption class="visually-hidden">{{ caption }}</caption>
      <thead><tr>
        <th v-if="selectable" scope="col" class="c-check"><label class="hit">
          <input type="checkbox" class="checkbox" name="select-all" aria-label="Seleccionar todas" :checked="allSelected" :indeterminate="someSelected" @change="toggleAll" />
        </label></th>
        <template v-for="column in ([['numero', 'Número'], ['fecha', 'Fecha']] as const)" :key="column[0]">
          <th scope="col" :aria-sort="ariaSort(column[0])">
            <button v-if="sort" type="button" class="sort" @click="emit('sort', column[0])">{{ column[1] }}<component :is="sort.desc ? ArrowDown : ArrowUp" v-if="sort.key === column[0]" :size="14" aria-hidden="true" /></button>
            <template v-else>{{ column[1] }}</template>
          </th>
        </template>
        <th scope="col">Cliente</th><th scope="col">Concepto</th><th scope="col">Estado</th>
        <th scope="col" class="c-total" :aria-sort="ariaSort('importe')">
          <button v-if="sort" type="button" class="sort" @click="emit('sort', 'importe')"><component :is="sort.desc ? ArrowDown : ArrowUp" v-if="sort.key === 'importe'" :size="14" aria-hidden="true" />Total</button>
          <template v-else>Total</template>
        </th>
        <th scope="col" class="c-menu"><span class="visually-hidden">Acciones</span></th>
      </tr></thead>
      <tbody>
        <tr v-for="(row, index) in rows" :key="row.invoice.id" :class="{ 'is-selected': selectable && selected.has(row.invoice.id) }">
          <td v-if="selectable" class="c-check"><label class="hit">
            <input type="checkbox" class="checkbox" name="select" :aria-label="`Seleccionar la factura ${row.invoice.number || 'sin número'}`" :checked="selected.has(row.invoice.id)" @click="toggle(index, $event)" />
          </label></td>
          <td class="c-number"><RouterLink class="num" :to="row.to" translate="no">{{ row.invoice.number || 'Sin número' }}</RouterLink></td>
          <td class="c-date num">{{ formatDate(row.invoice.date) }}</td>
          <td class="c-client">{{ row.client }}</td>
          <td class="c-concept soft">{{ row.concept }}</td>
          <td class="c-status"><StatusTag :invoice="row.invoice" /></td>
          <td class="c-total num">{{ formatEuro(row.total) }}</td>
          <td class="c-menu"><AppMenu icon :items="itemsFor(row.invoice)" :label="`Acciones de la factura ${row.invoice.number || 'sin número'}`" :up="rows.length > 4 && index > rows.length - 4"><EllipsisVertical :size="18" aria-hidden="true" /></AppMenu></td>
        </tr>
      </tbody>
    </table>
    <button v-if="invoices.length > limit" type="button" class="btn btn--quiet more" @click="limit += PAGE_SIZE">Mostrar más ({{ invoices.length - limit }} restantes)</button>
  </div>
</template>

<style scoped>
.wrap { container-type: inline-size; }
th { padding: var(--s2) var(--s3); text-align: left; font-size: var(--size-sm); font-weight: var(--weight-medium); color: var(--text-soft); border-bottom: 1px solid var(--border); white-space: nowrap; }
td { padding: var(--s1) var(--s3); height: 48px; border-bottom: 1px solid var(--border); }
tbody tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: var(--surface-soft); }
tbody tr.is-selected { background: var(--pending-soft); }
.sort { display: inline-flex; align-items: center; gap: var(--s1); padding: 0; min-height: 28px; border: 0; background: none; font-weight: inherit; color: inherit; }
.sort:hover { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
.hit { display: inline-grid; place-items: center; width: 36px; height: 36px; margin: 0 -9px; cursor: pointer; }
.c-check { width: 44px; }
.c-number a { display: inline-block; padding: var(--s1) 0; color: var(--text); font-weight: var(--weight-bold); font-stretch: 108%; text-decoration: none; }
.c-number a:hover { color: var(--accent); text-decoration: underline; }
.c-client, .c-concept { overflow-wrap: anywhere; }
.c-total { text-align: right; }
td.c-total { font-weight: var(--weight-medium); }
.c-menu { width: 48px; padding-left: 0; text-align: right; }
.more { margin: var(--s3); }
@container (max-width: 680px) {
  .table, tbody { display: block; }
  thead { display: none; }
  tr { display: grid; grid-template-columns: minmax(0, 1fr) auto 44px; gap: 0 var(--s2); padding: var(--s3) 0 var(--s3) var(--s4); border-bottom: 1px solid var(--border); }
  tr:has(.c-check) { grid-template-columns: 34px minmax(0, 1fr) auto 44px; padding-left: var(--s3); }
  tbody tr:last-child { border-bottom: 0; }
  td { display: block; width: auto; height: auto; padding: 0; border: 0; }
  .c-check { grid-row: 1 / span 4; grid-column: 1; }
  .c-number { grid-row: 1; grid-column: -4; }
  .c-client { grid-row: 2; grid-column: -4 / -2; }
  .c-concept { grid-row: 3; grid-column: -4 / -2; font-size: var(--size-sm); }
  .c-date { grid-row: 4; grid-column: -4; font-size: var(--size-sm); }
  .c-status { grid-row: 4; grid-column: -3; }
  .c-total { grid-row: 1; grid-column: -3; }
  .c-menu { grid-row: 1 / span 4; grid-column: -2; }
}
</style>
