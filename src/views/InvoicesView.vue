<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InvoiceTable, { type SortKey } from '@/components/InvoiceTable.vue'
import RectifyDialog from '@/components/RectifyDialog.vue'
import SummaryStrip from '@/components/SummaryStrip.vue'
import { useDocuments } from '@/composables/useDocuments'
import { useInvoiceActions } from '@/composables/useInvoiceActions'
import { formatEuro } from '@/domain/money'
import { groupByPeriod, monthName, monthOf, yearOf } from '@/domain/periods'
import { matches } from '@/domain/search'
import { rankClients, sumTotals } from '@/domain/stats'
import { allLines, computeTotals } from '@/domain/totals'
import type { Invoice } from '@/domain/types'
import { useDataStore } from '@/stores/data'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const { progress, downloadZip, cancelZip } = useDocuments()
const { issueMany } = useInvoiceActions()

// Período, búsqueda, filtro y orden viven en la dirección: se puede volver atrás o guardar el enlace.
const year = computed(() => Number(route.params.year) || null)
const month = computed(() => Number(route.params.month) || null)
const setQuery = (changes: Record<string, string | undefined>) =>
  void router.replace({ query: { ...route.query, ...changes } })
const query = computed({
  get: () => String(route.query.q ?? ''),
  set: (value) => setQuery({ q: value || undefined }),
})
const status = computed({
  get: () => String(route.query.estado ?? ''),
  set: (value) => setQuery({ estado: value || undefined }),
})
const sort = computed(() => {
  const [key = '', direction] = String(route.query.orden ?? 'fecha-desc').split('-')
  const known = (['numero', 'fecha', 'importe'] as const).find((item) => item === key)
  return { key: known ?? 'fecha', desc: direction !== 'asc' }
})
const toggleSort = (key: SortKey) =>
  setQuery({ orden: `${key}-${sort.value.key === key && sort.value.desc ? 'asc' : 'desc'}` })

const title = computed(() => {
  if (year.value && month.value) return `${monthName(month.value)} de ${year.value}`
  return year.value ? `Facturas de ${year.value}` : 'Todas las facturas'
})
const inPeriod = computed(() => data.invoices.filter((invoice) =>
  (!year.value || yearOf(invoice.date) === year.value) && (!month.value || monthOf(invoice.date) === month.value)))

const filter = (list: Invoice[]) => list.filter((invoice) => {
  const rectified = data.rectifiedBy.has(invoice.id)
  if (status.value === 'borrador' && invoice.status !== 'draft') return false
  if (status.value === 'finalizada' && (invoice.status !== 'issued' || rectified)) return false
  if (status.value === 'rectificada' && !rectified) return false
  return matches(
    query.value, invoice.number, data.clientOf(invoice)?.name ?? '', invoice.concept, invoice.reference,
    ...invoice.sections.map((section) => section.center), ...allLines(invoice).map((line) => line.ref),
  )
})
const visible = computed(() => {
  const { key, desc } = sort.value
  const totals = new Map(key === 'importe' ? inPeriod.value.map((item) => [item.id, computeTotals(item).total]) : [])
  return filter(inPeriod.value).sort((a, b) => {
    const main = key === 'importe' ? totals.get(a.id)! - totals.get(b.id)!
      : key === 'fecha' ? a.date.localeCompare(b.date) : 0
    return (main || a.number.localeCompare(b.number, 'es', { numeric: true })) * (desc ? -1 : 1)
  })
})
const elsewhere = computed(() =>
  (year.value && !visible.value.length && query.value ? filter(data.invoices).length : 0))
const issuedTotal = computed(() => visible.value
  .filter((invoice) => invoice.status === 'issued')
  .reduce((sum, invoice) => sum + computeTotals(invoice).total, 0))

/** Resumen de lo que se está viendo: cambia con el período, la búsqueda y el estado. */
const summary = computed(() => {
  const issued = visible.value.filter((invoice) => invoice.status === 'issued')
  const drafts = visible.value.filter((invoice) => invoice.status === 'draft')
  const top = rankClients(issued, (invoice) => invoice.client?.name || 'Sin cliente')[0]
  return [
    { label: 'Facturado', value: formatEuro(issuedTotal.value), note: `${issued.length} ${issued.length === 1 ? 'finalizada' : 'finalizadas'}` },
    { label: 'En borradores', value: formatEuro(sumTotals(drafts)), note: `${drafts.length} por finalizar` },
    { label: 'Albaranes', value: String(visible.value.reduce((sum, invoice) => sum + computeTotals(invoice).lineCount, 0)), note: 'en las facturas que ves' },
    ...(top ? [{ label: 'Cliente con más importe', value: top.name, note: formatEuro(top.total) }] : []),
  ]
})

const selected = ref(new Set<string>())
// Nunca queda marcada una factura que ya no se ve: se descargaría sin saberlo.
watch(visible, (list) => {
  const ids = new Set(list.map((invoice) => invoice.id))
  const next = [...selected.value].filter((id) => ids.has(id))
  if (next.length !== selected.value.size) selected.value = new Set(next)
})
const chosen = computed(() => visible.value.filter((invoice) => selected.value.has(invoice.id)))
const chosenDrafts = computed(() => chosen.value.filter((invoice) => invoice.status === 'draft'))
const zipName = computed(() =>
  ['Facturas', year.value, month.value && String(month.value).padStart(2, '0')].filter(Boolean).join('_'))
const selectAll = () => { selected.value = new Set(visible.value.map((invoice) => invoice.id)) }

const periods = computed(() => groupByPeriod(data.invoices.map((invoice) => invoice.date)))
function goToPeriod(event: Event) {
  const [nextYear, nextMonth] = (event.target as HTMLSelectElement).value.split('/')
  void router.push({ name: 'invoices', params: { year: nextYear, month: nextMonth ?? '' }, query: route.query })
}
</script>

<template>
  <div class="page" :class="{ 'page--selecting': chosen.length }">
    <header class="page__head">
      <div>
        <h1>{{ title }}</h1>
        <p v-if="visible.length" class="soft">
          {{ visible.length === 1 ? '1 factura' : `${visible.length} facturas` }}
        </p>
      </div>
      <RouterLink class="btn btn--primary head-new" :to="{ name: 'invoice-new' }">Nueva factura</RouterLink>
    </header>

    <div v-if="!data.invoices.length" class="panel empty">
      <h2>Aún no hay facturas</h2>
      <p>Elige un cliente, escribe los albaranes y guarda. La factura aparecerá aquí, ordenada por su año y su mes.</p>
      <RouterLink class="btn btn--primary" :to="{ name: 'invoice-new' }">Crear la primera factura</RouterLink>
    </div>
    <template v-else>
      <div class="filters" role="search">
        <div class="field filters__period">
          <label for="periodo">Período</label>
          <select
            id="periodo" class="input" name="period" :value="year ? (month ? `${year}/${month}` : `${year}`) : ''"
            @change="goToPeriod"
          >
            <option value="">Todos</option>
            <template v-for="group in periods" :key="group.year">
              <option :value="`${group.year}`">{{ group.year }} completo</option>
              <option v-for="item in group.months" :key="item.month" :value="`${group.year}/${item.month}`">
                {{ monthName(item.month) }} de {{ group.year }}
              </option>
            </template>
          </select>
        </div>
        <div class="field filters__search">
          <label for="buscar">Buscar</label>
          <input
            id="buscar" v-model="query" class="input" type="search" name="search" autocomplete="off" spellcheck="false"
            placeholder="Número, cliente o albarán…"
          />
        </div>
        <div class="field">
          <label for="estado">Estado</label>
          <select id="estado" v-model="status" class="input" name="status">
            <option value="">Todos</option>
            <option value="borrador">Borradores</option>
            <option value="finalizada">Finalizadas</option>
            <option value="rectificada">Rectificadas</option>
          </select>
        </div>
        <div class="field filters__sort">
          <label for="orden">Orden</label>
          <select
            id="orden" class="input" name="sort" :value="`${sort.key}-${sort.desc ? 'desc' : 'asc'}`"
            @change="setQuery({ orden: ($event.target as HTMLSelectElement).value })"
          >
            <option value="fecha-desc">Recientes primero</option>
            <option value="fecha-asc">Antiguas primero</option>
            <option value="importe-desc">Mayor importe</option>
            <option value="importe-asc">Menor importe</option>
            <option value="numero-desc">Número descendente</option>
            <option value="numero-asc">Número ascendente</option>
          </select>
        </div>
      </div>

      <SummaryStrip v-if="visible.length" :items="summary" />
      <div v-if="visible.length" class="panel">
        <InvoiceTable
          v-model:selected="selected" :invoices="visible" :caption="title" selectable :sort="sort" @sort="toggleSort"
        />
      </div>
      <div v-else class="panel empty">
        <h2>Ninguna factura coincide</h2>
        <p v-if="elsewhere">Hay {{ elsewhere === 1 ? '1 resultado' : `${elsewhere} resultados` }} en otros períodos.</p>
        <p v-else>Prueba con otro número, cliente o estado.</p>
        <RouterLink v-if="elsewhere" class="btn" :to="{ name: 'invoices', params: { year: '', month: '' }, query: route.query }">
          Buscar en todos los períodos
        </RouterLink>
        <button v-else-if="query || status" type="button" class="btn" @click="setQuery({ q: undefined, estado: undefined })">
          Quitar los filtros
        </button>
      </div>
    </template>

    <div v-if="chosen.length" class="selection" role="region" aria-label="Facturas seleccionadas">
      <p aria-live="polite">
        <strong class="num">{{ chosen.length === 1 ? '1 seleccionada' : `${chosen.length} seleccionadas` }}</strong>
      </p>
      <button v-if="chosen.length < visible.length" type="button" class="btn btn--quiet" @click="selectAll">
        Seleccionar las {{ visible.length }}
      </button>
      <button type="button" class="btn btn--quiet" @click="selected = new Set()">Deseleccionar</button>
      <button
        v-if="chosenDrafts.length" type="button" class="btn" :disabled="Boolean(progress)" @click="issueMany(chosenDrafts)"
      >Finalizar {{ chosenDrafts.length === 1 ? '1 borrador' : `${chosenDrafts.length} borradores` }}</button>
      <template v-if="progress">
        <progress :value="progress.done" :max="progress.total" aria-label="Generando documentos" />
        <span class="num">{{ progress.done }} de {{ progress.total }}</span>
        <button type="button" class="btn" @click="cancelZip">Cancelar</button>
      </template>
      <button v-else type="button" class="btn btn--primary" @click="downloadZip(chosen, zipName)">Descargar seleccionadas</button>
    </div>
    <RectifyDialog />
  </div>
</template>

<style scoped>
.page--selecting { padding-bottom: 130px; }
.filters { display: grid; grid-template-columns: minmax(0, 1fr) 190px; gap: var(--s3); }
.filters__period, .filters__sort { display: none; }
.selection {
  position: fixed; z-index: var(--z-bar); bottom: var(--s5); left: calc(var(--sidebar) + var(--s6));
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2);
  max-width: calc(100vw - var(--sidebar) - var(--s7)); padding: var(--s2) var(--s2) var(--s2) var(--s4);
  background: var(--pending); border: 1.5px solid var(--negro); border-radius: var(--radius-lg); box-shadow: var(--shadow-float);
  transition: opacity var(--fast) var(--ease-out), transform var(--fast) var(--ease-out);
}
@starting-style { .selection { opacity: 0; transform: translateY(8px); } }
.selection p { margin-right: var(--s2); }
progress { accent-color: var(--accent); width: 120px; }
@media (max-width: 1020px) {
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filters__search { grid-column: 1 / -1; }
  .filters__sort { display: grid; }
}
@media (max-width: 760px) {
  .filters__period { display: grid; grid-column: 1 / -1; }
  .head-new { display: none; }
  .selection {
    left: var(--s3); right: var(--s3); bottom: calc(68px + env(safe-area-inset-bottom));
    max-width: none; padding: var(--s3);
  }
  .page--selecting { padding-bottom: 230px; }
}
</style>
