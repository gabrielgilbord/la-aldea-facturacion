import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

export interface Toast {
  id: number
  kind: 'ok' | 'error'
  message: string
  action?: { label: string; run: () => void }
}

export interface ConfirmOptions {
  title: string
  message: string
  confirm: string
  cancel?: string
  /** Segunda salida posible, p. ej. «Descartar». */
  alternative?: string
  danger?: boolean
}
export type ConfirmResult = 'confirm' | 'alternative' | 'cancel'

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<Toast[]>([])
  const confirmation = shallowRef<(ConfirmOptions & { resolve: (result: ConfirmResult) => void }) | null>(null)
  let nextId = 1

  const dismiss = (id: number) => {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }
  const push = (toast: Omit<Toast, 'id'>) => {
    // Un aviso nuevo sustituye al anterior; los errores se quedan hasta cerrarlos.
    toasts.value = [...toasts.value.filter((item) => item.kind === 'error').slice(-2), { ...toast, id: nextId++ }]
  }
  const ok = (message: string, action?: Toast['action']) => push({ kind: 'ok', message, action })
  const error = (message: string) => push({ kind: 'error', message })

  const ask = (options: ConfirmOptions) =>
    new Promise<ConfirmResult>((resolve) => {
      confirmation.value?.resolve('cancel')
      confirmation.value = { ...options, resolve }
    })
  const answer = (result: ConfirmResult) => {
    confirmation.value?.resolve(result)
    confirmation.value = null
  }

  return { toasts, confirmation, dismiss, ok, error, ask, answer }
})
