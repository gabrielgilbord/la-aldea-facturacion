<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { rectifying } from '@/composables/useInvoiceActions'
import { describeStorageError } from '@/data/repository'
import { newRectification } from '@/domain/factories'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'
import AppDialog from './AppDialog.vue'
import TextField from './TextField.vue'

const data = useDataStore()
const ui = useUiStore()
const router = useRouter()
const kind = ref<'cancel' | 'replace'>('cancel')
const reason = ref('')
const error = ref('')
const close = () => {
  rectifying.value = null
  reason.value = ''
  error.value = ''
}

async function create() {
  if (!rectifying.value) return
  if (!reason.value.trim()) {
    error.value = 'Escribe el motivo: aparecerá en el documento.'
    document.getElementById('motivo')?.focus()
    return
  }
  try {
    const saved = await data.saveInvoice(newRectification(rectifying.value, kind.value, reason.value.trim()))
    close()
    ui.ok(`Borrador ${saved.number} creado`)
    await router.push({ name: 'invoice-edit', params: { id: saved.id } })
  } catch (failure) {
    ui.error(describeStorageError(failure))
  }
}
</script>

<template>
  <AppDialog v-if="rectifying" :title="`Rectificar la factura ${rectifying.number}`" @close="close">
    <form class="form" novalidate @submit.prevent="create">
      <p>La factura original se conserva tal cual. Se crea un borrador nuevo que la cita y que podrás revisar antes de finalizar.</p>
      <p v-if="data.rectifiedBy.has(rectifying.id)" class="notice">Ya la corrige la {{ data.rectifiedBy.get(rectifying.id)?.number }}.</p>
      <fieldset>
        <legend class="label">Qué necesitas</legend>
        <label class="option"><input v-model="kind" type="radio" name="kind" value="cancel" /><span><strong>Anularla</strong><br />Mismos albaranes con importes en negativo.</span></label>
        <label class="option"><input v-model="kind" type="radio" name="kind" value="replace" /><span><strong>Corregir datos</strong><br />Una copia para cambiar lo que esté mal.</span></label>
      </fieldset>
      <TextField id="motivo" v-model="reason" label="Motivo" name="reason" placeholder="Importe del albarán 0801 equivocado…" :error="error && !reason.trim() ? error : null" />
      <p class="small soft">Consulta con tu asesoría qué tipo de rectificación corresponde en tu caso.</p>
      <div class="buttons">
        <button type="button" class="btn btn--quiet" @click="close">Cancelar</button>
        <button type="submit" class="btn btn--primary">Crear rectificativa</button>
      </div>
    </form>
  </AppDialog>
</template>

<style scoped>
.form { display: grid; gap: var(--s4); }
.option { display: flex; gap: var(--s3); padding: var(--s2) 0; cursor: pointer; }
.option input { margin-top: 4px; accent-color: var(--accent); }
.buttons { display: flex; justify-content: flex-end; gap: var(--s2); }
</style>
