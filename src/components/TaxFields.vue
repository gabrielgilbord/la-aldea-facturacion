<script setup lang="ts">
import type { TaxConfig, TaxMode } from '@/domain/types'
import AmountInput from './AmountInput.vue'

const tax = defineModel<TaxConfig>({ required: true })
defineProps<{ errors: Record<string, string> }>()

const options: { value: TaxMode; label: string }[] = [
  { value: 'pending', label: 'Sin decidir' },
  { value: 'percent', label: 'Porcentaje' },
  { value: 'amount', label: 'Importe fijo' },
  { value: 'none', label: 'No mostrar impuesto' },
]
const set = (changes: Partial<TaxConfig>) => { tax.value = { ...tax.value, ...changes } }
const active = (mode: TaxMode) => mode === 'percent' || mode === 'amount'
</script>

<template>
  <div class="tax">
    <div class="field">
      <label for="impuesto-modo">Impuesto</label>
      <select
        id="impuesto-modo" class="input" name="tax-mode" :value="tax.mode" :aria-invalid="Boolean(errors['impuesto-modo'])"
        @change="set({ mode: ($event.target as HTMLSelectElement).value as TaxMode })"
      ><option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option></select>
    </div>
    <template v-if="active(tax.mode)">
      <div class="field">
        <label for="impuesto-nombre">Nombre en la factura</label>
        <input
          id="impuesto-nombre" class="input" name="tax-label" autocomplete="off" :value="tax.label" :aria-invalid="Boolean(errors['impuesto-nombre'])"
          @input="set({ label: ($event.target as HTMLInputElement).value })"
        />
      </div>
      <div class="field tax__value">
        <label for="impuesto-valor">{{ tax.mode === 'percent' ? 'Porcentaje' : 'Importe' }}</label>
        <AmountInput
          v-if="tax.mode === 'percent'" id="impuesto-valor" rate name="tax-value" :model-value="tax.rate"
          :invalid="Boolean(errors['impuesto-valor'])" @update:model-value="set({ rate: $event })"
        />
        <AmountInput
          v-else id="impuesto-valor" name="tax-value" :model-value="tax.amount"
          :invalid="Boolean(errors['impuesto-valor'])" @update:model-value="set({ amount: $event })"
        />
      </div>
    </template>
    <label v-if="tax.mode === 'percent'" class="check tax__wide">
      <input type="checkbox" name="tax-charges" :checked="tax.includeCharges" @change="set({ includeCharges: ($event.target as HTMLInputElement).checked })" />
      Aplicarlo también a manipulación y envío
    </label>
    <p v-for="field in ['impuesto-modo', 'impuesto-nombre', 'impuesto-valor'].filter((item) => errors[item])" :key="field" class="field__error tax__wide">{{ errors[field] }}</p>
    <p v-if="tax.mode === 'pending' && !errors['impuesto-modo']" class="field__hint tax__wide">La aplicación no decide por ti qué impuesto corresponde. Consúltalo con tu asesoría.</p>
  </div>
</template>

<style scoped>
.tax { display: grid; grid-template-columns: minmax(128px, 0.8fr) minmax(0, 2fr) 104px; gap: var(--s3); align-items: start; }
.tax__wide { grid-column: 1 / -1; }
@media (max-width: 560px) { .tax { grid-template-columns: minmax(0, 1fr); } }
</style>
