<script setup lang="ts">
import { X } from '@lucide/vue'
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useUiStore, type Toast } from '@/stores/ui'

const ui = useUiStore()
const timers = new Map<number, ReturnType<typeof setTimeout>>()

const stop = () => {
  timers.forEach(clearTimeout)
  timers.clear()
}
const start = () => {
  for (const toast of ui.toasts) {
    // Los errores esperan a que alguien los cierre.
    if (toast.kind === 'error' || timers.has(toast.id)) continue
    timers.set(toast.id, setTimeout(() => {
      timers.delete(toast.id)
      ui.dismiss(toast.id)
    }, toast.action ? 8000 : 4000))
  }
}
const onVisibility = () => (document.hidden ? stop() : start())
watch(() => ui.toasts, start)
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', onVisibility)
})

const run = (toast: Toast) => {
  toast.action?.run()
  ui.dismiss(toast.id)
}
</script>

<template>
  <div class="toasts" role="status" aria-live="polite" @mouseenter="stop" @mouseleave="start">
    <TransitionGroup name="toast">
      <div v-for="toast in ui.toasts" :key="toast.id" class="toast" :class="`toast--${toast.kind}`">
        <span class="toast__text"><strong v-if="toast.kind === 'error'">Error. </strong>{{ toast.message }}</span>
        <button v-if="toast.action" type="button" class="toast__action" @click="run(toast)">{{ toast.action.label }}</button>
        <button type="button" class="icon-btn toast__close" aria-label="Cerrar aviso" @click="ui.dismiss(toast.id)">
          <X :size="16" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed; z-index: var(--z-toast); right: var(--s5); bottom: 84px; justify-items: end;
  display: grid; gap: var(--s2); width: max-content; max-width: calc(100vw - 32px); pointer-events: none;
}
.toast {
  display: flex; align-items: center; gap: var(--s3); padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border-radius: var(--radius); background: var(--negro); color: #fff; box-shadow: var(--shadow-float);
  pointer-events: auto; max-width: 560px;
}
.toast--error { background: var(--danger); }
.toast__text { flex: 1; overflow-wrap: anywhere; }
.toast__action { border: 0; background: none; color: var(--amarillo); font-weight: var(--weight-bold); padding: var(--s2); }
.toast__close { color: inherit; }
.toast__close:hover { color: #fff; background: rgb(255 255 255 / 16%); }
.toast :focus-visible { outline-color: #fff; }
.toast-enter-active { transition: opacity var(--toast) var(--ease-out), transform var(--toast) var(--ease-out); }
.toast-leave-active { transition: opacity var(--fast) ease, transform var(--fast) ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(12px); }
/* Sin la vista previa al lado, abajo taparía lo que se está escribiendo. */
@media (max-width: 1179px) {
  .toasts { top: calc(var(--s3) + env(safe-area-inset-top)); bottom: auto; right: var(--s4); }
  .toast-enter-from, .toast-leave-to { transform: translateY(-12px); }
}
</style>
