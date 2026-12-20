<script setup lang="ts">
import { computed, useAttrs, useId } from 'vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  label: string; error?: string | null; hint?: string; multiline?: boolean; optional?: boolean; suggestions?: string[]
}>()
const model = defineModel<string>({ required: true })
const attrs = useAttrs()
const generated = useId()
const id = computed(() => (attrs.id as string | undefined) ?? generated)
/** La clase coloca el campo en la rejilla; el resto de atributos son del control. */
const control = computed(() => ({ autocomplete: 'off', ...attrs, class: undefined, id: id.value }))
const describedBy = computed(() => (props.error || props.hint ? `${id.value}-ayuda` : undefined))
</script>

<template>
  <div class="field" :class="$attrs.class">
    <label :for="id">{{ label }}<span v-if="optional" class="soft"> (opcional)</span></label>
    <textarea
      v-if="multiline" v-bind="control" v-model="model" class="input" rows="3"
      :aria-invalid="Boolean(error)" :aria-describedby="describedBy"
    />
    <input
      v-else v-bind="control" v-model="model" class="input" :list="suggestions?.length ? `${id}-lista` : undefined"
      :aria-invalid="Boolean(error)" :aria-describedby="describedBy"
    />
    <datalist v-if="suggestions?.length" :id="`${id}-lista`"><option v-for="item in suggestions" :key="item" :value="item" /></datalist>
    <p v-if="error" :id="describedBy" class="field__error">{{ error }}</p>
    <p v-else-if="hint" :id="describedBy" class="field__hint">{{ hint }}</p>
  </div>
</template>
