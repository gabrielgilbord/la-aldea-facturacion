import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import * as repository from '@/data/repository'
import { newId, nowIso } from '@/domain/ids'
import { today } from '@/domain/periods'
import { duplicateIssues, receiptIssues, type Issue } from '@/domain/receipts/checks'
import { defaultMonth, planInvoices, type InvoicePlan } from '@/domain/receipts/grouping'
import { stationKey, storeName } from '@/domain/receipts/stations'
import { emptyReading, MANUAL, type Receipt, type ReceiptData, type ReceiptField } from '@/domain/receipts/types'
import type { Invoice } from '@/domain/types'
import type { AiAccess } from '@/import/ai'
import { useDataStore } from './data'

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

  /** Lectura con IA activada en este navegador: las fotos se envían al servicio de Cloudflare. */
  const ai = shallowRef<AiAccess | null>(null)
  async function setAi(access: AiAccess | null): Promise<void> {
    if (access) await (await import('@/import/ai')).checkAccess(access)
    await repository.saveAiAccess(access)
    ai.value = access
  }

  async function load(): Promise<void> {
    receipts.value = await repository.loadReceipts()
    ai.value = await repository.loadAiAccess()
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

  /** Mes de las facturas: se elige una vez para todo el lote. */
  const chosenMonth = ref(defaultMonth(today()))
  const month = computed(() => batch.value.find((receipt) => receipt.data.month)?.data.month ?? chosenMonth.value)
  async function setMonth(value: string): Promise<void> {
    chosenMonth.value = value
    await Promise.all(batch.value.map(({ id }) => change(id, (receipt) => ({ ...receipt, data: { ...receipt.data, month: value } }))))
  }

  /** Tiendas de facturas y albaranes anteriores: sirven para reconocer el nombre y para sugerirlo. */
  const knownStations = computed(() => {
    const names = new Map<string, string>()
    const add = (name: string) => { if (stationKey(name)) names.set(name, name) }
    for (const invoice of data.invoices) for (const section of invoice.sections) add(section.center.trim())
    for (const receipt of receipts.value) if (receipt.status === 'invoiced') add(storeName(receipt.data.station))
    return [...names.keys()].sort((a, b) => a.localeCompare(b, 'es'))
  })

  const duplicates = computed(() => duplicateIssues(batch.value, receipts.value))

  /** Problemas por albarán: los de sus propios datos y, si lo es, el de duplicado. */
  const issues = computed(() => new Map(batch.value.map((receipt): [string, Issue[]] => {
    const own = receipt.status === 'failed'
      ? [{ field: 'receipt' as const, message: receipt.error || 'No se ha podido leer.' }]
      : receiptIssues(receipt.data)
    const duplicate = duplicates.value.get(receipt.id)
    return [receipt.id, duplicate ? [duplicate, ...own] : own]
  })))

  const ready = computed(() => batch.value.filter((receipt) =>
    receipt.status === 'extracted' && !issues.value.get(receipt.id)!.length))

  const plans = computed<InvoicePlan[]>(() => {
    try {
      return planInvoices(ready.value.map((item) => ({ ...item, data: { ...item.data, month: month.value } })), {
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
  async function addFiles(files: File[]): Promise<{ added: number; cutOff: number }> {
    let cutOff = 0
    if (progress.value || !files.length) return { added: 0, cutOff }
    const { extractFile } = await import('@/import/extract')
    if (!batch.value.length) batchId.value = newId()
    const id = batchId.value!
    let added = 0
    progress.value = { done: 0, total: files.length, message: 'Preparando el lector…' }
    try {
      for (const file of files) {
        const found = await extractFile(file, {
          known: knownStations.value, ai: ai.value,
          progress: (message) => { progress.value = { ...progress.value!, message } },
          onCutOff: (count) => { cutOff += count },
        })
        for (const item of found) {
          const now = new Date(Date.now() + added).toISOString()
          await store({
            id: newId(), batchId: id, fileName: item.name, fileType: item.image.type, fileHash: item.hash,
            status: item.reading ? 'extracted' : 'failed', error: item.error, rawText: item.rawText, method: item.method,
            data: { ...(item.reading ?? emptyReading()), month: month.value }, notes: item.notes ?? [], invoiceId: null, createdAt: now, updatedAt: now,
          }, item.image)
          added += 1
        }
        progress.value = { ...progress.value!, done: progress.value!.done + 1 }
      }
    } finally {
      progress.value = null
    }
    return { added, cutOff }
  }

  /** Los cambios a mano se guardan en orden y siempre sobre lo último guardado: así ninguno pisa a otro. */
  let pending: Promise<unknown> = Promise.resolve()
  function change(id: string, update: (receipt: Receipt) => Receipt): Promise<void> {
    const result = pending.then(async () => {
      const latest = receipts.value.find((item) => item.id === id)
      if (latest) await store({ ...update(latest), updatedAt: nowIso() })
    })
    pending = result.catch(() => undefined)
    return result
  }

  /** Espera a que se guarde lo último que se ha escrito. */
  const settled = () => pending

  /** Guarda un campo corregido a mano, que pasa a confianza manual. */
  // Los avisos de cuentas eran sobre el precio leído: al cambiarlo dejan de valer.
  const correct = (id: string, field: ReceiptField, value: ReceiptData[ReceiptField]) => change(id, (receipt) => ({
    // Un documento que no se pudo leer pasa a revisable en cuanto alguien lo rellena.
    ...receipt, status: 'extracted', error: '', notes: field === 'total' ? [] : receipt.notes, method: receipt.status === 'failed' ? 'manual' : receipt.method,
    data: { ...receipt.data, [field]: value, confidence: { ...receipt.data.confidence, [field]: MANUAL } },
  }))

  /** Añade a mano un albarán que está en la foto y no se ha encontrado. */
  async function addFrom(receipt: Receipt): Promise<void> {
    const file = await repository.loadReceiptFile(receipt.id)
    const id = newId()
    // Justo detrás del último de su foto.
    const createdAt = new Date(Date.parse(receipt.createdAt) + 1).toISOString()
    await store({
      ...receipt, id, fileHash: `${receipt.fileHash}+${id}`, status: 'extracted', error: '', rawText: '', method: 'manual', notes: [],
      data: { ...emptyReading(), month: month.value }, createdAt, updatedAt: nowIso(),
    }, file ? { type: file.type, bytes: file.bytes } : undefined)
  }

  async function remove(id: string): Promise<void> {
    await repository.deleteReceipt(id)
    receipts.value = receipts.value.filter((receipt) => receipt.id !== id)
  }

  /** Crea o completa un borrador por tienda. Devuelve las facturas guardadas. */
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
    receipts, loaded, batchId, batch, progress, issues, duplicates, ready, plans, month, knownStations, ai, setAi,
    load, addFiles, addFrom, setMonth, correct, settled, remove, createInvoices, newBatch,
  }
})
