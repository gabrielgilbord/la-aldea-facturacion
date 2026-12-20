import { shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { describeStorageError } from '@/data/repository'
import { snapshotClient } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import type { Invoice } from '@/domain/types'
import { validateIssue } from '@/domain/validation'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'
import { useDocuments } from './useDocuments'

/** Factura que se está rectificando; el diálogo vive en la raíz de cada vista que lo usa. */
export const rectifying = shallowRef<Invoice | null>(null)

export function useInvoiceActions() {
  const data = useDataStore()
  const ui = useUiStore()
  const router = useRouter()
  const { downloadPdf, openPdf } = useDocuments()

  async function removeDraft(invoice: Invoice): Promise<boolean> {
    const result = await ui.ask({
      title: `Eliminar el borrador ${invoice.number}`.trim(), danger: true, confirm: 'Eliminar borrador', cancel: 'Conservar',
      message: 'Se borra para siempre y su número queda libre para otra factura.',
    })
    if (result !== 'confirm') return false
    try {
      await data.deleteDraft(invoice.id)
      ui.ok('Borrador eliminado')
      return true
    } catch (error) {
      ui.error(describeStorageError(error))
      return false
    }
  }

  /** Finaliza un lote. Las que no están completas se quedan como borrador y se indica por qué. */
  async function issueMany(drafts: Invoice[]): Promise<void> {
    const ordered = [...drafts].sort((a, b) => a.number.localeCompare(b.number, 'es', { numeric: true }))
    const checked = ordered.map((invoice) => ({
      invoice, problem: validateIssue({ ...invoice, client: data.clientOf(invoice) }, data.issuer)[0]?.message,
    }))
    const complete = checked.filter((item) => !item.problem).map((item) => item.invoice)
    const pending = checked.filter((item) => item.problem)
      .map((item) => `${item.invoice.number || 'Sin número'}: ${item.problem}`)
    const pendingText = pending.slice(0, 6).join('\n') + (pending.length > 6 ? `\ny ${pending.length - 6} más` : '')
    if (!complete.length) {
      await ui.ask({ title: 'Faltan datos en estos borradores', message: pendingText, confirm: 'Entendido', cancel: 'Cerrar' })
      return
    }
    const result = await ui.ask({
      title: complete.length === 1 ? 'Finalizar 1 factura' : `Finalizar ${complete.length} facturas`,
      message: [
        `${complete.map((invoice) => invoice.number).join(', ')}`,
        'Al finalizarlas quedan bloqueadas. Para corregirlas después tendrás que emitir una rectificativa.',
        ...(pending.length ? [`Seguirán como borrador:\n${pendingText}`] : []),
      ].join('\n\n'),
      confirm: 'Finalizar',
    })
    if (result !== 'confirm') return
    let done = 0
    try {
      for (const invoice of complete) {
        const holder = data.clientOf(invoice)
        await data.saveInvoice({
          ...invoice, status: 'issued', issuer: { ...data.issuer }, issuedAt: nowIso(),
          client: holder && snapshotClient(holder),
        })
        done += 1
      }
      ui.ok(done === 1 ? '1 factura finalizada' : `${done} facturas finalizadas`)
    } catch (error) {
      ui.error(`${describeStorageError(error)} Se han finalizado ${done} de ${complete.length}.`)
    }
  }

  const itemsFor = (invoice: Invoice) => invoice.status === 'draft'
    ? [
        { label: 'Continuar editando', run: () => void router.push({ name: 'invoice-edit', params: { id: invoice.id } }) },
        { label: 'Finalizar', run: () => void issueMany([invoice]) },
        { label: 'Descargar PDF del borrador', run: () => void downloadPdf(invoice) },
        { label: 'Eliminar borrador', run: () => void removeDraft(invoice), danger: true },
      ]
    : [
        { label: 'Ver factura', run: () => void router.push({ name: 'invoice', params: { id: invoice.id } }) },
        { label: 'Descargar PDF', run: () => void downloadPdf(invoice) },
        { label: 'Abrir para imprimir', run: () => void openPdf(invoice) },
        { label: 'Rectificar…', run: () => { rectifying.value = invoice } },
      ]

  return { itemsFor, issueMany, removeDraft }
}
