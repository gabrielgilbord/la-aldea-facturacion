<script setup lang="ts">
import { FileUp, Plus } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef } from 'vue'
import AiPanel from '@/components/AiPanel.vue'
import ReceiptReview from '@/components/ReceiptReview.vue'
import { useDocuments } from '@/composables/useDocuments'
import { downloadFile } from '@/documents/files'
import { describeStorageError } from '@/data/repository'
import type { Settings } from '@/domain/types'
import { formatEuro, formatRate } from '@/domain/money'
import { monthName, today } from '@/domain/periods'
import { previousMonth } from '@/domain/stats'
import type { InvoicePlan } from '@/domain/receipts/grouping'
import { summarize } from '@/domain/receipts/grouping'
import { batchCsv } from '@/domain/receipts/summary'
import { BRANDS, BRAND_NAMES, type Brand, type Receipt } from '@/domain/receipts/types'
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
// Uno detrás de otro y sobre lo último guardado: cambiar dos seguidos no deshace el primero.
let savingFuel: Promise<unknown> = Promise.resolve()
function saveFuel(update: (current: Settings['fuelImport']) => Settings['fuelImport']) {
  const saving = savingFuel.then(() => data.saveSettings({ fuelImport: update(fuel.value) }))
  savingFuel = saving.catch((error: unknown) => ui.error(describeStorageError(error)))
}
function setClient(brand: Brand, event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  saveFuel((current) => ({ ...current, clientIds: { ...current.clientIds, [brand]: value } }))
}
function setSeries(event: Event) {
  const seriesId = (event.target as HTMLSelectElement).value
  saveFuel((current) => ({ ...current, seriesId }))
}
const needsSetup = !data.clients.length || BRANDS.some((brand) => !data.clientById.has(fuel.value.clientIds[brand] ?? ''))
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
    const { added, cutOff } = await store.addFiles(accepted)
    const found = added === 1 ? 'Encontrado 1 albarán' : `Encontrados ${added} albaranes`
    ui.ok(cutOff ? `${found}. ${cutOff === 1 ? 'Otro sale cortado y no se ha incluido' : `Otros ${cutOff} salen cortados y no se han incluido`}` : found)
  } catch (error) {
    ui.error(error instanceof Error && error.name === 'AiError' ? error.message : describeStorageError(error))
  } finally {
    if (input.value) input.value.value = ''
  }
}
function onDrop(event: DragEvent) {
  dragging.value = false
  void add(event.dataTransfer?.files)
}

// Revisión: agrupada por foto, porque en una puede haber varios.
const photos = computed(() => {
  const groups = new Map<string, { name: string; items: { receipt: Receipt; position: number }[] }>()
  store.batch.forEach((receipt, index) => {
    const key = receipt.fileHash.replace(/#\d+(\+.*)?$|\+.*$/, '') + receipt.fileName
    const group = groups.get(key) ?? { name: receipt.fileName, items: [] }
    group.items.push({ receipt, position: index + 1 })
    groups.set(key, group)
  })
  return [...groups.values()]
})
const blocked = computed(() => store.batch.length - store.ready.length)
const months = computed(() => {
  const list: string[] = []
  let month = today().slice(0, 7)
  for (let count = 0; count < 12; count += 1) {
    list.push(month)
    month = previousMonth(month)
  }
  return list.includes(store.month) ? list : [...list, store.month]
})

async function run(action: Promise<void>) {
  try {
    await action
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
async function discard(receipt: Receipt) {
  const answer = await ui.ask({
    title: receipt.data.number ? `Quitar el albarán ${receipt.data.number}` : 'Quitar este albarán', message: 'No entrará en ninguna factura.',
    confirm: 'Quitar', danger: true,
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
  try {
    await Promise.all([store.settled(), savingFuel])
    const plans = store.plans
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
        <p class="soft">Haz una foto y se leen el número, la tienda y el precio. Puede haber varios albaranes en la misma foto.</p>
      </div>
    </header>

    <div v-if="failure" class="notice notice--error" role="alert"><span>{{ failure }}</span></div>

    <section v-if="!created" aria-labelledby="subir">
      <h2 id="subir" class="visually-hidden">Subir documentos</h2>
      <label
        class="drop" :class="{ 'drop--over': dragging, 'drop--busy': store.progress }"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop"
      >
        <input ref="input" class="visually-hidden" type="file" multiple :accept="ACCEPT_ATTRIBUTE" :disabled="Boolean(store.progress)" @change="add(($event.target as HTMLInputElement).files)" />
        <FileUp :size="28" aria-hidden="true" />
        <span v-if="!store.progress"><strong>Haz o elige fotos</strong> o arrástralas aquí. También PDF.</span>
        <span v-else role="status">
          {{ store.progress.message }} ({{ store.progress.done }} de {{ store.progress.total }})
          <progress :value="store.progress.done" :max="store.progress.total" />
        </span>
      </label>
      <p class="small soft drop__note">{{ store.ai ? (store.ai.url ? 'Las fotos se envían a tu lector de Cloudflare, que no las guarda.' : 'Las fotos se envían a Claude, la IA de Anthropic, para leerlas.') : 'Sin IA solo se leen albaranes impresos, no escritos a mano. Las fotos no salen de este dispositivo.' }} Mejor con luz, sin sombras y con los albaranes separados.</p>
    </section>

    <section v-if="!created && store.batch.length" class="review" aria-labelledby="revisar">
      <header class="review__head">
        <div>
          <h2 id="revisar">{{ store.batch.length === 1 ? '1 albarán' : `${store.batch.length} albaranes` }}</h2>
          <p class="soft">{{ blocked ? (blocked === 1 ? 'Falta corregir 1.' : `Falta corregir ${blocked}.`) : 'Todo listo.' }}</p>
        </div>
        <div class="field">
          <label for="mes-lote">Mes de la factura</label>
          <select id="mes-lote" class="input" :value="store.month" @change="run(store.setMonth(($event.target as HTMLSelectElement).value))">
            <option v-for="month in months" :key="month" :value="month">{{ monthLabel(month) }}</option>
          </select>
        </div>
      </header>
      <datalist id="tiendas-conocidas"><option v-for="name in store.knownStations" :key="name" :value="name" /></datalist>
      <div v-for="photo in photos" :key="photo.items[0]!.receipt.id" class="panel photo">
        <p class="photo__name small soft">{{ photo.name }}</p>
        <ReceiptReview
          v-for="{ receipt, position } in photo.items" :key="receipt.id" :receipt="receipt" :position="position"
          :issues="store.issues.get(receipt.id) ?? []" @save="(field, value) => run(store.correct(receipt.id, field, value))" @discard="discard(receipt)"
        />
        <button type="button" class="link-btn photo__add" @click="run(store.addFrom(photo.items.at(-1)!.receipt))">
          <Plus :size="16" aria-hidden="true" /> Falta un albarán de esta foto
        </button>
      </div>
    </section>

    <section v-if="!created && store.batch.length" class="panel panel--body plans" aria-labelledby="facturas-previstas">
      <h2 id="facturas-previstas">Facturas que se van a crear</h2>
      <p class="soft">Una por tienda. Cada albarán es una línea con su número y su precio.</p>
      <p v-if="blocked" class="field__warning">{{ blocked === 1 ? 'Un albarán no entra' : `${blocked} albaranes no entran` }} hasta corregir o quitar lo marcado en rojo.</p>
      <table v-if="store.plans.length" class="plans__table">
        <thead><tr><th scope="col">Tienda</th><th scope="col">Cliente</th><th scope="col">Mes</th><th scope="col" class="num">Albaranes</th><th scope="col" class="num">Subtotal</th><th scope="col" class="num">Impuesto</th><th scope="col" class="num">Total</th></tr></thead>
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

    <AiPanel v-if="store.loaded" />

    <details class="panel setup-box" :open="needsSetup">
      <summary>Cliente, serie e impuesto</summary>
      <div class="setup">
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
      </div>
    </details>
  </div>
</template>

<style scoped>
.setup-box summary { padding: var(--s4) var(--s5); font-weight: var(--weight-medium); cursor: pointer; }
.setup { display: grid; gap: var(--s3); padding: 0 var(--s5) var(--s5); }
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
.review__head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: var(--s3); }
.review__head .field { width: 200px; }
.photo > * + .receipt { border-top: 1px solid var(--border); }
.photo__name { padding: var(--s2) var(--s4) var(--s1); overflow-wrap: anywhere; }
.photo__add { padding: var(--s2) var(--s4) var(--s3); }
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
  /* Tienda y total arriba; cliente y número de albaranes debajo. */
  .plans__table tbody :is(th, td) { border-bottom: 0; }
  .plans__table tbody tr { border-bottom: 1px solid var(--border); }
  .plans__table tbody :is(th, td):is(:nth-child(3), :nth-child(5), :nth-child(6)) { display: none; }
  .plans__table tbody :is(th, td):is(:nth-child(2), :nth-child(4)) { order: 1; padding-top: 0; color: var(--text-soft); }
  .plans__table tbody :is(th, td):nth-child(4)::after { content: ' alb.'; }
}
</style>
