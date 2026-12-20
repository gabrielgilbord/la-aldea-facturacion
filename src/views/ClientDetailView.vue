<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ClientForm from '@/components/ClientForm.vue'
import InvoiceTable from '@/components/InvoiceTable.vue'
import RankList from '@/components/RankList.vue'
import RectifyDialog from '@/components/RectifyDialog.vue'
import SummaryStrip from '@/components/SummaryStrip.vue'
import { describeStorageError } from '@/data/repository'
import { formatEuro } from '@/domain/money'
import { formatDate, today, yearOf } from '@/domain/periods'
import { rankCenters, sumTotals } from '@/domain/stats'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const data = useDataStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const editing = ref(false)

const client = computed(() => data.clientById.get(String(route.params.id)) ?? null)
const invoices = computed(() => data.invoices.filter((invoice) => invoice.clientId === client.value?.id)
  .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number, 'es', { numeric: true })))
const summary = computed(() => {
  const issued = invoices.value.filter((invoice) => invoice.status === 'issued')
  const drafts = invoices.value.length - issued.length
  const year = yearOf(today())
  return [
    { label: `Facturado en ${year}`, value: formatEuro(sumTotals(issued.filter((invoice) => yearOf(invoice.date) === year))) },
    { label: 'Facturado en total', value: formatEuro(sumTotals(issued)), note: `${issued.length} ${issued.length === 1 ? 'finalizada' : 'finalizadas'}` },
    { label: 'Borradores', value: String(drafts), note: drafts ? 'por finalizar' : 'Nada pendiente' },
    { label: 'Última factura', value: formatDate(invoices.value[0]?.date ?? ''), note: invoices.value[0]?.number || 'Sin número' },
  ]
})
const centers = computed(() => rankCenters(invoices.value).slice(0, 8))
const isDefault = computed(() => Boolean(client.value) && data.settings.defaultClientId === client.value?.id)
const details = computed(() => {
  const item = client.value
  if (!item) return []
  const place = [item.address, [item.postalCode, item.city].filter(Boolean).join(' '), item.province, item.country]
  const entries: [string, string][] = [
    ['NIF/CIF', item.taxId], ['Dirección', place.filter(Boolean).join(', ')],
    ['Condiciones de pago', item.paymentTerms], ['Correo electrónico', item.email], ['Teléfono', item.phone],
    ['Referencia habitual', item.usualReference], ['Concepto habitual', item.usualConcept],
    ['Centro habitual', item.usualCenter], ['Notas internas', item.notes],
  ]
  return entries.filter(([, value]) => value)
})

async function toggleDefault() {
  try {
    await data.saveSettings({ defaultClientId: isDefault.value ? null : client.value!.id })
    ui.ok(isDefault.value ? 'Las facturas nuevas empezarán con este cliente' : 'Las facturas nuevas empezarán sin cliente')
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
async function remove() {
  const target = client.value!
  const result = await ui.ask({
    title: `Eliminar a ${target.name}`, danger: true, confirm: 'Eliminar cliente', cancel: 'Conservar',
    message: invoices.value.length
      ? 'Sus facturas y borradores se conservan con los datos que ya tienen. El cliente dejará de aparecer al crear facturas nuevas.'
      : 'Se borra para siempre.',
  })
  if (result !== 'confirm') return
  try {
    await data.deleteClient(target.id)
    ui.ok('Cliente eliminado')
    await router.push({ name: 'clients' })
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
</script>

<template>
  <div v-if="client" class="page">
    <header class="page__head">
      <div class="actions">
        <h1>{{ client.name }}</h1>
        <span v-if="isDefault" class="tag tag--issued">Predeterminado</span>
      </div>
      <div class="actions">
        <button type="button" class="btn" @click="editing = true">Editar</button>
        <RouterLink class="btn btn--primary" :to="{ name: 'invoice-new', query: { cliente: client.id } }">Nueva factura</RouterLink>
      </div>
    </header>
    <SummaryStrip v-if="invoices.length" :items="summary" />
    <section class="panel panel--body" aria-label="Datos del cliente">
      <dl v-if="details.length" class="details">
        <div v-for="[term, value] in details" :key="term"><dt>{{ term }}</dt><dd>{{ value }}</dd></div>
      </dl>
      <p v-else class="soft">Este cliente solo tiene nombre. Edítalo para completar sus datos fiscales.</p>
      <div class="actions foot">
        <button type="button" class="btn" @click="toggleDefault">{{ isDefault ? 'Dejar de usar por defecto' : 'Usar en las facturas nuevas' }}</button>
        <button type="button" class="btn btn--quiet remove" @click="remove">Eliminar cliente</button>
      </div>
    </section>
    <section v-if="centers.length > 1" class="block" aria-labelledby="centros-cliente">
      <div><h2 id="centros-cliente">Centros de trabajo</h2><p class="small soft">Suma de albaranes en facturas finalizadas, antes de gastos e impuestos.</p></div>
      <div class="panel panel--body"><RankList :items="centers" one="vez" many="veces" /></div>
    </section>
    <section class="block" aria-labelledby="facturas-cliente">
      <h2 id="facturas-cliente">Facturas</h2>
      <div v-if="invoices.length" class="panel"><InvoiceTable :invoices="invoices" :caption="`Facturas de ${client.name}`" /></div>
      <p v-else class="soft">Todavía no hay facturas para este cliente.</p>
    </section>
    <ClientForm v-if="editing" :client="client" @close="editing = false" @saved="editing = false" />
    <RectifyDialog />
  </div>
  <div v-else class="page">
    <div class="panel empty">
      <h1>Este cliente no existe</h1>
      <RouterLink class="btn" :to="{ name: 'clients' }">Ver clientes</RouterLink>
    </div>
  </div>
</template>

<style scoped>
h1 { overflow-wrap: anywhere; }
.details { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--s4) var(--s5); }
.details dt { font-size: var(--size-sm); color: var(--text-soft); }
.details dd { overflow-wrap: anywhere; white-space: pre-line; }
.foot { margin-top: var(--s5); justify-content: space-between; }
.remove { color: var(--danger); }
.block { display: grid; gap: var(--s3); }
</style>
