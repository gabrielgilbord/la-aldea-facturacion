<script setup lang="ts">
import { Plus, Trash2 } from '@lucide/vue'
import { computed, nextTick } from 'vue'
import { newId } from '@/domain/ids'
import { formatEuro } from '@/domain/money'
import type { Totals } from '@/domain/totals'
import type { Invoice, TaxConfig } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'
import AmountInput from './AmountInput.vue'
import TaxFields from './TaxFields.vue'

const invoice = defineModel<Invoice>({ required: true })
defineProps<{ totals: Totals; errors: Record<string, string> }>()
const data = useDataStore()
const ui = useUiStore()

const isUsual = computed(() => JSON.stringify(invoice.value.tax) === JSON.stringify(data.settings.defaultTax))
const ready = (tax: TaxConfig) => tax.mode !== 'pending' && !Number.isNaN(tax.rate) && !Number.isNaN(tax.amount)

async function makeUsual() {
  await data.saveSettings({ defaultTax: { ...invoice.value.tax } })
  ui.ok('Impuesto guardado para las próximas facturas')
}
async function addAdjustment() {
  const id = newId()
  invoice.value.adjustments.push({ id, label: '', mode: 'amount', rate: null, amount: null })
  await nextTick()
  document.getElementById(`ajuste-${id}`)?.focus()
}
</script>

<template>
  <section class="panel panel--body totals" aria-labelledby="importes-titulo">
    <h2 id="importes-titulo">Impuesto y gastos</h2>
    <div>
      <TaxFields v-model="invoice.tax" :errors="errors" />
      <button v-if="ready(invoice.tax) && !isUsual" type="button" class="link-btn" @click="makeUsual">Usar este impuesto en las próximas facturas</button>
    </div>
    <div class="charges">
      <div class="field">
        <label for="manipulacion">Manipulación</label>
        <AmountInput id="manipulacion" v-model="invoice.handling" name="handling" placeholder="0,00" :invalid="Boolean(errors.manipulacion)" />
        <p v-if="errors.manipulacion" class="field__error">{{ errors.manipulacion }}</p>
      </div>
      <div class="field">
        <label for="envio">Envío</label>
        <AmountInput id="envio" v-model="invoice.shipping" name="shipping" placeholder="0,00" :invalid="Boolean(errors.envio)" />
        <p v-if="errors.envio" class="field__error">{{ errors.envio }}</p>
      </div>
    </div>
    <div v-for="(item, index) in invoice.adjustments" :key="item.id" class="adjustment" role="group" :aria-label="`Ajuste ${index + 1}`">
      <div class="field">
        <label :for="`ajuste-${item.id}`">Nombre del ajuste</label>
        <input :id="`ajuste-${item.id}`" v-model="item.label" class="input" name="adjustment-label" autocomplete="off" placeholder="Descuento…" :aria-invalid="Boolean(errors[`ajuste-${item.id}`])" />
      </div>
      <div class="field">
        <label :for="`ajuste-tipo-${item.id}`">Tipo</label>
        <select :id="`ajuste-tipo-${item.id}`" v-model="item.mode" class="input" name="adjustment-mode">
          <option value="amount">Importe</option><option value="percent">% del subtotal</option>
        </select>
      </div>
      <div class="field">
        <label :for="`ajuste-valor-${item.id}`">Valor</label>
        <AmountInput v-if="item.mode === 'percent'" :id="`ajuste-valor-${item.id}`" v-model="item.rate" rate name="adjustment-value" placeholder="-5" />
        <AmountInput v-else :id="`ajuste-valor-${item.id}`" v-model="item.amount" name="adjustment-value" placeholder="-10,00" />
      </div>
      <button type="button" class="icon-btn" :aria-label="`Eliminar ajuste ${index + 1}`" @click="invoice.adjustments.splice(index, 1)"><Trash2 :size="16" aria-hidden="true" /></button>
      <p v-if="errors[`ajuste-${item.id}`]" class="field__error adjustment__note">{{ errors[`ajuste-${item.id}`] }}</p>
      <p v-else class="field__hint adjustment__note">Con signo menos, resta del total.</p>
    </div>
    <button type="button" class="link-btn" @click="addAdjustment"><Plus :size="16" aria-hidden="true" /> Añadir descuento, retención u otro ajuste</button>

    <dl class="sum">
      <div><dt>Subtotal, {{ totals.lineCount === 1 ? '1 albarán' : `${totals.lineCount} albaranes` }}</dt><dd class="num">{{ formatEuro(totals.subtotal) }}</dd></div>
      <div v-if="invoice.tax.mode !== 'none'" class="soft"><dt>{{ invoice.tax.mode === 'pending' ? 'Impuesto' : invoice.tax.label || 'Impuesto' }}</dt><dd class="num">{{ invoice.tax.mode === 'pending' ? 'Sin decidir' : formatEuro(totals.tax) }}</dd></div>
      <div class="soft"><dt>Manipulación y envío</dt><dd class="num">{{ formatEuro(totals.charges) }}</dd></div>
      <div v-for="item in totals.adjustments" :key="item.id" class="soft"><dt>{{ item.label || 'Ajuste' }}</dt><dd class="num">{{ formatEuro(item.amount) }}</dd></div>
      <div class="sum__total"><dt>Total a pagar</dt><dd class="num">{{ formatEuro(totals.total) }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.totals { display: grid; gap: var(--s4); }
.charges { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s3); }
.adjustment { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) 118px auto; gap: var(--s2) var(--s3); align-items: end; }
.adjustment__note { grid-column: 1 / -1; }
.sum { border-top: 1px solid var(--border); padding-top: var(--s3); display: grid; gap: var(--s1); }
.sum > div { display: flex; justify-content: space-between; gap: var(--s4); }
.sum dt { min-width: 0; overflow-wrap: anywhere; }
.sum__total { margin-top: var(--s2); padding-top: var(--s2); border-top: 2px solid var(--negro); font-size: var(--size-lg); font-weight: var(--weight-bold); }
@media (max-width: 560px) { .adjustment { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
</style>
