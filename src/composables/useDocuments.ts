import { ref } from 'vue'
import { assertPdf, createZip, downloadFile, invoiceFileName } from '@/documents/files'
import { loadFonts } from '@/documents/fonts'
import { buildDocument } from '@/documents/model'
import type { Invoice, Issuer, Logo } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

/** jsPDF pesa lo suyo: se carga la primera vez que hace falta un documento. */
const renderer = () => import('@/documents/render')
const pause = () => new Promise((resolve) => setTimeout(resolve))
const describe = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'No se ha podido generar el documento. Inténtalo de nuevo.'

/** Avance del lote en curso; es único porque solo puede haber una descarga a la vez. */
const progress = ref<{ done: number; total: number } | null>(null)
let cancelled = false

export function useDocuments() {
  const data = useDataStore()
  const ui = useUiStore()

  /** `extraLogo` permite ver un logotipo que todavía no se ha guardado. */
  async function createPdf(
    invoice: Invoice, issuer: Issuer = data.issuer, extraLogo?: Logo | null,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const [{ renderPdf }, fonts] = await Promise.all([renderer(), loadFonts()])
    const logos = extraLogo ? new Map([...data.logos, [extraLogo.id, extraLogo]]) : data.logos
    const bytes = renderPdf(buildDocument(invoice, issuer, data.clientOf(invoice), logos), fonts)
    assertPdf(bytes, invoiceFileName(invoice))
    return bytes
  }

  async function downloadPdf(invoice: Invoice): Promise<void> {
    try {
      const name = invoiceFileName(invoice)
      downloadFile(await createPdf(invoice), name, 'application/pdf')
      ui.ok(`Descargado ${name}`)
    } catch (error) {
      ui.error(describe(error))
    }
  }

  async function openPdf(invoice: Invoice): Promise<void> {
    // La pestaña se abre antes de generar: después el navegador la bloquearía.
    const tab = window.open('', '_blank')
    try {
      const url = URL.createObjectURL(new Blob([await createPdf(invoice)], { type: 'application/pdf' }))
      if (tab) tab.location.href = url
      else ui.error('El navegador ha bloqueado la pestaña. Permite las ventanas emergentes o usa «Descargar PDF».')
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
    } catch (error) {
      tab?.close()
      ui.error(describe(error))
    }
  }

  async function downloadZip(invoices: Invoice[], name: string): Promise<boolean> {
    if (progress.value) return false
    const unique = [...new Map(invoices.map((invoice) => [invoice.id, invoice])).values()]
    if (!unique.length) return false
    cancelled = false
    progress.value = { done: 0, total: unique.length }
    try {
      const files: { name: string; bytes: Uint8Array }[] = []
      for (const invoice of unique) {
        files.push({ name: invoiceFileName(invoice), bytes: await createPdf(invoice) })
        progress.value = { done: files.length, total: unique.length }
        await pause() // deja respirar a la interfaz entre documentos
        if (cancelled) {
          ui.ok('Descarga cancelada')
          return false
        }
      }
      downloadFile(await createZip(files), `${name}.zip`, 'application/zip')
      ui.ok(files.length === 1 ? 'Descargada 1 factura en un ZIP' : `Descargadas ${files.length} facturas en un ZIP`)
      return true
    } catch (error) {
      ui.error(describe(error))
      return false
    } finally {
      progress.value = null
    }
  }

  return { progress, createPdf, downloadPdf, openPdf, downloadZip, cancelZip: () => { cancelled = true } }
}
