<script setup lang="ts">
import { FileUp } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef } from 'vue'
import ReceiptReview from '@/components/ReceiptReview.vue'
import { useDocuments } from '@/composables/useDocuments'
import { downloadFile } from '@/documents/files'
import { describeStorageError } from '@/data/repository'
import { formatEuro, formatRate } from '@/domain/money'
import { monthName, today } from '@/domain/periods'
import type { InvoicePlan } from '@/domain/receipts/grouping'
import { summarize } from '@/domain/receipts/grouping'
import { batchCsv } from '@/domain/receipts/summary'
import { BRANDS, BRAND_NAMES, type Brand, type Receipt, type ReceiptData } from '@/domain/receipts/types'
import type { Invoice } from '@/domain/types'
import { ACCEPT_ATTRIBUTE, isAccepted } from '@/import/files'
import { useDataStore } from '@/stores/data'
import { useReceiptsStore } from '@/stores/receipts'
import { useUiStore } from '@/stores/ui'

const data = useDataStore()
const store = useReceiptsStore()
const ui = useUiStore()
const { downloadZip, progress: zipProgress } = useDocuments()

const failure = ref('')
onMounted(async () => {
  try {
    await store.load()
  } catch (error) {
    failure.value = describeStorageError(error)
  }
})

// Ajustes de la importación: a quién se factura cada marca y con qué serie.
const fuel = computed(() => data.settings.fuelImport)
async function setClient(brand: Brand, event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  await data.saveSettings({ fuelImport: { ...fuel.value, clientIds: { ...fuel.value.clientIds, [brand]: value } } })
}
async function setSeries(event: Event) {
  await data.saveSettings({ fuelImport: { ...fuel.value, seriesId: (event.target as HTMLSelectElement).value } })
}
const tax = computed(() => data.settings.defaultTax)
const taxText = computed(() => {
  const value = tax.value
  if (value.mode === 'percent') return `${value.label} al ${value.rate === null ? '—' : formatRate(value.rate)} %`
  if (value.mode === 'amount') return `${value.label}, importe fijo`
  if (value.mode === 'none') return 'Sin impuesto'
  return ''
})

// Subida.
const input = ref<HTMLInputElement>()
const dragging = ref(false)
async function add(list: FileList | File[] | null | undefined) {
  const files = [...(list ?? [])]
  const accepted = files.filter(isAccepted)
  if (accepted.length < files.length) {
    ui.error(`${files.length - accepted.length} archivo(s) no son fotos (JPG, PNG, HEIC) ni PDF y no se han subido.`)
  }
  if (!accepted.length) return
  try {
    const added = await store.addFiles(accepted)
    ui.ok(added === 1 ? 'Leído 1 documento. Revísalo abajo.' : `Leídos ${added} documentos. Revísalos abajo.`)
  } catch (error) {
    ui.error(describeStorageError(error))
  } finally {
    if (input.value) input.value.value = ''
  }
}
function onDrop(event: DragEvent) {
  dragging.value = false
  void add(event.dataTransfer?.files)
}

// Revisión.
const onlyPending = ref(false)
const needsReview = (receipt: Receipt) =>
  store.issues.get(receipt.id)?.some((issue) => issue.level === 'error') || receipt.status === 'failed'
const shown = computed(() => (onlyPending.value ? store.batch.filter(needsReview) : store.batch))
const blocked = computed(() => store.batch.filter(needsReview).length)

async function save(receipt: Receipt, next: ReceiptData, touched: string[]) {
  try {
    await store.correct(receipt, next, touched)
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
async function discard(receipt: Receipt) {
  const answer = await ui.ask({
    title: 'Descartar este documento', message: `«${receipt.fileName}» no entrará en ninguna factura y se borrará su imagen.`,
    confirm: 'Descartar', danger: true,
  })
  if (answer !== 'confirm') return
  try {
    await store.remove(receipt.id)
  } catch (error) {
    ui.error(error instanceof Error ? error.message : describeStorageError(error))
  }
}

// Facturas.
const summary = computed(() => summarize(store.plans))
const missingClient = computed(() => store.plans.filter((plan) => !plan.client))
const monthLabel = (month: string) => `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}`
const futureMonth = computed(() => store.plans.some((plan) => plan.invoice.date > today()))

const creating = ref(false)
const created = shallowRef<{ plans: InvoicePlan[]; invoices: Invoice[] } | null>(null)
async function create() {
  if (creating.value || !store.plans.length || missingClient.value.length) return
  creating.value = true
  const plans = store.plans
  try {
    const invoices = await store.createInvoices(plans)
    created.value = { plans, invoices }
    ui.ok(invoices.length === 1 ? 'Creado 1 borrador.' : `Creados ${invoices.length} borradores.`)
  } catch (error) {
    ui.error(describeStorageError(error))
  } finally {
    creating.value = false
  }
}
const createdInvoices = computed(() =>
  (created.value?.invoices ?? []).map((invoice) => data.invoiceById.get(invoice.id) ?? invoice))
function downloadCsv() {
  if (!created.value) return
  const saved = new Map(createdInvoices.value.map((invoice) => [invoice.id, invoice]))
  downloadFile(new TextEncoder().encode(batchCsv(created.value.plans, saved)), `resumen-albaranes-${today()}.csv`, 'text/csv;charset=utf-8')
}
const downloadPdfs = () => downloadZip(createdInvoices.value, `facturas-gasolineras-${today()}`)
function startOver() {
  created.value = null
  store.newBatch()
}
</script>

<template>
  <div class="page import">
    <header class="page__head">
      <div>
        <h1>Importar albaranes</h1>
        <p class="soft">Fotos o PDF de albaranes y facturas de DISA y Shell. Se leen en este navegador: no se envían a ningún sitio.</p>
      </div>
    </header>

    <div v-if="failure" class="notice notice--error" role="alert"><span>{{ failure }}</span></div>

    <section class="panel panel--body setup" aria-labelledby="ajustes-importacion">
      <h2 id="ajustes-importacion">A quién y cómo se factura</h2>
      <div class="setup__grid">
        <div v-for="brand in BRANDS" :key="brand" class="field">
          <label :for="`cliente-${brand}`">Cliente para {{ BRAND_NAMES[brand] }}</label>
          <select :id="`cliente-${brand}`" class="input" :value="fuel.clientIds[brand] ?? ''" :aria-invalid="missingClient.some((plan) => plan.brand === brand)" @change="setClient(brand, $event)">
            <option value="">Elige un cliente…</option>
            <option v-for="client in data.clients" :key="client.id" :value="client.id">{{ client.name }}</option>
          </select>
        </div>
        <div class="field">
          <label for="serie-importacion">Serie</label>
          <select id="serie-importacion" class="input" :value="fuel.seriesId" @change="setSeries">
            <option v-for="series in data.settings.series" :key="series.id" :value="series.id">{{ series.name }}{{ series.prefix ? ` (${series.prefix}…)` : '' }}</option>
          </select>
        </div>
        <div class="field">
          <span class="label">Impuesto</span>
          <p v-if="tax.mode !== 'pending'" class="setup__tax">{{ taxText }} <RouterLink class="small" :to="{ name: 'settings', query: { ir: 'impuesto' } }">Cambiar</RouterLink></p>
          <p v-else class="field__warning">Sin definir. <RouterLink :to="{ name: 'settings', query: { ir: 'impuesto' } }">Elígelo en Ajustes</RouterLink> para poder finalizar las facturas.</p>
        </div>
      </div>
      <p v-if="!data.clients.length" class="field__warning">Aún no hay clientes. <RouterLink :to="{ name: 'clients' }">Crea el cliente</RouterLink> al que se facturan los albaranes.</p>
    </section>

    <section v-if="!created" aria-labelledby="subir">
      <h2 id="subir" class="visually-hidden">Subir documentos</h2>
      <label
        class="drop" :class="{ 'drop--over': dragging, 'drop--busy': store.progress }"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop"
      >
        <input ref="input" class="visually-hidden" type="file" multiple :accept="ACCEPT_ATTRIBUTE" :disabled="Boolean(store.progress)" @change="add(($event.target as HTMLInputElement).files)" />
        <FileUp :size="28" aria-hidden="true" />
        <span v-if="!store.progress"><strong>Elige fotos o PDF</strong> o arrástralos aquí. JPG, PNG, HEIC o PDF; varios a la vez.</span>
        <span v-else role="status">
          {{ store.progress.message }} ({{ store.progress.done }} de {{ store.progress.total }})
          <progress :value="store.progress.done" :max="store.progress.total" />
        </span>
      </label>
      <p class="small soft drop__note">La primera lectura tarda unos segundos más: se prepara el lector de texto.</p>
    </section>

    <section v-if="!created && store.batch.length" class="review" aria-labelledby="revisar">
      <header class="review__head">
        <h2 id="revisar">Revisa lo leído</h2>
        <p class="soft">
          {{ store.batch.length }} documento(s): {{ store.ready.length }} listo(s){{ blocked ? `, ${blocked} por corregir` : '' }}.
          Lo marcado en rojo está vacío o la lectura no es segura: compáralo con la imagen.
        </p>
        <label v-if="blocked" class="check"><input v-model="onlyPending" type="checkbox" class="checkbox" /> Ver solo los que hay que corregir</label>
      </header>
      <ReceiptReview
        v-for="receipt in shown" :key="receipt.id" :receipt="receipt" :issues="store.issues.get(receipt.id) ?? []"
        @save="(next, touched) => save(receipt, next, touched)" @discard="discard(receipt)"
      />
    </section>

    <section v-if="!created && store.batch.length" class="panel panel--body plans" aria-labelledby="facturas-previstas">
      <h2 id="facturas-previstas">Facturas que se van a crear</h2>
      <p class="soft">Una por estación y mes. Cada albarán es una línea con su número y su total.</p>
      <p v-if="blocked" class="field__warning">{{ blocked }} documento(s) no entran hasta que los corrijas o los descartes.</p>
      <table v-if="store.plans.length" class="plans__table">
        <thead><tr><th scope="col">Estación</th><th scope="col">Cliente</th><th scope="col">Mes</th><th scope="col" class="num">Albaranes</th><th scope="col" class="num">Subtotal</th><th scope="col" class="num">Impuesto</th><th scope="col" class="num">Total</th></tr></thead>
        <tbody>
          <tr v-for="plan in store.plans" :key="plan.key">
            <th scope="row">{{ plan.stationName }}<span v-if="plan.appended" class="small soft"> · se añade al borrador {{ plan.invoice.number || 'existente' }}</span></th>
            <td :class="{ 'plans__missing': !plan.client }">{{ plan.client?.name ?? `Elige el cliente de ${BRAND_NAMES[plan.brand]}` }}</td>
            <td>{{ monthLabel(plan.month) }}</td>
            <td class="num">{{ plan.receipts.length }}{{ plan.appended ? ` (+${plan.totals.lineCount - plan.receipts.length})` : '' }}</td>
            <td class="num">{{ formatEuro(plan.totals.subtotal) }}</td>
            <td class="num">{{ formatEuro(plan.totals.tax) }}</td>
            <td class="num"><strong>{{ formatEuro(plan.totals.total) }}</strong></td>
          </tr>
        </tbody>
        <tfoot>
          <tr><th scope="row" colspan="3">Lote: {{ summary.receipts }} albaranes en {{ summary.invoices }} facturas</th><td class="num">{{ summary.receipts }}</td><td colspan="2" class="small soft num">Suma de albaranes: {{ formatEuro(summary.receiptsTotal) }}</td><td class="num"><strong>{{ formatEuro(summary.invoicesTotal) }}</strong></td></tr>
        </tfoot>
      </table>
      <p v-else class="soft">Todavía no hay ningún albarán listo.</p>
      <p v-if="futureMonth" class="small soft">Las facturas llevan fecha del último día del mes; las del mes en curso quedan con una fecha futura y se pueden cambiar en el borrador.</p>
      <div class="actions">
        <button type="button" class="btn btn--primary" :disabled="creating || !store.plans.length || missingClient.length > 0" @click="create">
          {{ creating ? 'Creando…' : `Crear ${store.plans.length === 1 ? '1 borrador' : `${store.plans.length} borradores`}` }}
        </button>
      </div>
    </section>

    <section v-if="created" class="panel panel--body done" aria-labelledby="hecho" role="status">
      <h2 id="hecho">Borradores creados</h2>
      <ul class="done__list">
        <li v-for="invoice in createdInvoices" :key="invoice.id">
          <RouterLink :to="{ name: 'invoice', params: { id: invoice.id } }">{{ invoice.number }}</RouterLink>
          · {{ invoice.sections[0]?.center }} · {{ formatEuro(created.plans.find((plan) => plan.invoice.id === invoice.id)?.totals.total ?? 0) }}
        </li>
      </ul>
      <p class="small soft">Revísalos y finalízalos desde Facturas, como cualquier otro borrador. Los PDF llevan la palabra BORRADOR hasta entonces.</p>
      <div class="actions">
        <button type="button" class="btn btn--primary" :disabled="Boolean(zipProgress)" @click="downloadPdfs">Descargar PDF (ZIP)</button>
        <button type="button" class="btn" @click="downloadCsv">Descargar resumen (CSV para Excel)</button>
        <button type="button" class="btn btn--quiet" @click="startOver">Importar otro lote</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.setup { display: grid; gap: var(--s3); }
.setup__grid { display: grid; gap: var(--s3) var(--s4); grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); align-items: start; }
.setup__tax { min-height: var(--control); display: flex; align-items: center; gap: var(--s2); }
.drop {
  display: flex; align-items: center; gap: var(--s3); padding: var(--s6) var(--s5); cursor: pointer;
  border: 2px dashed var(--border-strong); border-radius: var(--radius-lg); background: var(--surface);
}
.drop--over { border-color: var(--negro); background: var(--pending-soft); }
.drop--busy { cursor: progress; }
.drop:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.drop progress { display: block; width: 260px; margin-top: var(--s2); accent-color: var(--negro); }
.drop__note { margin-top: var(--s2); }
.review { display: grid; gap: var(--s3); }
.review__head { display: grid; gap: var(--s1); }
.plans { display: grid; gap: var(--s3); }
.plans__table { width: 100%; border-collapse: collapse; }
.plans__table th, .plans__table td { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: left; }
.plans__table thead th { font-size: var(--size-sm); font-weight: var(--weight-medium); color: var(--text-soft); }
.plans__table tfoot th, .plans__table tfoot td { border-bottom: 0; border-top: 1.5px solid var(--negro); }
.plans__table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.plans__missing { color: var(--danger); font-weight: var(--weight-medium); }
.done { display: grid; gap: var(--s3); }
.done__list { margin: 0; padding-left: var(--s5); display: grid; gap: var(--s1); }
@media (max-width: 760px) {
  .plans__table thead { display: none; }
  .plans__table tr { display: grid; grid-template-columns: 1fr auto; }
}
</style>
