<script setup lang="ts">
import { ref } from 'vue'
import { describeStorageError } from '@/data/repository'
import { parseAccess } from '@/import/ai'
import { useReceiptsStore } from '@/stores/receipts'
import { useUiStore } from '@/stores/ui'

const store = useReceiptsStore()
const ui = useUiStore()
/** Abierto al entrar solo si aún no está activada. */
const startsOpen = !store.ai
const text = ref('')
const error = ref('')
const checking = ref(false)

async function save() {
  error.value = ''
  const access = parseAccess(text.value)
  if (!access) {
    error.value = 'Eso no es una clave de Claude: empiezan por «sk-ant-». Cópiala entera.'
    return
  }
  checking.value = true
  try {
    await store.setAi(access)
    text.value = ''
    ui.ok('Lectura con IA activada')
  } catch (cause) {
    error.value = cause instanceof Error && cause.name === 'AiError' ? cause.message : describeStorageError(cause)
  } finally {
    checking.value = false
  }
}
async function remove() {
  const answer = await ui.ask({
    title: 'Desactivar la lectura con IA', message: 'Las fotos dejarán de enviarse y solo se leerán albaranes impresos.', confirm: 'Desactivar', danger: true,
  })
  if (answer !== 'confirm') return
  try {
    await store.setAi(null)
  } catch (cause) {
    ui.error(describeStorageError(cause))
  }
}
</script>

<template>
  <details class="panel ai" :open="startsOpen">
    <summary>Lectura con IA <span class="soft">· {{ store.ai ? 'activada' : 'sin activar' }}</span></summary>
    <div class="ai__body">
      <template v-if="store.ai">
        <p v-if="store.ai.url">Lee el servicio gratuito de Cloudflare, hasta su límite diario. Comprueba siempre los precios con la foto.</p>
        <p v-else>Lee Claude con el saldo de API de tu cuenta. Comprueba los precios con la foto antes de facturar.</p>
        <div><button type="button" class="btn" @click="remove">Desactivar</button></div>
      </template>
      <form v-else class="ai__body" novalidate @submit.prevent="save">
        <p>Hace falta para leer albaranes escritos a mano. Al activarla, <strong>cada foto que subas se envía entera a Anthropic</strong>, con los datos que se vean en ella: NIF, teléfono y cliente. La conserva 30 días.</p>
        <ol class="ai__steps">
          <li>En claude.ai, entra en Ajustes → Facturación y vincula los créditos de API de tu plan Max.</li>
          <li>En <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener noreferrer">platform.claude.com</a>, crea una clave en esa misma organización.</li>
          <li>Pégala aquí.</li>
        </ol>
        <div class="field">
          <label for="clave-ia">Clave de Claude</label>
          <input id="clave-ia" v-model="text" class="input" type="password" autocomplete="off" spellcheck="false" :aria-invalid="Boolean(error)" aria-describedby="clave-ia-error" />
          <p class="field__hint">Se guarda solo en este navegador. No la compartas: quien la tenga puede gastar tu saldo. También sirve el enlace del lector gratuito de Cloudflare.</p>
          <p v-if="error" id="clave-ia-error" class="field__error" role="alert">{{ error }}</p>
        </div>
        <div><button type="submit" class="btn btn--primary" :disabled="checking">{{ checking ? 'Comprobando…' : 'Activar la lectura con IA' }}</button></div>
      </form>
    </div>
  </details>
</template>

<style scoped>
.ai summary { padding: var(--s4) var(--s5); font-weight: var(--weight-medium); cursor: pointer; }
.ai > .ai__body { padding: 0 var(--s5) var(--s5); }
.ai__body { display: grid; gap: var(--s3); max-width: 68ch; }
.ai__steps { margin: 0; padding-left: var(--s5); display: grid; gap: var(--s1); list-style: decimal; }
</style>
