<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { loadReceiptFile } from '@/data/repository'
import { formatAmount } from '@/domain/money'
import { doubtfulFields, type Issue } from '@/domain/receipts/checks'
import { parseCents } from '@/domain/receipts/quantities'
import { RECEIPT_FIELDS, type Receipt, type ReceiptData, type ReceiptField } from '@/domain/receipts/types'
import QuantityInput from './QuantityInput.vue'

const props = defineProps<{ receipt: Receipt; issues: Issue[]; position: number }>()
const emit = defineEmits<{ save: [field: ReceiptField, value: ReceiptData[ReceiptField]]; discard: [] }>()

/** Copia local: se edita y cada cambio confirmado se guarda enseguida. */
const draft = ref<ReceiptData>(structuredClone(props.receipt.data))
// Solo se refresca lo que ha cambiado: guardar un campo no toca lo que se está escribiendo en otro.
watch(() => props.receipt.data, (data, old) => {
  for (const field of RECEIPT_FIELDS) if (data[field] !== old[field]) Object.assign(draft.value, { [field]: data[field] })
})

const doubtful = computed(() => doubtfulFields(props.receipt.data))
const flagged = (field: ReceiptField) => doubtful.value.has(field) || props.issues.some((issue) => issue.field === field)
/** Los datos vacíos ya se ven en rojo; aquí solo lo que no se ve a simple vista. */
const messages = computed(() => props.issues.filter((issue) => !issue.message.startsWith('Falta')))
const unsure = computed(() => props.receipt.status === 'extracted' && doubtful.value.size > 0)
const commit = (field: ReceiptField) => emit('save', field, draft.value[field])

// La foto se carga aparte: no se guarda en memoria con el resto de datos.
const imageUrl = ref('')
const isImage = computed(() => props.receipt.fileType.startsWith('image/'))
async function loadImage() {
  const file = await loadReceiptFile(props.receipt.id)
  if (file) imageUrl.value = URL.createObjectURL(new Blob([file.bytes], { type: file.type }))
}
void loadImage()
onBeforeUnmount(() => { if (imageUrl.value) URL.revokeObjectURL(imageUrl.value) })

const id = (name: string) => `${props.receipt.id}-${name}`
</script>

<template>
  <article class="receipt" :aria-label="`Albarán ${position}`">
    <a v-if="imageUrl" class="receipt__image" :href="imageUrl" target="_blank" rel="noopener" :aria-label="`Ver en grande la foto del albarán ${position}`">
      <img v-if="isImage" :src="imageUrl" alt="" />
      <span v-else class="small">Abrir</span>
    </a>
    <span v-else class="receipt__image" aria-hidden="true" />
    <div class="receipt__body">
      <div class="receipt__fields">
        <div class="field">
          <label :for="id('numero')">Nº de albarán</label>
          <input :id="id('numero')" v-model.trim="draft.number" class="input receipt__number" :class="{ 'input--doubtful': flagged('number') }" autocomplete="off" spellcheck="false" @change="commit('number')" />
        </div>
        <div class="field">
          <label :for="id('tienda')">Tienda</label>
          <input :id="id('tienda')" v-model.trim="draft.station" class="input" :class="{ 'input--doubtful': flagged('station') }" list="tiendas-conocidas" autocomplete="off" spellcheck="false" @change="commit('station')" />
        </div>
        <div class="field">
          <label :for="id('precio')">Precio</label>
          <QuantityInput :id="id('precio')" v-model="draft.total" :parse="parseCents" :format="formatAmount" unit="€" :doubtful="flagged('total')" @commit="commit('total')" />
        </div>
      </div>
      <p v-for="issue in messages" :key="issue.message" class="field__error">{{ issue.message }}</p>
      <p v-for="note in receipt.notes" :key="note" class="field__warning">{{ note }}</p>
      <p v-if="unsure" class="field__hint">Comprueba lo marcado en rojo con la foto.</p>
    </div>
    <button type="button" class="icon-btn" :aria-label="`Quitar el albarán ${position}`" @click="emit('discard')"><X :size="18" aria-hidden="true" /></button>
  </article>
</template>

<style scoped>
.receipt { display: grid; grid-template-columns: 168px minmax(0, 1fr) auto; gap: var(--s4); align-items: center; padding: var(--s3) var(--s4); }
.receipt__image { display: grid; grid-template: 100% / 100%; place-items: center; width: 168px; height: 104px; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: var(--surface-soft); }
.receipt__image img { display: block; width: 100%; height: 100%; object-fit: contain; }
.receipt__body { display: grid; gap: var(--s1); min-width: 0; }
.receipt__fields { display: grid; gap: var(--s3); grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr) minmax(0, 1fr); }
.receipt__number { font-weight: var(--weight-bold); }
@media (max-width: 760px) {
  .receipt { grid-template-columns: minmax(0, 1fr) auto; gap: var(--s3); padding: var(--s3); align-items: start; }
  .receipt__image { width: 100%; height: 150px; }
  .receipt__body { grid-column: 1 / -1; grid-row: 2; }
  .receipt__fields { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s2); }
  .receipt__fields > :nth-child(2) { grid-column: 1 / -1; grid-row: 1; }
}
</style>
