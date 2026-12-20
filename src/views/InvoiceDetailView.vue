<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PdfPreview from '@/components/PdfPreview.vue'
import RectifyDialog from '@/components/RectifyDialog.vue'
import StatusTag from '@/components/StatusTag.vue'
import { useDocuments } from '@/composables/useDocuments'
import { rectifying } from '@/composables/useInvoiceActions'
import { formatEuro } from '@/domain/money'
import { formatLongDate, monthName, monthOf, yearOf } from '@/domain/periods'
import { computeTotals } from '@/domain/totals'
import { useDataStore } from '@/stores/data'

const data = useDataStore()
const route = useRoute()
const { downloadPdf, openPdf } = useDocuments()

const invoice = computed(() => data.invoiceById.get(String(route.params.id)) ?? null)
const holder = computed(() => invoice.value && data.clientOf(invoice.value))
const totals = computed(() => invoice.value && computeTotals(invoice.value))
const correction = computed(() => invoice.value && data.rectifiedBy.get(invoice.value.id))
/** El cliente puede haberse eliminado después de facturarle. */
const clientId = computed(() => {
  const id = invoice.value?.clientId
  return id && data.clientById.has(id) ? id : undefined
})
</script>

<template>
  <div v-if="invoice && totals" class="page">
    <header class="page__head">
      <div class="actions">
        <h1>Factura {{ invoice.number || 'sin número' }}</h1>
        <StatusTag :invoice="invoice" />
      </div>
      <RouterLink :to="{ name: 'invoices', params: { year: yearOf(invoice.date), month: monthOf(invoice.date) } }">
        Ver {{ monthName(monthOf(invoice.date)).toLowerCase() }} de {{ yearOf(invoice.date) }}
      </RouterLink>
    </header>
    <p v-if="correction" class="notice">
      <span>Corregida por la <RouterLink :to="{ name: 'invoice', params: { id: correction.id } }">rectificativa {{ correction.number }}</RouterLink>.</span>
    </p>
    <p v-if="invoice.rectifies" class="notice">
      <span>Corrige la <RouterLink :to="{ name: 'invoice', params: { id: invoice.rectifies.invoiceId } }">factura {{ invoice.rectifies.number }}</RouterLink>. {{ invoice.rectifies.reason }}</span>
    </p>
    <div class="detail">
      <section class="side" aria-label="Resumen">
        <p class="total num">{{ formatEuro(totals.total) }}</p>
        <dl class="data">
          <div>
            <dt>Cliente</dt>
            <dd>
              <RouterLink v-if="clientId" :to="{ name: 'client', params: { id: clientId } }">{{ holder?.name }}</RouterLink>
              <template v-else>{{ holder?.name }}</template>
            </dd>
          </div>
          <div><dt>Fecha</dt><dd>{{ formatLongDate(invoice.date) }}</dd></div>
          <div><dt>Albaranes</dt><dd class="num">{{ totals.lineCount }}</dd></div>
        </dl>
        <div class="stack">
          <button type="button" class="btn btn--primary" @click="downloadPdf(invoice)">Descargar PDF</button>
          <button type="button" class="btn" @click="openPdf(invoice)">Abrir para imprimir</button>
          <RouterLink class="btn" :to="{ name: 'invoice-new', query: { cliente: clientId, fecha: invoice.date } }">
            {{ clientId ? 'Nueva factura para este cliente' : 'Nueva factura' }}
          </RouterLink>
          <RouterLink v-if="invoice.status === 'draft'" class="btn" :to="{ name: 'invoice-edit', params: { id: invoice.id } }">
            Editar borrador
          </RouterLink>
          <button v-else type="button" class="btn btn--quiet" @click="rectifying = invoice">Rectificar…</button>
        </div>
        <p v-if="invoice.status === 'issued'" class="small soft">
          Está finalizada: no cambia aunque edites el cliente o tus datos de emisor.
        </p>
      </section>
      <PdfPreview :invoice="invoice" />
    </div>
    <RectifyDialog />
  </div>
  <div v-else class="page">
    <div class="panel empty">
      <h1>Esta factura no existe</h1>
      <p>Puede que fuera un borrador eliminado.</p>
      <RouterLink class="btn" :to="{ name: 'invoices' }">Ver todas las facturas</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.detail { display: grid; grid-template-columns: 270px minmax(0, 700px); gap: var(--s6); align-items: start; }
.side { position: sticky; top: var(--s5); display: grid; gap: var(--s5); }
.total { font-size: var(--size-2xl); line-height: 1.1; font-weight: var(--weight-bold); font-stretch: 112%; }
.data { display: grid; gap: var(--s3); }
.data dt { font-size: var(--size-sm); color: var(--text-soft); }
.data dd { overflow-wrap: anywhere; }
.stack { display: grid; gap: var(--s2); }
.stack .btn { white-space: normal; }
@media (max-width: 1020px) { .detail { grid-template-columns: minmax(0, 1fr); } .side { position: static; } }
</style>
