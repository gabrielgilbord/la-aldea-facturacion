<script setup lang="ts">
import { Plus, Trash2, X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { loadReceiptFile } from '@/data/repository'
import { formatAmount, formatRate } from '@/domain/money'
import type { Issue } from '@/domain/receipts/checks'
import { doubtfulFields } from '@/domain/receipts/checks'
import {
  formatLitres, formatUnitPrice, parseCents, parseLitres, parsePercent, parseUnitPrice,
} from '@/domain/receipts/quantities'
import { stationDisplayName } from '@/domain/receipts/stations'
import { BRANDS, BRAND_NAMES, type Receipt, type ReceiptData } from '@/domain/receipts/types'
import QuantityInput from './QuantityInput.vue'

const props = defineProps<{ receipt: Receipt; issues: Issue[] }>()
const emit = defineEmits<{ save: [data: ReceiptData, touched: string[]]; discard: [] }>()

/** Copia local: se edita y cada cambio confirmado se guarda enseguida. */
const draft = ref<ReceiptData>(structuredClone(props.receipt.data))
watch(() => props.receipt.data, (data) => { draft.value = structuredClone(data) })

const doubtful = computed(() => doubtfulFields(props.receipt.data))
const errors = computed(() => props.issues.filter((issue) => issue.level === 'error'))
const warnings = computed(() => props.issues.filter((issue) => issue.level === 'warning'))
const flagged = (field: string) => doubtful.value.has(field) || props.issues.some((issue) => issue.field === field && issue.level === 'error')
const hint = (field: keyof ReceiptData['confidence']) => {
  const value = props.receipt.data.confidence[field]
  return value >= 100 ? 'Revisado a mano' : `Confianza de la lectura: ${value} %`
}
const invoiceName = computed(() =>
  draft.value.brand && draft.value.station.trim() ? stationDisplayName(draft.value.brand, draft.value.station) : '')

/** Copia sin el proxy de Vue: `structuredClone` no acepta objetos reactivos. */
const plainCopy = (data: ReceiptData): ReceiptData => JSON.parse(JSON.stringify(data)) as ReceiptData
const commit = (...fields: string[]) => emit('save', plainCopy(draft.value), fields)

function addLine() {
  draft.value.lines.push({
    product: '', litres: null, unitPrice: null, amount: null,
    confidence: { product: 100, litres: 100, unitPrice: 100, amount: 100 },
  })
  commit()
}
function removeLine(index: number) {
  draft.value.lines.splice(index, 1)
  commit()
}
function addTax() {
  draft.value.taxes.push({ label: 'IGIC', rate: null, amount: null })
  commit('taxes')
}
function removeTax(index: number) {
  draft.value.taxes.splice(index, 1)
  commit('taxes')
}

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
const methods = { 'pdf-text': 'texto del PDF', ocr: 'lectura de la foto', manual: 'escrito a mano' }
</script>

<template>
  <article class="receipt panel" :class="{ 'receipt--error': errors.length }" :aria-labelledby="id('titulo')">
    <a v-if="imageUrl" class="receipt__image" :href="imageUrl" target="_blank" rel="noopener" title="Abrir la imagen en grande">
      <img v-if="isImage" :src="imageUrl" :alt="`Imagen de ${receipt.fileName}`" />
      <span v-else>Abrir el archivo</span>
    </a>
    <div class="receipt__body">
      <header class="receipt__head">
        <h3 :id="id('titulo')">{{ receipt.fileName }}</h3>
        <span class="small soft">{{ methods[receipt.method] }}</span>
        <button type="button" class="btn btn--quiet btn--sm" @click="emit('discard')"><X :size="16" aria-hidden="true" /> Descartar</button>
      </header>

      <ul v-if="errors.length || warnings.length" class="receipt__issues">
        <li v-for="issue in errors" :key="issue.message" class="issue issue--error">{{ issue.message }}</li>
        <li v-for="issue in warnings" :key="issue.message" class="issue">{{ issue.message }}</li>
      </ul>

      <div class="receipt__grid">
        <div class="field">
          <label :for="id('tipo')">Documento</label>
          <select :id="id('tipo')" v-model="draft.kind" class="input" :class="{ 'input--doubtful': flagged('kind') }" :title="hint('kind')" @change="commit('kind')">
            <option value="albaran">Albarán</option>
            <option value="factura">Factura de proveedor</option>
          </select>
        </div>
        <div class="field">
          <label :for="id('numero')">Número</label>
          <input :id="id('numero')" v-model.trim="draft.number" class="input" :class="{ 'input--doubtful': flagged('number') }" :title="hint('number')" autocomplete="off" @change="commit('number')" />
        </div>
        <div class="field">
          <label :for="id('fecha')">Fecha</label>
          <input :id="id('fecha')" v-model="draft.date" class="input" type="date" :class="{ 'input--doubtful': flagged('date') }" :title="hint('date')" @change="commit('date')" />
        </div>
        <div class="field">
          <label :for="id('marca')">Marca</label>
          <select :id="id('marca')" v-model="draft.brand" class="input" :class="{ 'input--doubtful': flagged('brand') }" :title="hint('brand')" @change="commit('brand')">
            <option :value="null">Sin identificar</option>
            <option v-for="brand in BRANDS" :key="brand" :value="brand">{{ BRAND_NAMES[brand] }}</option>
          </select>
        </div>
        <div class="field receipt__station">
          <label :for="id('estacion')">Estación</label>
          <input :id="id('estacion')" v-model="draft.station" class="input" :class="{ 'input--doubtful': flagged('station') }" :title="hint('station')" autocomplete="off" @change="commit('station')" />
          <p class="field__hint">En la factura: <strong>{{ invoiceName || '—' }}</strong></p>
        </div>
        <div class="field">
          <label :for="id('matricula')">Matrícula <span class="soft">(si aparece)</span></label>
          <input :id="id('matricula')" v-model.trim="draft.plate" class="input" :class="{ 'input--doubtful': draft.plate && flagged('plate') }" :title="hint('plate')" autocomplete="off" @change="commit('plate')" />
        </div>
      </div>

      <table class="receipt__lines">
        <caption class="label">Productos</caption>
        <thead><tr><th scope="col">Producto</th><th scope="col">Litros</th><th scope="col">Precio/litro</th><th scope="col">Importe</th><th><span class="visually-hidden">Quitar</span></th></tr></thead>
        <tbody>
          <tr v-for="(line, index) in draft.lines" :key="index">
            <td><input v-model="line.product" class="input" :class="{ 'input--doubtful': flagged(`line-${index}-product`) }" :aria-label="`Producto ${index + 1}`" @change="commit(`line-${index}-product`)" /></td>
            <td><QuantityInput v-model="line.litres" :parse="parseLitres" :format="formatLitres" unit="L" :doubtful="flagged(`line-${index}-litres`)" :aria-label="`Litros ${index + 1}`" @commit="commit(`line-${index}-litres`)" /></td>
            <td><QuantityInput v-model="line.unitPrice" :parse="parseUnitPrice" :format="formatUnitPrice" unit="€" :doubtful="flagged(`line-${index}-unitPrice`)" :aria-label="`Precio por litro ${index + 1}`" @commit="commit(`line-${index}-unitPrice`)" /></td>
            <td><QuantityInput v-model="line.amount" :parse="parseCents" :format="formatAmount" unit="€" :doubtful="flagged(`line-${index}-amount`)" :aria-label="`Importe ${index + 1}`" @commit="commit(`line-${index}-amount`)" /></td>
            <td><button type="button" class="icon-btn" :aria-label="`Quitar el producto ${index + 1}`" @click="removeLine(index)"><Trash2 :size="16" /></button></td>
          </tr>
          <tr v-if="!draft.lines.length"><td colspan="5" class="small soft">No se ha leído ningún producto.</td></tr>
        </tbody>
      </table>
      <button type="button" class="link-btn" @click="addLine"><Plus :size="16" aria-hidden="true" /> Añadir producto</button>

      <div class="receipt__totals">
        <div class="field">
          <label :for="id('base')">Base</label>
          <QuantityInput :id="id('base')" v-model="draft.base" :parse="parseCents" :format="formatAmount" unit="€" :doubtful="draft.taxes.length > 0 && flagged('base')" :title="hint('base')" @commit="commit('base')" />
        </div>
        <div v-for="(tax, index) in draft.taxes" :key="index" class="field receipt__tax">
          <span class="label">Impuesto</span>
          <div class="receipt__tax-row">
            <input v-model="tax.label" class="input" :aria-label="`Nombre del impuesto ${index + 1}`" @change="commit('taxes')" />
            <QuantityInput v-model="tax.rate" :parse="parsePercent" :format="formatRate" unit="%" :doubtful="flagged('taxes')" :aria-label="`Tipo del impuesto ${index + 1}`" @commit="commit('taxes')" />
            <QuantityInput v-model="tax.amount" :parse="parseCents" :format="formatAmount" unit="€" :doubtful="flagged('taxes')" :aria-label="`Cuota del impuesto ${index + 1}`" @commit="commit('taxes')" />
            <button type="button" class="icon-btn" :aria-label="`Quitar el impuesto ${index + 1}`" @click="removeTax(index)"><Trash2 :size="16" /></button>
          </div>
        </div>
        <div class="field">
          <label :for="id('total')">Total del albarán</label>
          <QuantityInput :id="id('total')" v-model="draft.total" :parse="parseCents" :format="formatAmount" unit="€" :doubtful="flagged('total')" :title="hint('total')" @commit="commit('total')" />
        </div>
      </div>
      <button type="button" class="link-btn" @click="addTax"><Plus :size="16" aria-hidden="true" /> Añadir impuesto</button>

      <details v-if="receipt.rawText" class="receipt__raw">
        <summary class="small">Ver el texto leído</summary>
        <pre>{{ receipt.rawText }}</pre>
      </details>
    </div>
  </article>
</template>

<style scoped>
.receipt { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: var(--s4); padding: var(--s4); }
.receipt--error { border-color: var(--danger); }
.receipt__image { display: block; align-self: start; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: var(--surface-soft); }
.receipt__image img { display: block; width: 100%; height: auto; max-height: 360px; object-fit: contain; }
.receipt__image span { display: block; padding: var(--s4); }
.receipt__body { display: grid; gap: var(--s3); min-width: 0; }
.receipt__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2) var(--s3); }
.receipt__head h3 { font-size: var(--size-md, 15px); overflow-wrap: anywhere; }
.receipt__head .btn { margin-left: auto; }
.btn--sm { min-height: 32px; padding: 0 var(--s2); }
.receipt__issues { display: grid; gap: var(--s1); margin: 0; padding: 0; list-style: none; }
.issue { padding: var(--s1) var(--s3); border-radius: var(--radius); background: var(--pending-soft); border: 1px solid var(--pending-border); font-size: var(--size-sm); }
.issue--error { background: var(--danger-soft); border-color: var(--danger); color: var(--danger); font-weight: var(--weight-medium); }
.receipt__grid { display: grid; gap: var(--s3); grid-template-columns: repeat(3, minmax(0, 1fr)); }
.receipt__station { grid-column: span 2; }
.receipt__lines { width: 100%; border-collapse: collapse; }
.receipt__lines caption { text-align: left; padding-bottom: var(--s1); }
.receipt__lines th { text-align: left; font-size: var(--size-sm); font-weight: var(--weight-medium); color: var(--text-soft); padding: 0 var(--s1) var(--s1); }
.receipt__lines td { padding: 2px var(--s1); }
.receipt__lines td:first-child { width: 36%; }
.receipt__totals { display: grid; gap: var(--s3); grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); align-items: start; }
.receipt__tax { grid-column: span 2; }
.receipt__tax-row { display: grid; grid-template-columns: 1fr 90px 110px auto; gap: var(--s1); align-items: center; }
.receipt__raw pre { white-space: pre-wrap; font-size: var(--size-sm); background: var(--surface-soft); padding: var(--s3); border-radius: var(--radius); max-height: 240px; overflow: auto; }
@media (max-width: 860px) {
  .receipt { grid-template-columns: minmax(0, 1fr); }
  .receipt__image { max-width: 260px; }
  .receipt__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .receipt__grid { grid-template-columns: minmax(0, 1fr); }
  .receipt__station { grid-column: auto; }
  .receipt__lines thead { display: none; }
  .receipt__lines tr { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s1); padding: var(--s1) 0; border-bottom: 1px solid var(--border); }
  .receipt__lines td:first-child { grid-column: 1 / -1; width: auto; }
}
</style>
