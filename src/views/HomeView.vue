<script setup lang="ts">
import { Circle, CircleCheck } from '@lucide/vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InvoiceTable from '@/components/InvoiceTable.vue'
import PdfPreview from '@/components/PdfPreview.vue'
import RankList from '@/components/RankList.vue'
import RectifyDialog from '@/components/RectifyDialog.vue'
import YearChart from '@/components/YearChart.vue'
import { useDocuments } from '@/composables/useDocuments'
import { demoData } from '@/data/demo'
import { describeStorageError } from '@/data/repository'
import { formatEuro } from '@/domain/money'
import { formatDate, monthName, monthOf, today, yearOf } from '@/domain/periods'
import { previousMonth, rankClients, summarizeYear, sumTotals } from '@/domain/stats'
import { allLines, computeTotals } from '@/domain/totals'
import { MAIN_SERIES } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const data = useDataStore()
const ui = useUiStore()
const { progress, downloadZip } = useDocuments()

const now = today()
const monthKey = now.slice(0, 7)
const lastKey = previousMonth(monthKey)
const monthLabel = `${monthName(monthOf(now))} de ${yearOf(now)}`
const lastName = monthName(Number(lastKey.slice(5)))

// Los datos de M La Aldea vienen puestos, así que la bienvenida solo sale con
// #/?ejemplo (para cargar los datos ficticios en pruebas y capturas).
const route = useRoute()
const router = useRouter()
const started = computed(() => route.query.ejemplo === undefined
  && (data.invoices.length > 0 || data.clients.length > 0 || Boolean(data.issuer.name)))
const thisMonth = computed(() => data.issued.filter((invoice) => invoice.date.startsWith(monthKey)))
const latest = computed(() => [...data.issued]
  .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? '') || b.number.localeCompare(a.number, 'es', { numeric: true }))
  .slice(0, 6))

const month = computed(() => {
  const list = thisMonth.value
  const last = data.issued.filter((invoice) => invoice.date.startsWith(lastKey))
  return {
    total: sumTotals(list), count: list.length,
    lines: list.reduce((sum, invoice) => sum + computeTotals(invoice).lineCount, 0),
    lastTotal: sumTotals(last), lastCount: last.length, draftTotal: sumTotals(data.drafts),
  }
})

const year = ref(yearOf(now))
const years = computed(() =>
  [...new Set([yearOf(now), ...data.invoices.map((invoice) => yearOf(invoice.date))])].sort((a, b) => b - a))
const months = computed(() => summarizeYear(data.invoices, year.value))
const yearTotal = computed(() => months.value.reduce((sum, item) => sum + item.total, 0))
const ranking = computed(() => rankClients(
  data.invoices.filter((invoice) => yearOf(invoice.date) === year.value),
  (invoice) => data.clientById.get(invoice.clientId ?? '')?.name || invoice.client?.name || 'Sin cliente',
).slice(0, 5).map((item) => (data.clientById.has(item.clientId ?? '') ? item : { ...item, clientId: null })))

/** Lo que falta para trabajar sin interrupciones. Desaparece al completarse. */
const setup = computed(() => {
  if (data.settings.demo) return []
  const steps = [
    { done: Boolean(data.issuer.name && data.issuer.taxId), label: 'Escribe tu nombre y tu NIF', why: 'Sin ellos no se puede finalizar.', to: { name: 'settings' } },
    { done: Boolean(data.issuer.logoId), label: 'Pon el logotipo en las facturas', why: 'El de M La Aldea ya viene incluido.', to: { name: 'settings' } },
    { done: data.settings.series[0]!.start > 1 || data.issued.length > 0, label: 'Indica tu siguiente número de factura', why: 'Para continuar donde lo dejaste.', to: { name: 'settings', query: { ir: 'numeracion' } } },
    { done: data.settings.defaultTax.mode !== 'pending', label: 'Elige el impuesto habitual', why: 'Consúltalo con tu asesoría.', to: { name: 'settings', query: { ir: 'impuesto' } } },
    { done: data.clients.length > 0, label: 'Guarda tu primer cliente', why: 'Después bastará con elegirlo.', to: { name: 'clients' } },
  ]
  return steps.every((step) => step.done) ? [] : steps
})

// Muestra de la bienvenida: un documento real con datos inventados.
const sample = computed(() => (started.value ? null : demoData(now).invoices.find((invoice) => invoice.status === 'issued' && allLines(invoice).length > 3) ?? null))

const backupDue = computed(() => {
  if (data.settings.demo || !data.issued.length) return ''
  const last = data.settings.lastBackupAt
  if (!last) return 'Todavía no has hecho ninguna copia de seguridad.'
  const fresh = data.issued.filter((invoice) => (invoice.issuedAt ?? '') > last).length
  return fresh >= 10 ? `Has finalizado ${fresh} facturas desde la última copia de seguridad.` : ''
})

const loading = ref(false)
async function loadDemo() {
  loading.value = true
  try {
    await document.fonts.ready
    await data.replaceData({ exportedAt: '', snapshot: demoData(now) })
    await router.replace({ query: {} })
    ui.ok('Datos de prueba cargados')
  } catch (error) {
    ui.error(describeStorageError(error))
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div v-if="!started" class="page welcome">
    <div class="intro">
      <div class="intro__text">
        <h1>Las facturas del obrador, hechas en un momento</h1>
        <p class="lead">Elige el cliente, escribe los albaranes y descarga el PDF con tu logotipo. Las sumas, la numeración y el archivo por meses van solos.</p>
        <div class="actions">
          <RouterLink class="btn btn--primary" :to="{ name: 'settings' }">Empezar con mis datos</RouterLink>
          <button type="button" class="btn" :disabled="loading" @click="loadDemo">Probar con datos ficticios</button>
        </div>
      </div>
      <figure v-if="sample" class="intro__sheet">
        <PdfPreview :invoice="sample" />
        <figcaption class="small soft">Así sale una factura. Los datos de esta muestra son inventados.</figcaption>
      </figure>
    </div>
    <section class="block" aria-labelledby="pasos">
      <h2 id="pasos">Tu primera factura, en tres pasos</h2>
      <ol class="steps">
        <li><h3>Tus datos</h3><p>Nombre, NIF, dirección y forma de pago. Se escriben una vez.</p></li>
        <li><h3>Un cliente</h3><p>Con sus condiciones y su centro habitual. Después bastará con elegirlo.</p></li>
        <li><h3>Los albaranes</h3><p>Referencia e importe, uno detrás de otro o pegados desde Excel.</p></li>
      </ol>
    </section>
    <section class="block" aria-labelledby="incluye">
      <h2 id="incluye">Lo que tendrás a mano</h2>
      <dl class="features">
        <div><dt>El mes de un vistazo</dt><dd>Lo facturado, lo que falta por finalizar y lo del mes anterior.</dd></div>
        <div><dt>Todo archivado</dt><dd>Facturas por año y mes, con búsqueda por número, cliente o albarán.</dd></div>
        <div><dt>Avisos a tiempo</dt><dd>Números repetidos, importes mal escritos y albaranes que ya facturaste.</dd></div>
        <div><dt>Descarga conjunta</dt><dd>Las facturas del mes en un solo archivo, listas para la asesoría.</dd></div>
      </dl>
    </section>
    <p class="small soft">
      Todo se guarda en este navegador y en este dispositivo. ¿Vienes de otro ordenador?
      <RouterLink :to="{ name: 'settings', query: { ir: 'copia' } }">Restaura una copia de seguridad</RouterLink>.
    </p>
  </div>

  <div v-else class="page">
    <header class="page__head">
      <h1>{{ monthLabel }}</h1>
      <div class="actions">
        <button
          v-if="thisMonth.length" type="button" class="btn" :disabled="Boolean(progress)"
          @click="downloadZip(thisMonth, `Facturas_${monthKey.replace('-', '_')}`)"
        >{{ progress ? `Generando ${progress.done} de ${progress.total}…` : 'Descargar el mes' }}</button>
        <RouterLink class="btn btn--primary" :to="{ name: 'invoice-new' }">
          {{ data.defaultClient ? `Facturar a ${data.defaultClient.name}` : 'Nueva factura' }}
        </RouterLink>
      </div>
    </header>

    <section class="sign" aria-label="Resumen del mes">
      <div class="sign__main">
        <p>Facturado este mes</p>
        <p class="sign__total num">{{ formatEuro(month.total) }}</p>
        <p v-if="month.count" class="small">
          {{ month.count }} {{ month.count === 1 ? 'factura finalizada' : 'facturas finalizadas' }} con {{ month.lines }} {{ month.lines === 1 ? 'albarán' : 'albaranes' }}
        </p>
        <p v-else class="small">Todavía no has finalizado ninguna</p>
      </div>
      <dl class="sign__side">
        <div><dt>{{ lastName }}</dt><dd class="num">{{ formatEuro(month.lastTotal) }}</dd><dd class="small">{{ month.lastCount }} {{ month.lastCount === 1 ? 'factura' : 'facturas' }}</dd></div>
        <div><dt>Por finalizar</dt><dd class="num">{{ formatEuro(month.draftTotal) }}</dd><dd class="small">{{ data.drafts.length }} {{ data.drafts.length === 1 ? 'borrador' : 'borradores' }}</dd></div>
        <div><dt>Próximo número</dt><dd class="num">{{ data.proposeNumber(MAIN_SERIES) }}</dd><dd class="small">El primero libre</dd></div>
      </dl>
    </section>

    <section v-if="setup.length" class="panel panel--body block" aria-labelledby="puesta">
      <h2 id="puesta">Puesta a punto: {{ setup.filter((step) => step.done).length }} de {{ setup.length }}</h2>
      <ul class="setup">
        <li v-for="step in setup" :key="step.label" :class="{ done: step.done }">
          <component :is="step.done ? CircleCheck : Circle" :size="20" aria-hidden="true" />
          <span v-if="step.done">{{ step.label }}<span class="visually-hidden"> (hecho)</span></span>
          <p v-else><RouterLink :to="step.to">{{ step.label }}</RouterLink> <span class="small soft">{{ step.why }}</span></p>
        </li>
      </ul>
    </section>
    <p v-if="backupDue" class="notice">
      <span>{{ backupDue }}</span>
      <RouterLink class="btn" :to="{ name: 'settings', query: { ir: 'copia' } }">Hacer una copia</RouterLink>
    </p>

    <section v-if="data.drafts.length" class="block" aria-labelledby="borradores">
      <div class="block__head">
        <h2 id="borradores">{{ data.drafts.length === 1 ? '1 borrador por terminar' : `${data.drafts.length} borradores por terminar` }}</h2>
        <RouterLink v-if="data.drafts.length > 4" :to="{ name: 'invoices', query: { estado: 'borrador' } }">Ver todos</RouterLink>
      </div>
      <ul class="slips">
        <li v-for="invoice in data.drafts.slice(0, 4)" :key="invoice.id">
          <RouterLink class="slip" :to="{ name: 'invoice-edit', params: { id: invoice.id } }">
            <span class="slip__strong num">{{ invoice.number || 'Sin número' }}</span>
            <span class="slip__strong num">{{ formatEuro(computeTotals(invoice).total) }}</span>
            <span class="slip__wide">{{ data.clientOf(invoice)?.name || 'Sin cliente' }}</span>
            <span class="slip__wide small num">{{ formatDate(invoice.date) }}</span>
          </RouterLink>
        </li>
      </ul>
    </section>

    <div v-if="data.invoices.length" class="year">
      <section class="panel panel--body block" aria-labelledby="anual">
        <div class="block__head">
          <div><h2 id="anual">Facturado en {{ year }}</h2><p class="year__total num">{{ formatEuro(yearTotal) }}</p></div>
          <div v-if="years.length > 1" class="years" role="group" aria-label="Año del resumen">
            <button
              v-for="item in years.slice(0, 4)" :key="item" type="button" class="btn" :class="{ 'btn--brand': item === year }"
              :aria-pressed="item === year" @click="year = item"
            >{{ item }}</button>
          </div>
        </div>
        <YearChart :months="months" :year="year" />
      </section>
      <section class="panel panel--body block" aria-labelledby="por-cliente">
        <h2 id="por-cliente">Clientes en {{ year }}</h2>
        <RankList v-if="ranking.length" :items="ranking" />
        <p v-else class="soft">No hay facturas finalizadas en {{ year }}.</p>
      </section>
    </div>

    <section v-if="latest.length" class="block" aria-labelledby="ultimas">
      <div class="block__head">
        <h2 id="ultimas">Últimas finalizadas</h2>
        <RouterLink :to="{ name: 'invoices' }">Ver todas</RouterLink>
      </div>
      <div class="panel"><InvoiceTable :invoices="latest" caption="Últimas facturas finalizadas" /></div>
    </section>
    <div v-if="!data.invoices.length" class="panel empty">
      <h2>Aún no hay facturas</h2>
      <p>{{ data.clients.length ? 'Elige un cliente y escribe sus albaranes. El resto se rellena solo.' : 'Puedes crear el cliente mientras haces la factura.' }}</p>
      <RouterLink class="btn btn--primary" :to="{ name: 'invoice-new' }">Crear la primera factura</RouterLink>
    </div>
    <RectifyDialog />
  </div>
</template>

<style scoped>
.block { display: grid; gap: var(--s3); min-width: 0; align-content: start; }
.block__head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: var(--s2) var(--s4); }

.welcome { gap: var(--s7); }
.intro { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: var(--s7); align-items: center; }
.intro__text { display: grid; gap: var(--s5); justify-items: start; }
.intro h1 { font-size: clamp(1.875rem, 3.6vw, 3rem); }
.lead { font-size: var(--size-lg); max-width: 46ch; }
.intro__sheet { display: grid; gap: var(--s2); max-width: 460px; justify-self: center; width: 100%; }
.steps {
  counter-reset: paso; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  background: var(--amarillo); border: 1.5px solid var(--negro); border-radius: var(--radius-lg);
}
.steps li { counter-increment: paso; padding: var(--s5); }
.steps li + li { border-left: 1.5px solid var(--negro); }
.steps li::before { content: counter(paso); font: 400 2rem / 1.2 var(--font-display); }
.features { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--s5); }
.features dt { font-weight: var(--weight-bold); }

.sign {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
  background: var(--amarillo); border: 1.5px solid var(--negro); border-radius: var(--radius-lg);
}
.sign__main { padding: var(--s5); }
.sign__total { font-size: clamp(2rem, 4vw, 3rem); line-height: 1.15; font-weight: var(--weight-bold); font-stretch: 112%; letter-spacing: -0.02em; }
.sign__side { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sign__side > div { padding: var(--s5) var(--s4); border-left: 1.5px solid var(--negro); display: grid; align-content: end; }
.sign__side .num { font-size: var(--size-lg); font-weight: var(--weight-bold); }

.setup { display: grid; gap: var(--s2); }
.setup li { display: flex; gap: var(--s3); align-items: flex-start; }
.setup svg { margin-top: 1px; }
.setup .done { color: var(--text-soft); }

.slips { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: var(--s3); }
.slip {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: start; gap: 2px var(--s3); height: 100%;
  padding: var(--s3) var(--s4); background: var(--pending-soft); color: var(--text); text-decoration: none;
  border: 1px solid var(--negro); border-radius: var(--radius); transition: transform var(--press) var(--ease-out);
}
.slip:active { transform: scale(0.98); }
.slip__strong { font-weight: var(--weight-bold); }
.slip__wide { grid-column: 1 / -1; overflow-wrap: anywhere; }
@media (hover: hover) and (pointer: fine) { .slip:hover { background: var(--accent-soft); } }

.year { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: var(--s4); }
.year__total { font-size: var(--size-xl); font-weight: var(--weight-bold); line-height: 1.3; }
.years { display: flex; gap: var(--s1); }

@media (max-width: 1020px) {
  .year, .sign, .intro { grid-template-columns: minmax(0, 1fr); }
  .sign__side { border-top: 1.5px solid var(--negro); }
  .sign__side > div { padding-block: var(--s4); }
  .sign__side > div:first-child { border-left: 0; }
}
@media (max-width: 760px) {
  .steps { grid-template-columns: minmax(0, 1fr); }
  .steps li { padding: var(--s4); }
  .steps li + li { border-left: 0; border-top: 1.5px solid var(--negro); }
  .sign__main { padding: var(--s4); }
  .sign__side > div { padding: var(--s3); align-content: start; }
  .sign__side .num { font-size: var(--size-md); }
  .page__head .btn { white-space: normal; padding-block: var(--s2); }
}
</style>
