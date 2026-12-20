<script setup lang="ts">
import { ref, watch } from 'vue'
import { formatAmount, formatRate, parseAmount, parseRate } from '@/domain/money'

defineOptions({ inheritAttrs: false })
/** Campo de importe o porcentaje: deja escribir con libertad y normaliza al salir. */
const props = withDefaults(defineProps<{ rate?: boolean; invalid?: boolean }>(), { rate: false, invalid: false })
const model = defineModel<number | null>({ required: true })

const read = (text: string) => (props.rate ? parseRate(text) : parseAmount(text))
const show = (value: number | null) => (value === null ? '' : props.rate ? formatRate(value) : formatAmount(value))

const text = ref(show(model.value))
const bad = ref(false)

// Si el valor cambia desde fuera se actualiza el texto; si viene de aquí, no se toca lo que se escribe.
watch(model, (value) => {
  if (Object.is(value, read(text.value))) return
  text.value = Number.isNaN(value) ? text.value : show(value)
  bad.value = Number.isNaN(value)
})
watch(() => props.rate, () => { text.value = show(model.value) })

function onInput(event: Event) {
  text.value = (event.target as HTMLInputElement).value
  model.value = read(text.value)
  if (bad.value) bad.value = Number.isNaN(model.value)
}
function onBlur() {
  const value = read(text.value)
  bad.value = Number.isNaN(value)
  if (!bad.value) text.value = show(value)
}
</script>

<template>
  <span class="amount">
    <input
      :value="text" class="input input--num" type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
      :aria-invalid="bad || invalid" v-bind="$attrs" @input="onInput" @blur="onBlur"
    />
    <span class="amount__unit" aria-hidden="true">{{ rate ? '%' : '€' }}</span>
  </span>
</template>

<style scoped>
.amount { position: relative; display: block; }
.amount .input { padding-right: 30px; }
.amount__unit { position: absolute; right: 11px; top: 50%; transform: translateY(-50%); color: var(--text-soft); pointer-events: none; }
</style>
