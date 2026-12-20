import { defaultSettings, emptyIssuer } from '@/domain/factories'
import { nextNumber, numberKey } from '@/domain/numbering'
import type { Client, Invoice, Issuer, Logo, Series, Settings } from '@/domain/types'
import { database, type StoredInvoice } from './db'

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
    settings: { ...defaultSettings(), ...(settings as Settings | undefined) },
    clients, logos, invoices: invoices.map(fromStored),
  }
}

/**
 * Guarda una factura. Con `autoSeries`, si el número propuesto ya lo ha ocupado
 * otra factura se asigna el siguiente libre dentro de la misma transacción.
 */
export async function saveInvoice(invoice: Invoice, autoSeries: Series | null): Promise<Invoice> {
  const tx = (await database()).transaction('invoices', 'readwrite')
  const previous = await tx.store.get(invoice.id)
  if (previous?.status === 'issued') throw new IssuedInvoiceError()

  let stored = toStored(invoice)
  const owner = stored.numberKey ? await tx.store.index('numberKey').getKey(stored.numberKey) : undefined
  const taken = owner !== undefined && owner !== invoice.id
  if (autoSeries && (taken || !stored.number)) {
    const others = (await tx.store.getAll()).filter((item) => item.id !== invoice.id)
    const keys = new Set(others.flatMap((item) => item.numberKey ?? []))
    stored = toStored({ ...stored, number: nextNumber(autoSeries, keys) })
  } else if (taken) {
    throw new DuplicateNumberError(stored.number)
  }
  await tx.store.put(stored)
  await tx.done
  return fromStored(stored)
}

export async function deleteDraft(id: string): Promise<void> {
  const tx = (await database()).transaction('invoices', 'readwrite')
  if ((await tx.store.get(id))?.status === 'issued') throw new IssuedInvoiceError()
  await tx.store.delete(id)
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
  const operations: Promise<unknown>[] = [
    config.clear(), tx.objectStore('clients').clear(),
    tx.objectStore('logos').clear(), tx.objectStore('invoices').clear(),
  ]
  if (snapshot) {
    operations.push(config.put(plain(snapshot.issuer), 'issuer'))
    operations.push(config.put(plain(snapshot.settings), 'settings'))
    for (const item of snapshot.clients) operations.push(tx.objectStore('clients').put(plain(item)))
    for (const item of snapshot.logos) operations.push(tx.objectStore('logos').put(plain(item)))
    for (const item of snapshot.invoices) operations.push(tx.objectStore('invoices').put(toStored(item)))
  }
  await Promise.all([...operations, tx.done])
}
