<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, ref, useId } from 'vue'

defineProps<{ title: string; wide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const titleId = useId()

// `showModal` ya aporta foco atrapado, fondo inerte y cierre con Escape.
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="dialog" :class="{ 'dialog--wide': wide }" :aria-labelledby="titleId" @cancel.prevent="emit('close')">
    <header class="dialog__head">
      <h2 :id="titleId">{{ title }}</h2>
      <button type="button" class="icon-btn" aria-label="Cerrar" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
    </header>
    <slot />
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(460px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: var(--s5); border: 0;
  border-radius: var(--radius-lg); background: var(--surface); color: var(--text); box-shadow: var(--shadow-float);
  overflow: auto; overscroll-behavior: contain;
  transition: opacity var(--dialog) var(--ease-out), transform var(--dialog) var(--ease-out);
}
.dialog--wide { width: min(720px, calc(100vw - 32px)); }
.dialog::backdrop { background: rgb(23 21 15 / 45%); }
.dialog__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s4); margin-bottom: var(--s4); }
@starting-style { .dialog[open] { opacity: 0; transform: scale(0.97); } }
@media (max-width: 560px) { .dialog { padding: var(--s4); } }
</style>
