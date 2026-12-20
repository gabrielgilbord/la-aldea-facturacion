import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Client, Invoice, Issuer, Logo, Settings } from '@/domain/types'

/** `numberKey` solo existe cuando hay número: los borradores sin numerar no chocan entre sí. */
export type StoredInvoice = Invoice & { numberKey?: string }

export interface FacturacionDB extends DBSchema {
  config: { key: string; value: Issuer | Settings | Invoice }
  clients: { key: string; value: Client }
  logos: { key: string; value: Logo }
  invoices: { key: string; value: StoredInvoice; indexes: { numberKey: string } }
}

export type Database = IDBPDatabase<FacturacionDB>

export const DB_NAME = 'gestor-facturacion'
export const DB_VERSION = 1

let connection: Promise<Database> | null = null

export function database(): Promise<Database> {
  connection ??= openDB<FacturacionDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('config')
      db.createObjectStore('clients', { keyPath: 'id' })
      db.createObjectStore('logos', { keyPath: 'id' })
      // La unicidad del número la garantiza la propia base de datos, también
      // cuando hay dos pestañas abiertas guardando a la vez.
      db.createObjectStore('invoices', { keyPath: 'id' })
        .createIndex('numberKey', 'numberKey', { unique: true })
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
