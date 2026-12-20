<script setup lang="ts">
import { ref, watch } from 'vue'

defineOptions({ inheritAttrs: false })
/**
 * Campo para cantidades con decimales guardadas como enteros (litros, precio por
 * litro, importes). Deja escribir con libertad y normaliza al salir del campo.
 */
const props = defineProps<{
  parse: (text: string) => number | null
  format: (value: number) => string
  unit?: string
  doubtful?: boolean
}>()
const model = defineModel<number | null>({ required: true })
const emit = defineEmits<{ commit: [] }>()

const show = (value: number | null) => (value === null ? '' : props.format(value))
const text = ref(show(model.value))
const bad = ref(false)
watch(model, (value) => {
  if (value === props.parse(text.value)) return
  text.value = show(value)
  bad.value = false
})

function onBlur() {
  const value = text.value.trim() ? props.parse(text.value) : null
  bad.value = text.value.trim() !== '' && value === null
  if (bad.value) return
  text.value = show(value)
  if (value !== model.value) {
    model.value = value
    emit('commit')
  }
}
</script>

<template>
  <span class="quantity">
    <input
      v-model="text" class="input input--num" type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
      :class="{ 'input--doubtful': doubtful }" :aria-invalid="bad" v-bind="$attrs" @blur="onBlur"
      @keydown.enter="($event.target as HTMLInputElement).blur()"
    />
    <span v-if="unit" class="quantity__unit" aria-hidden="true">{{ unit }}</span>
  </span>
</template>

<style scoped>
.quantity { position: relative; display: block; }
.quantity .input { padding-right: 34px; }
.quantity__unit { position: absolute; right: 9px; top: 50%; transform: translateY(-50%); color: var(--text-soft); pointer-events: none; font-size: var(--size-sm); }
</style>
