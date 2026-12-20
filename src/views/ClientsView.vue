<script setup lang="ts">
import { Star } from '@lucide/vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ClientForm from '@/components/ClientForm.vue'
import { describeStorageError } from '@/data/repository'
import { formatEuro } from '@/domain/money'
import { formatDate, today, yearOf } from '@/domain/periods'
import { matches } from '@/domain/search'
import { rankClients } from '@/domain/stats'
import type { Client } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const data = useDataStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const creating = ref(false)
const query = computed({
  get: () => String(route.query.q ?? ''),
  set: (value) => void router.replace({ query: { q: value || undefined } }),
})

/** Número de facturas y fecha de la última, por cliente. */
const activity = computed(() => {
  const result = new Map<string, { count: number; last: string }>()
  for (const { clientId, date } of data.invoices) {
    if (!clientId) continue
    const current = result.get(clientId) ?? { count: 0, last: '' }
    result.set(clientId, { count: current.count + 1, last: date > current.last ? date : current.last })
  }
  return result
})
const year = yearOf(today())
const billed = computed(() => new Map(
  rankClients(data.invoices.filter((invoice) => yearOf(invoice.date) === year), (invoice) => invoice.client?.name ?? '')
    .map((item) => [item.key, item.total]),
))
const visible = computed(() => data.clients
  .filter((client) => matches(query.value, client.name, client.taxId, client.city, client.usualReference, client.email))
  .map((client) => {
    const own = activity.value.get(client.id)
    return {
      client,
      total: billed.value.get(client.id) ?? 0,
      summary: own ? `${own.count === 1 ? '1 factura' : `${own.count} facturas`}, última el ${formatDate(own.last)}` : 'Sin facturas',
    }
  }))

async function toggleFavorite(client: Client) {
  try {
    await data.saveClient({ ...client, favorite: !client.favorite })
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
function onSaved(client: Client) {
  creating.value = false
  void router.push({ name: 'client', params: { id: client.id } })
}
</script>

<template>
  <div class="page">
    <header class="page__head">
      <div>
        <h1>Clientes</h1>
        <p v-if="data.clients.length" class="soft">{{ data.clients.length === 1 ? '1 cliente guardado' : `${data.clients.length} clientes guardados, los favoritos primero` }}</p>
      </div>
      <button type="button" class="btn btn--primary" @click="creating = true">Nuevo cliente</button>
    </header>
    <template v-if="data.clients.length">
      <div class="field search" role="search">
        <label for="buscar-cliente">Buscar</label>
        <input
          id="buscar-cliente" v-model="query" class="input" type="search" name="search" autocomplete="off" spellcheck="false"
          placeholder="Nombre, NIF o municipio…"
        />
      </div>
      <ul v-if="visible.length" class="panel">
        <li v-for="{ client, summary, total } in visible" :key="client.id" class="row">
          <button
            type="button" class="icon-btn" :class="{ star: client.favorite }" :aria-pressed="client.favorite"
            :aria-label="`Favorito: ${client.name}`" @click="toggleFavorite(client)"
          ><Star :size="18" :fill="client.favorite ? 'currentColor' : 'none'" aria-hidden="true" /></button>
          <div class="row__main">
            <RouterLink class="row__name" :to="{ name: 'client', params: { id: client.id } }">{{ client.name }}</RouterLink>
            <span v-if="data.settings.defaultClientId === client.id" class="tag tag--issued">Predeterminado</span>
            <p class="small soft">{{ [client.taxId, client.city].filter(Boolean).join(', ') || 'Sin datos fiscales' }}</p>
            <p v-if="client.paymentTerms" class="small soft">{{ client.paymentTerms }}</p>
          </div>
          <div class="row__count">
            <p><strong class="num">{{ formatEuro(total) }}</strong> <span class="small soft">en {{ year }}</span></p>
            <p class="small soft">{{ summary }}</p>
          </div>
          <RouterLink class="btn" :to="{ name: 'invoice-new', query: { cliente: client.id } }" :aria-label="`Facturar a ${client.name}`">Facturar</RouterLink>
        </li>
      </ul>
      <div v-else class="panel empty"><h2>Ningún cliente coincide</h2><p>Revisa el texto o crea un cliente nuevo.</p></div>
    </template>
    <div v-else class="panel empty">
      <h2>Aún no hay clientes</h2>
      <p>Guarda sus datos una vez y aparecerán solos en cada factura.</p>
      <button type="button" class="btn btn--primary" @click="creating = true">Crear el primer cliente</button>
    </div>
    <ClientForm v-if="creating" @close="creating = false" @saved="onSaved" />
  </div>
</template>

<style scoped>
.search { max-width: 420px; }
.row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: var(--s3) var(--s4); padding: var(--s3) var(--s4); }
.row + .row { border-top: 1px solid var(--border); }
.row__name { margin-right: var(--s2); color: var(--text); font-weight: var(--weight-bold); text-decoration: none; overflow-wrap: anywhere; }
.row__name:hover { color: var(--accent); text-decoration: underline; }
.row__count { text-align: right; }
.star { color: #7a6a00; }
@media (max-width: 760px) {
  .row { grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--s1) var(--s2); padding: var(--s3); }
  .row__count { grid-column: 2 / -1; grid-row: 2; text-align: left; }
}
</style>
