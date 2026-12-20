import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import * as repository from '@/data/repository'
import { newId, nowIso } from '@/domain/ids'
import { duplicateIssues, receiptIssues, type Issue } from '@/domain/receipts/checks'
import { planInvoices, type InvoicePlan } from '@/domain/receipts/grouping'
import { MANUAL, type Receipt, type ReceiptData } from '@/domain/receipts/types'
import type { Invoice } from '@/domain/types'
import { useDataStore } from './data'

/** Datos vacíos para un documento que no se ha podido leer: se rellenan a mano. */
export const emptyReceiptData = (): ReceiptData => ({
  kind: 'albaran', number: '', date: '', brand: null, station: '', plate: '', lines: [],
  base: null, taxes: [], total: null,
  confidence: { kind: 0, number: 0, date: 0, brand: 0, station: 0, plate: 100, base: 0, taxes: 0, total: 0 },
})

/**
 * Albaranes importados. Como el resto de la aplicación, todo se escribe primero
 * en IndexedDB y después en memoria.
 */
export const useReceiptsStore = defineStore('receipts', () => {
  const data = useDataStore()
  const receipts = shallowRef<Receipt[]>([])
  const loaded = ref(false)
  const batchId = ref<string | null>(null)
  const progress = ref<{ done: number; total: number; message: string } | null>(null)

  async function load(): Promise<void> {
    receipts.value = await repository.loadReceipts()
    loaded.value = true
    // Se retoma el último lote que quedó sin facturar.
    const pending = receipts.value
      .filter((receipt) => receipt.status === 'extracted' || receipt.status === 'failed')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    batchId.value ??= pending[0]?.batchId ?? null
  }

  /** Lo que se revisa ahora: el lote abierto que aún no se ha facturado. */
  const batch = computed(() => receipts.value
    .filter((receipt) => receipt.batchId === batchId.value && receipt.status !== 'invoiced')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)))

  const duplicates = computed(() => duplicateIssues(batch.value, receipts.value))

  /** Problemas por albarán: los de sus propios datos y, si lo es, el de duplicado. */
  const issues = computed(() => new Map(batch.value.map((receipt): [string, Issue[]] => {
    const own = receipt.status === 'failed'
      ? [{ field: 'receipt', level: 'error' as const, message: receipt.error || 'No se ha podido leer.' }]
      : receiptIssues(receipt.data)
    const duplicate = duplicates.value.get(receipt.id)
    return [receipt.id, duplicate ? [duplicate, ...own] : own]
  })))

  const ready = computed(() => batch.value.filter((receipt) =>
    receipt.status === 'extracted' && !issues.value.get(receipt.id)!.some((issue) => issue.level === 'error')))

  const plans = computed<InvoicePlan[]>(() => {
    try {
      return planInvoices(ready.value, {
        settings: data.settings, clients: data.clientById, invoices: data.invoices, storedReceipts: receipts.value,
      })
    } catch {
      return []
    }
  })

  async function store(receipt: Receipt, file?: repository.ReceiptFileInput): Promise<void> {
    await repository.saveReceipt(receipt, file && { id: receipt.id, ...file })
    receipts.value = [...receipts.value.filter((item) => item.id !== receipt.id), receipt]
  }

  /** Sube y lee los archivos de uno en uno, guardando cada albarán según se lee. */
  async function addFiles(files: File[]): Promise<number> {
    if (progress.value || !files.length) return 0
    const { extractFile } = await import('@/import/extract')
    if (!batch.value.length) batchId.value = newId()
    const id = batchId.value!
    let added = 0
    progress.value = { done: 0, total: files.length, message: 'Preparando el lector…' }
    try {
      for (const file of files) {
        const pages = await extractFile(file, (message) => { progress.value = { ...progress.value!, message } })
        for (const page of pages) {
          const now = nowIso()
          await store({
            id: newId(), batchId: id, fileName: page.name, fileType: page.image.type, fileHash: page.hash,
            status: page.data ? 'extracted' : 'failed', error: page.error, rawText: page.rawText, method: page.method,
            data: page.data ?? emptyReceiptData(), invoiceId: null, createdAt: now, updatedAt: now,
          }, page.image)
          added += 1
        }
        progress.value = { ...progress.value!, done: progress.value!.done + 1 }
      }
    } finally {
      progress.value = null
    }
    return added
  }

  /** Guarda una corrección hecha a mano. Los campos tocados pasan a confianza manual. */
  async function correct(receipt: Receipt, next: ReceiptData, touched: string[]): Promise<void> {
    const copy = JSON.parse(JSON.stringify(next)) as ReceiptData
    for (const field of touched) {
      const line = /^line-(\d+)-(\w+)$/.exec(field)
      if (line) {
        const target = copy.lines[Number(line[1])]
        if (target) target.confidence[line[2] as keyof typeof target.confidence] = MANUAL
      } else if (field in copy.confidence) {
        copy.confidence[field as keyof ReceiptData['confidence']] = MANUAL
      }
    }
    // Un documento que no se pudo leer pasa a revisable en cuanto alguien lo rellena.
    await store({ ...receipt, status: 'extracted', error: '', method: receipt.status === 'failed' ? 'manual' : receipt.method, data: copy, updatedAt: nowIso() })
  }

  async function remove(id: string): Promise<void> {
    await repository.deleteReceipt(id)
    receipts.value = receipts.value.filter((receipt) => receipt.id !== id)
  }

  /** Crea o completa un borrador por estación y mes. Devuelve las facturas guardadas. */
  async function createInvoices(selected: InvoicePlan[]): Promise<Invoice[]> {
    const saved: Invoice[] = []
    for (const plan of selected) {
      const result = await data.saveImportedInvoice(plan.invoice, plan.receipts)
      receipts.value = [
        ...receipts.value.filter((item) => !result.receipts.some((updated) => updated.id === item.id)),
        ...result.receipts,
      ]
      saved.push(result.invoice)
    }
    return saved
  }

  /** Empieza un lote nuevo; lo que quede sin facturar se conserva y se puede retomar. */
  function newBatch(): void {
    batchId.value = null
  }

  return {
    receipts, loaded, batchId, batch, progress, issues, duplicates, ready, plans,
    load, addFiles, correct, remove, createInvoices, newBatch,
  }
})
