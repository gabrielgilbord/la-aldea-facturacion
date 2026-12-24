import type { IDBPObjectStore, StoreNames } from 'idb'
import { BUSINESS_CLIENT_ID, BUSINESS_ISSUER, businessClient, withBusinessSettings } from '@/domain/business'
import { completeSettings, defaultSettings, emptyIssuer } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import { nextNumber, numberKey } from '@/domain/numbering'
import { upgradeReceipt, type Receipt } from '@/domain/receipts/types'
import type { Client, Invoice, Issuer, Logo, Series, Settings } from '@/domain/types'
import { database, type FacturacionDB, type ReceiptFile, type StoredInvoice, type AiAccess } from './db'

export class DuplicateNumberError extends Error {
  constructor(public readonly number: string) {
    super(`Ya existe la factura ${number} en esta serie. Escribe otro número.`)
  }
}

export class IssuedInvoiceError extends Error {
  constructor() {
    super('Esta factura ya está finalizada y no se puede modificar. Usa «Rectificar».')
  }
}

/** Traduce los fallos del navegador a algo que se pueda resolver. */
export function describeStorageError(error: unknown): string {
  if (error instanceof DuplicateNumberError || error instanceof IssuedInvoiceError) return error.message
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'QuotaExceededError') {
    return 'El navegador no tiene espacio libre. Exporta una copia de seguridad y libera espacio en el disco.'
  }
  if (name === 'InvalidStateError' || name === 'SecurityError' || name === 'UnknownError') {
    return 'El navegador no permite guardar datos. Comprueba que no estás en modo privado y recarga la página.'
  }
  return 'No se han podido guardar los datos. Recarga la página e inténtalo de nuevo.'
}

/** IndexedDB no acepta los proxies de Vue; los datos son JSON puro, así que basta con esto. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const toStored = (invoice: Invoice): StoredInvoice => {
  const stored: StoredInvoice = plain(invoice)
  delete stored.numberKey
  stored.number = stored.number.trim()
  if (stored.number) stored.numberKey = numberKey(stored.seriesId, stored.number)
  return stored
}

const fromStored = ({ numberKey: _key, ...invoice }: StoredInvoice): Invoice => invoice

export interface Snapshot {
  issuer: Issuer
  settings: Settings
  clients: Client[]
  logos: Logo[]
  invoices: Invoice[]
}

export async function loadAll(): Promise<Snapshot> {
  const tx = (await database()).transaction(['config', 'clients', 'logos', 'invoices'])
  const [issuer, settings, clients, logos, invoices] = await Promise.all([
    tx.objectStore('config').get('issuer'),
    tx.objectStore('config').get('settings'),
    tx.objectStore('clients').getAll(),
    tx.objectStore('logos').getAll(),
    tx.objectStore('invoices').getAll(),
  ])
  return {
    issuer: { ...emptyIssuer(), ...(issuer as Issuer | undefined) },
    settings: completeSettings(settings as Settings | undefined),
    clients, logos, invoices: invoices.map(fromStored),
  }
}

/**
 * Pone los datos fijos de M La Aldea la primera vez (o tras borrarlo todo) y
 * sustituye los datos de prueba de versiones anteriores. Solo rellena lo que
 * falta: lo que el usuario haya escrito se respeta. Se hace una vez por navegador.
 */
export async function ensureBusinessData(): Promise<void> {
  const tx = (await database()).transaction(['config', 'clients', 'invoices'], 'readwrite')
  const config = tx.objectStore('config')
  const stored = (await config.get('settings')) as Settings | undefined
  if (stored?.business) return tx.done

  const clients = tx.objectStore('clients')
  const invoices = tx.objectStore('invoices')
  const now = nowIso()
  if (stored?.demo) {
    // Todo lo de prueba es ficticio: se cambia por los datos reales.
    await Promise.all([clients.clear(), invoices.clear()])
  }
  const issuer = (await config.get('issuer')) as Issuer | undefined
  if (stored?.demo || !issuer?.name.trim()) await config.put({ ...BUSINESS_ISSUER }, 'issuer')

  const existing = (await clients.getAll()) as Client[]
  const client = existing.find((item) => item.id === BUSINESS_CLIENT_ID)
    ?? existing.find((item) => item.taxId.replace(/\W/g, '') === 'A38013611')
  const clientId = client?.id ?? BUSINESS_CLIENT_ID
  if (!client) await clients.put(businessClient(now))

  const base = stored?.demo ? defaultSettings() : completeSettings(stored)
  const hasInvoices = (await invoices.count()) > 0
  await config.put(withBusinessSettings(base, hasInvoices, clientId), 'settings')
  return tx.done
}

type InvoiceStore = IDBPObjectStore<FacturacionDB, ArrayLike<StoreNames<FacturacionDB>>, 'invoices', 'readwrite'>

/** Comprobaciones y numeración de `saveInvoice`, dentro de una transacción que ya existe. */
async function putInvoice(store: InvoiceStore, invoice: Invoice, autoSeries: Series | null): Promise<StoredInvoice> {
  const previous = await store.get(invoice.id)
  if (previous?.status === 'issued') throw new IssuedInvoiceError()

  let stored = toStored(invoice)
  const owner = stored.numberKey ? await store.index('numberKey').getKey(stored.numberKey) : undefined
  const taken = owner !== undefined && owner !== invoice.id
  if (autoSeries && (taken || !stored.number)) {
    const others = (await store.getAll()).filter((item) => item.id !== invoice.id)
    const keys = new Set(others.flatMap((item) => item.numberKey ?? []))
    stored = toStored({ ...stored, number: nextNumber(autoSeries, keys) })
  } else if (taken) {
    throw new DuplicateNumberError(stored.number)
  }
  await store.put(stored)
  return stored
}

/**
 * Guarda una factura. Con `autoSeries`, si el número propuesto ya lo ha ocupado
 * otra factura se asigna el siguiente libre dentro de la misma transacción.
 */
export async function saveInvoice(invoice: Invoice, autoSeries: Series | null): Promise<Invoice> {
  const tx = (await database()).transaction('invoices', 'readwrite')
  const stored = await putInvoice(tx.store, invoice, autoSeries)
  await tx.done
  return fromStored(stored)
}

/**
 * Guarda la factura generada a partir de albaranes y marca esos albaranes como
 * facturados en la misma transacción: o queda todo o no queda nada, así un
 * albarán no puede acabar en dos facturas por un fallo a medias.
 */
export async function saveInvoiceWithReceipts(
  invoice: Invoice, autoSeries: Series | null, receipts: Receipt[],
): Promise<{ invoice: Invoice; receipts: Receipt[] }> {
  const tx = (await database()).transaction(['invoices', 'receipts'], 'readwrite')
  const stored = await putInvoice(tx.objectStore('invoices'), invoice, autoSeries)
  const updated = receipts.map((receipt) => plain({ ...receipt, status: 'invoiced' as const, invoiceId: stored.id }))
  for (const receipt of updated) await tx.objectStore('receipts').put(receipt)
  await tx.done
  return { invoice: fromStored(stored), receipts: updated }
}

export async function loadReceipts(): Promise<Receipt[]> {
  return (await (await database()).getAll('receipts')).map(upgradeReceipt)
}

export type ReceiptFileInput = Omit<ReceiptFile, 'id'>

/** Guarda un albarán y, si se da, su archivo original. */
export async function saveReceipt(receipt: Receipt, file?: ReceiptFile): Promise<void> {
  const tx = (await database()).transaction(['receipts', 'receiptFiles'], 'readwrite')
  const operations: Promise<unknown>[] = [tx.objectStore('receipts').put(plain(receipt))]
  if (file) operations.push(tx.objectStore('receiptFiles').put(file))
  await Promise.all([...operations, tx.done])
}

export async function loadReceiptFile(id: string): Promise<ReceiptFile | null> {
  return (await (await database()).get('receiptFiles', id)) ?? null
}

/** Borra un albarán que aún no está en ninguna factura, con su archivo. */
export async function deleteReceipt(id: string): Promise<void> {
  const tx = (await database()).transaction(['receipts', 'receiptFiles'], 'readwrite')
  const receipt = await tx.objectStore('receipts').get(id)
  if (receipt?.invoiceId) throw new Error('Este albarán ya está en una factura y no se puede borrar.')
  await Promise.all([tx.objectStore('receipts').delete(id), tx.objectStore('receiptFiles').delete(id), tx.done])
}

/**
 * Borra un borrador. Sus albaranes importados quedan descartados: así se pueden
 * volver a subir y no cuentan como «ya facturados».
 */
export async function deleteDraft(id: string): Promise<void> {
  const tx = (await database()).transaction(['invoices', 'receipts'], 'readwrite')
  const invoices = tx.objectStore('invoices')
  if ((await invoices.get(id))?.status === 'issued') throw new IssuedInvoiceError()
  const receipts = tx.objectStore('receipts')
  const updatedAt = nowIso()
  for (const receipt of await receipts.getAll()) {
    if (receipt.invoiceId === id) await receipts.put({ ...receipt, status: 'discarded', invoiceId: null, updatedAt })
  }
  await invoices.delete(id)
  await tx.done
}

export async function saveClient(client: Client): Promise<void> {
  await (await database()).put('clients', plain(client))
}

export async function deleteClient(id: string): Promise<void> {
  await (await database()).delete('clients', id)
}

export async function saveIssuer(issuer: Issuer): Promise<void> {
  await (await database()).put('config', plain(issuer), 'issuer')
}

export async function saveSettings(settings: Settings): Promise<void> {
  await (await database()).put('config', plain(settings), 'settings')
}

export async function saveLogo(logo: Logo): Promise<void> {
  await (await database()).put('logos', plain(logo))
}

export async function saveAiAccess(access: AiAccess | null): Promise<void> {
  const db = await database()
  if (access) await db.put('config', plain(access), 'ai')
  else await db.delete('config', 'ai')
}

export async function loadAiAccess(): Promise<AiAccess | null> {
  return ((await (await database()).get('config', 'ai')) as AiAccess | undefined) ?? null
}

/** Copia de lo que se está escribiendo, por si se cierra la ventana sin guardar. */
export async function saveRecovery(invoice: Invoice | null): Promise<void> {
  const db = await database()
  if (invoice) await db.put('config', plain(invoice), 'recovery')
  else await db.delete('config', 'recovery')
}

export async function loadRecovery(): Promise<Invoice | null> {
  return ((await (await database()).get('config', 'recovery')) as Invoice | undefined) ?? null
}

/** Sustituye todo en una sola transacción: o entra la copia completa o no cambia nada. */
export async function replaceAll(snapshot: Snapshot | null): Promise<void> {
  const tx = (await database()).transaction(['config', 'clients', 'logos', 'invoices'], 'readwrite')
  const config = tx.objectStore('config')
  // Restaurar una copia no desactiva la IA; borrar todo, sí.
  const access = snapshot ? await config.get('ai') : undefined
  const operations: Promise<unknown>[] = [
    config.clear(), tx.objectStore('clients').clear(),
    tx.objectStore('logos').clear(), tx.objectStore('invoices').clear(),
  ]
  if (access) operations.push(config.put(access, 'ai'))
  if (snapshot) {
    operations.push(config.put(plain(snapshot.issuer), 'issuer'))
    operations.push(config.put(plain(snapshot.settings), 'settings'))
    for (const item of snapshot.clients) operations.push(tx.objectStore('clients').put(plain(item)))
    for (const item of snapshot.logos) operations.push(tx.objectStore('logos').put(plain(item)))
    for (const item of snapshot.invoices) operations.push(tx.objectStore('invoices').put(toStored(item)))
  }
  await Promise.all([...operations, tx.done])
}
