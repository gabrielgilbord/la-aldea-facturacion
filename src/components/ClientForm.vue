<script setup lang="ts">
import { computed, nextTick, reactive, ref, useId } from 'vue'
import { emptyClient } from '@/domain/factories'
import type { Client } from '@/domain/types'
import { validateClient } from '@/domain/validation'
import { describeStorageError } from '@/data/repository'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'
import AppDialog from './AppDialog.vue'
import TextField from './TextField.vue'

const props = defineProps<{ client?: Client; initialName?: string }>()
const emit = defineEmits<{ close: []; saved: [client: Client] }>()
const data = useDataStore()
const ui = useUiStore()

const form = reactive<Client>(props.client ? { ...props.client } : { ...emptyClient(), name: props.initialName ?? '' })
const isDefault = ref(props.client ? data.settings.defaultClientId === props.client.id : !data.clients.length)
const attempted = ref(false)
const saving = ref(false)
const initial = JSON.stringify([form, isDefault.value])
const formId = useId()

const errors = computed(() =>
  Object.fromEntries((attempted.value ? validateClient(form) : []).map((error) => [error.field, error.message])))
const sameTaxId = computed(() => {
  const key = form.taxId.replace(/[\s.-]/g, '').toUpperCase()
  return key && data.clients.find((item) => item.id !== form.id && item.taxId.replace(/[\s.-]/g, '').toUpperCase() === key)
})

async function save() {
  attempted.value = true
  const first = validateClient(form)[0]
  if (first) {
    await nextTick()
    document.getElementById(first.field)?.focus()
    return
  }
  saving.value = true
  try {
    const saved = await data.saveClient({ ...form })
    const currentDefault = data.settings.defaultClientId
    if (isDefault.value && currentDefault !== saved.id) await data.saveSettings({ defaultClientId: saved.id })
    if (!isDefault.value && currentDefault === saved.id) await data.saveSettings({ defaultClientId: null })
    ui.ok(props.client ? 'Cliente guardado' : 'Cliente creado')
    emit('saved', saved)
  } catch (error) {
    ui.error(describeStorageError(error))
  } finally {
    saving.value = false
  }
}
async function close() {
  if (JSON.stringify([form, isDefault.value]) !== initial) {
    const result = await ui.ask({
      title: 'Cambios sin guardar', message: 'Si cierras ahora se pierden los cambios de este cliente.',
      confirm: 'Descartar cambios', cancel: 'Seguir editando', danger: true,
    })
    if (result !== 'confirm') return
  }
  emit('close')
}
</script>

<template>
  <AppDialog :title="client ? 'Editar cliente' : 'Nuevo cliente'" wide @close="close">
    <form :id="formId" class="form" novalidate @submit.prevent="save">
      <fieldset class="grid-2">
        <legend class="legend">Datos que aparecen en la factura</legend>
        <TextField id="cliente-nombre" v-model="form.name" class="span-2" label="Nombre o razón social" name="client-name" :error="errors['cliente-nombre']" />
        <div class="field">
          <TextField v-model="form.taxId" label="NIF/CIF" name="client-tax-id" spellcheck="false" />
          <p v-if="sameTaxId" class="field__warning">Ya lo tiene {{ sameTaxId.name }}.</p>
        </div>
        <TextField v-model="form.paymentTerms" label="Condiciones de pago" name="client-terms" placeholder="Pago mensual…" />
        <TextField v-model="form.address" class="span-2" label="Dirección" name="client-address" />
        <TextField v-model="form.postalCode" label="Código postal" name="client-postal-code" inputmode="numeric" />
        <TextField v-model="form.city" label="Municipio" name="client-city" />
        <TextField v-model="form.province" label="Provincia" name="client-province" />
        <TextField v-model="form.country" label="País" name="client-country" />
      </fieldset>
      <fieldset class="grid-2">
        <legend class="legend">Se rellena solo en cada factura</legend>
        <TextField v-model="form.usualReference" class="span-2" label="Referencia habitual" name="client-reference" placeholder="TIENDA NORTE…" hint="Línea destacada bajo el nombre del cliente." />
        <TextField v-model="form.usualConcept" label="Concepto habitual" name="client-concept" hint="Título de la primera columna." />
        <TextField v-model="form.usualCenter" label="Centro habitual" name="client-center" hint="Agrupa los albaranes de la tabla." />
      </fieldset>
      <fieldset class="grid-2">
        <legend class="legend">Solo para ti</legend>
        <TextField id="cliente-correo" v-model="form.email" label="Correo electrónico" name="client-email" type="email" spellcheck="false" :error="errors['cliente-correo']" />
        <TextField v-model="form.phone" label="Teléfono" name="client-phone" type="tel" />
        <TextField v-model="form.notes" class="span-2" label="Notas internas" name="client-notes" multiline />
        <label class="check"><input v-model="form.favorite" type="checkbox" name="client-favorite" /> Marcar como favorito</label>
        <label class="check"><input v-model="isDefault" type="checkbox" name="client-default" /> Usar en las facturas nuevas</label>
      </fieldset>
    </form>
    <footer class="foot">
      <button type="button" class="btn btn--quiet" @click="close">Cancelar</button>
      <button type="submit" :form="formId" class="btn btn--primary" :disabled="saving">{{ client ? 'Guardar cliente' : 'Crear cliente' }}</button>
    </footer>
  </AppDialog>
</template>

<style scoped>
.form { display: grid; gap: var(--s5); }
.legend { font-weight: var(--weight-bold); margin-bottom: var(--s3); }
.foot { display: flex; justify-content: flex-end; gap: var(--s2); margin-top: var(--s5); }
</style>
