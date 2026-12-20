<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDocuments } from '@/composables/useDocuments'
import type { Invoice, Issuer, Logo } from '@/domain/types'
import { useDataStore } from '@/stores/data'

/**
 * No imita el documento: genera el mismo PDF que se descarga y lo dibuja.
 * Cada página se pinta fuera de pantalla y se cambia de golpe para no parpadear.
 */
const props = defineProps<{ invoice: Invoice; issuer?: Issuer; extraLogo?: Logo | null }>()
const data = useDataStore()
const { createPdf } = useDocuments()

const host = ref<HTMLElement>()
const pages = ref(0)
const failed = ref(false)
let run = 0
let timer: ReturnType<typeof setTimeout> | undefined
let width = 0
let observer: ResizeObserver | undefined

async function draw() {
  const current = ++run
  try {
    const [bytes, { openPdf }] = await Promise.all([
      createPdf(props.invoice, props.issuer ?? data.issuer, props.extraLogo), import('@/documents/viewer'),
    ])
    if (current !== run) return
    const task = openPdf(bytes)
    try {
      const pdf = await task.promise
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      const canvases: HTMLCanvasElement[] = []
      for (let index = 1; index <= pdf.numPages; index += 1) {
        const page = await pdf.getPage(index)
        if (current !== run) return
        const viewport = page.getViewport({ scale: ((width || 500) / page.view[2]!) * scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport }).promise
        canvases.push(canvas)
      }
      if (current !== run) return
      host.value?.replaceChildren(...canvases)
      pages.value = canvases.length
      failed.value = false
    } finally {
      void task.destroy()
    }
  } catch (error) {
    if (current !== run) return
    console.error(error)
    failed.value = true
  }
}
const schedule = (delay = 140) => {
  clearTimeout(timer)
  timer = setTimeout(draw, delay)
}

watch(() => [props.invoice, props.issuer, props.extraLogo, data.issuer, data.logos, data.clients], () => schedule(), { deep: true })
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    const next = Math.round(entry!.contentRect.width)
    if (!next || next === width) return
    const first = width === 0
    width = next
    schedule(first ? 0 : 140)
  })
  observer.observe(host.value!)
})
onBeforeUnmount(() => {
  run += 1
  clearTimeout(timer)
  observer?.disconnect()
})
</script>

<template>
  <figure class="preview">
    <div ref="host" class="preview__pages" role="img" :aria-label="`Vista previa de la factura ${invoice.number || 'sin número'}, ${pages} página${pages === 1 ? '' : 's'}`" />
    <div v-if="!pages && !failed" class="preview__blank">Preparando el documento…</div>
    <p v-if="failed" class="notice notice--error" role="alert">
      <span>No se ha podido dibujar la vista previa.</span>
      <button type="button" class="btn" @click="schedule(0)">Reintentar</button>
    </p>
  </figure>
</template>

<style scoped>
.preview { position: relative; }
.preview__pages { display: grid; gap: var(--s4); }
.preview__pages :deep(canvas) { display: block; width: 100%; height: auto; background: #fff; box-shadow: var(--shadow-sheet); }
.preview__blank { aspect-ratio: 210 / 297; display: grid; place-items: center; background: #fff; color: var(--text-soft); box-shadow: var(--shadow-sheet); }
</style>
