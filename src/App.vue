<script setup lang="ts">
import { CircleQuestionMark, FileUp, Files, House, Plus, Settings, Users } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import ConfirmHost from './components/ConfirmHost.vue'
import PeriodNav from './components/PeriodNav.vue'
import ToastHost from './components/ToastHost.vue'
import logoUrl from './assets/logo-la-aldea.png'
import { describeStorageError } from './data/repository'
import { useDataStore } from './stores/data'

const data = useDataStore()
const route = useRoute()
const failure = ref('')

const links = [
  { name: 'home', label: 'Inicio', icon: House, also: [] as string[] },
  { name: 'invoices', label: 'Facturas', icon: Files, also: ['invoice'] },
  { name: 'import', label: 'Albaranes', icon: FileUp, also: [] },
  { name: 'clients', label: 'Clientes', icon: Users, also: ['client'] },
  { name: 'settings', label: 'Ajustes', icon: Settings, also: [] },
]
const help = { name: 'help', label: 'Ayuda', icon: CircleQuestionMark, also: [] as string[] }
const current = computed(() => String(route.name))

async function load() {
  failure.value = ''
  try {
    await data.load()
    // Pide al navegador que no borre los datos cuando falte espacio.
    void navigator.storage?.persist?.()
  } catch (error) {
    failure.value = describeStorageError(error)
  }
}
onMounted(load)
const skip = () => document.getElementById('contenido')?.focus()
</script>

<template>
  <button type="button" class="skip" @click="skip">Saltar al contenido</button>
  <div class="shell">
    <header class="side">
      <RouterLink class="side__brand" :to="{ name: 'home' }" aria-label="M La Aldea, ir al inicio"><img :src="logoUrl" width="560" height="345" alt="" /></RouterLink>
      <RouterLink class="btn btn--primary side__new" :to="{ name: 'invoice-new' }"><Plus :size="18" aria-hidden="true" /> Nueva factura</RouterLink>
      <nav class="side__nav" aria-label="Principal">
        <RouterLink
          v-for="link in [...links, help]" :key="link.name" class="nav" :to="{ name: link.name, params: {} }"
          :class="{ 'nav--active': current === link.name || link.also.includes(current) }" :aria-current="current === link.name ? 'page' : undefined"
        ><component :is="link.icon" :size="18" aria-hidden="true" /> {{ link.label }}</RouterLink>
      </nav>
      <PeriodNav v-if="data.ready && data.invoices.length" class="side__periods" />
      <p class="side__foot small soft">Tus datos se guardan solo en este navegador.</p>
    </header>
    <header class="top">
      <RouterLink :to="{ name: 'home' }" aria-label="M La Aldea, ir al inicio"><img :src="logoUrl" width="560" height="345" alt="" /></RouterLink>
      <RouterLink class="top__help" :to="{ name: 'help' }"><CircleQuestionMark :size="18" aria-hidden="true" /> Ayuda</RouterLink>
    </header>
    <main id="contenido" tabindex="-1">
      <div v-if="failure" class="page">
        <div class="notice notice--error" role="alert"><span>{{ failure }}</span><button type="button" class="btn" @click="load">Reintentar</button></div>
      </div>
      <RouterView v-else-if="data.ready" v-slot="{ Component }">
        <p v-if="data.settings.demo && current !== 'settings'" class="demo small">
          Estás viendo datos de prueba ficticios. <RouterLink :to="{ name: 'settings', query: { ir: 'datos' } }">Borrarlos y empezar con los tuyos</RouterLink>
        </p>
        <component :is="Component" />
      </RouterView>
      <p v-else class="page soft" role="status">Abriendo tus facturas…</p>
    </main>
    <nav class="tabs" aria-label="Principal">
      <RouterLink
        v-for="link in links" :key="link.name" class="tab" :to="{ name: link.name, params: {} }"
        :class="{ 'tab--active': current === link.name || link.also.includes(current) }"
      ><component :is="link.icon" :size="20" aria-hidden="true" />{{ link.label }}</RouterLink>
      <RouterLink class="tab tab--new" :to="{ name: 'invoice-new' }" :class="{ 'tab--active': current === 'invoice-new' }"><Plus :size="20" aria-hidden="true" />Nueva</RouterLink>
    </nav>
  </div>
  <ConfirmHost />
  <ToastHost />
</template>

<style scoped>
.shell { display: grid; grid-template-columns: var(--sidebar) minmax(0, 1fr); min-height: 100dvh; }
main { min-width: 0; outline: none; }
.side {
  position: sticky; top: 0; height: 100dvh; overflow-y: auto; display: flex; flex-direction: column; gap: var(--s4);
  padding: var(--s5) var(--s3) var(--s4); border-right: 1.5px solid var(--negro); background: var(--amarillo);
}
.side__brand { display: block; margin: 0 var(--s3); }
.side__brand img { display: block; width: 100%; height: auto; }
.side .soft { color: #4a4410; }
.top { display: none; }
.side__nav { display: grid; gap: 2px; }
.side__periods { flex: 1; }
.side__foot { margin-top: auto; padding: 0 var(--s3); }
.nav { display: flex; align-items: center; gap: var(--s3); min-height: 38px; border: 1.5px solid transparent; padding: 0 var(--s3); border-radius: var(--radius); color: var(--text); text-decoration: none; }
.nav:hover { background: rgb(23 21 15 / 9%); }
.nav--active, .nav--active:hover { background: var(--surface); border-color: var(--negro); font-weight: var(--weight-bold); }
.demo { padding: var(--s2) var(--s5); background: var(--negro); color: #fff; }
.demo a { color: inherit; font-weight: var(--weight-medium); }
.tabs { display: none; }
@media (max-width: 760px) {
  .shell { grid-template-columns: minmax(0, 1fr); padding-bottom: calc(60px + env(safe-area-inset-bottom)); }
  .side { display: none; }
  .top { display: flex; align-items: center; justify-content: space-between; padding: var(--s2) var(--s4); background: var(--amarillo); border-bottom: 1.5px solid var(--negro); }
  .top img { display: block; width: 92px; height: auto; }
  .top__help { display: inline-flex; align-items: center; gap: var(--s1); min-height: 44px; color: var(--negro); }
  .tabs {
    position: fixed; z-index: calc(var(--z-bar) + 1); inset: auto 0 0; display: grid; grid-template-columns: repeat(6, 1fr); height: calc(60px + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom); background: var(--surface); border-top: 1.5px solid var(--negro);
  }
  .tab { display: grid; place-content: center; justify-items: center; gap: 2px; font-size: var(--size-xs); color: var(--text-soft); text-decoration: none; }
  .tab--active { color: var(--accent); font-weight: var(--weight-bold); }
  .tab--new { order: 0; color: var(--accent); }
}
</style>
