import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Receipt } from '@/domain/receipts/types'
import type { Client, Invoice, Issuer, Logo, Settings } from '@/domain/types'

/** `numberKey` solo existe cuando hay número: los borradores sin numerar no chocan entre sí. */
export type StoredInvoice = Invoice & { numberKey?: string }

export interface FacturacionDB extends DBSchema {
  config: { key: string; value: Issuer | Settings | Invoice | AiAccess }
  clients: { key: string; value: Client }
  logos: { key: string; value: Logo }
  invoices: { key: string; value: StoredInvoice; indexes: { numberKey: string } }
  /** Albaranes importados: lo extraído y lo corregido. */
  receipts: { key: string; value: Receipt }
  /** Archivo original de cada albarán, aparte para no cargar las imágenes al listar. */
  receiptFiles: { key: string; value: ReceiptFile }
}

/** Acceso al servicio de IA. Vive solo en este navegador: no entra en las copias de seguridad. */
export interface AiAccess { key: string; url?: string }

export interface ReceiptFile {
  /** Mismo identificador que el albarán. */
  id: string
  type: string
  bytes: ArrayBuffer
}

export type Database = IDBPDatabase<FacturacionDB>

export const DB_NAME = 'gestor-facturacion'
export const DB_VERSION = 2

let connection: Promise<Database> | null = null

export function database(): Promise<Database> {
  connection ??= openDB<FacturacionDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('config')
        db.createObjectStore('clients', { keyPath: 'id' })
        db.createObjectStore('logos', { keyPath: 'id' })
        // La unicidad del número la garantiza la propia base de datos, también
        // cuando hay dos pestañas abiertas guardando a la vez.
        db.createObjectStore('invoices', { keyPath: 'id' })
          .createIndex('numberKey', 'numberKey', { unique: true })
      }
      // Versión 2: importación de albaranes. Lo anterior no se toca.
      if (oldVersion < 2) {
        db.createObjectStore('receipts', { keyPath: 'id' })
        db.createObjectStore('receiptFiles', { keyPath: 'id' })
      }
    },
    blocking() {
      void connection?.then((db) => db.close())
      connection = null
    },
    terminated() {
      connection = null
    },
  }).catch((error) => {
    connection = null
    throw error
  })
  return connection
}
