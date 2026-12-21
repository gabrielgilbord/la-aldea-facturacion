import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { serializeBackup, type Backup } from '@/data/backup'
import * as repository from '@/data/repository'
import { brandLogo } from '@/documents/brand'
import { defaultSettings, emptyIssuer } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import { nextNumber, numberKey } from '@/domain/numbering'
import type { Receipt } from '@/domain/receipts/types'
import type { Client, ClientSnapshot, Invoice, Issuer, Logo, Series, Settings } from '@/domain/types'
import { MAIN_SERIES } from '@/domain/types'

const byName = (a: Client, b: Client) =>
  Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'es')

/**
 * Estado compartido. Todo cambio se escribe primero en IndexedDB y solo después
 * en memoria: si el navegador no puede guardar, la pantalla no miente.
 * Los objetos se tratan como inmutables; los formularios editan copias.
 */
export const useDataStore = defineStore('data', () => {
  const ready = ref(false)
  const issuer = shallowRef<Issuer>(emptyIssuer())
  const settings = shallowRef<Settings>(defaultSettings())
  const clients = shallowRef<Client[]>([])
  const invoices = shallowRef<Invoice[]>([])
  const logos = shallowRef<ReadonlyMap<string, Logo>>(new Map([[brandLogo.id, brandLogo]]))

  // Avisa a las demás pestañas para que no trabajen con datos antiguos.
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('gestor-facturacion')
  const announce = () => channel?.postMessage('changed')
  channel?.addEventListener('message', () => void load())

  async function load(): Promise<void> {
    await repository.ensureBusinessData()
    const snapshot = await repository.loadAll()
    issuer.value = snapshot.issuer
    settings.value = snapshot.settings
    clients.value = snapshot.clients.sort(byName)
    invoices.value = snapshot.invoices
    logos.value = new Map([brandLogo, ...snapshot.logos].map((logo) => [logo.id, logo]))
    ready.value = true
  }

  const clientById = computed(() => new Map(clients.value.map((client) => [client.id, client])))
  const invoiceById = computed(() => new Map(invoices.value.map((invoice) => [invoice.id, invoice])))
  const drafts = computed(() =>
    invoices.value.filter((invoice) => invoice.status === 'draft')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
  const issued = computed(() => invoices.value.filter((invoice) => invoice.status === 'issued'))
  /** Facturas corregidas por una rectificativa ya finalizada: id original → rectificativa. */
  const rectifiedBy = computed(() =>
    new Map(issued.value.flatMap((invoice) => invoice.rectifies ? [[invoice.rectifies.invoiceId, invoice] as const] : [])))
  const defaultClient = computed(() =>
    (settings.value.defaultClientId && clientById.value.get(settings.value.defaultClientId)) || null)

  const seriesById = (id: string): Series =>
    settings.value.series.find((series) => series.id === id)
    ?? settings.value.series.find((series) => series.id === MAIN_SERIES)!

  function proposeNumber(seriesId: string, ignoreId?: string): string {
    const keys = new Set(invoices.value
      .filter((invoice) => invoice.id !== ignoreId && invoice.number)
      .map((invoice) => numberKey(invoice.seriesId, invoice.number)))
    return nextNumber(seriesById(seriesId), keys)
  }

  /** Factura que ya usa ese número, para avisar antes de guardar. */
  function numberOwner(seriesId: string, number: string, ignoreId: string): Invoice | null {
    if (!number.trim()) return null
    const key = numberKey(seriesId, number)
    return invoices.value.find((invoice) =>
      invoice.id !== ignoreId && invoice.number && numberKey(invoice.seriesId, invoice.number) === key) ?? null
  }

  /** Un borrador muestra los datos actuales del cliente; una finalizada, los congelados. */
  function clientOf(invoice: Invoice): ClientSnapshot | null {
    if (invoice.status === 'issued' || invoice.rectifies) return invoice.client
    return (invoice.clientId && clientById.value.get(invoice.clientId)) || invoice.client
  }

  async function saveInvoice(invoice: Invoice): Promise<Invoice> {
    const auto = invoice.numberMode === 'auto' ? seriesById(invoice.seriesId) : null
    const saved = await repository.saveInvoice({ ...invoice, updatedAt: nowIso() }, auto)
    invoices.value = [...invoices.value.filter((item) => item.id !== saved.id), saved]
    announce()
    return saved
  }

  /** Factura creada desde albaranes: se guarda junto con los albaranes que quedan facturados. */
  async function saveImportedInvoice(invoice: Invoice, receipts: Receipt[]) {
    const auto = invoice.numberMode === 'auto' ? seriesById(invoice.seriesId) : null
    const result = await repository.saveInvoiceWithReceipts({ ...invoice, updatedAt: nowIso() }, auto, receipts)
    invoices.value = [...invoices.value.filter((item) => item.id !== result.invoice.id), result.invoice]
    announce()
    return result
  }

  async function deleteDraft(id: string): Promise<void> {
    await repository.deleteDraft(id)
    invoices.value = invoices.value.filter((invoice) => invoice.id !== id)
    announce()
  }

  async function saveClient(client: Client): Promise<Client> {
    const saved = { ...client, name: client.name.trim(), updatedAt: nowIso() }
    await repository.saveClient(saved)
    clients.value = [...clients.value.filter((item) => item.id !== saved.id), saved].sort(byName)
    announce()
    return saved
  }

  async function deleteClient(id: string): Promise<void> {
    await repository.deleteClient(id)
    clients.value = clients.value.filter((client) => client.id !== id)
    if (settings.value.defaultClientId === id) await saveSettings({ defaultClientId: null })
    announce()
  }

  async function saveIssuer(next: Issuer, logo: Logo | null = null): Promise<void> {
    if (logo) {
      await repository.saveLogo(logo)
      logos.value = new Map([...logos.value, [logo.id, logo]])
    }
    await repository.saveIssuer(next)
    issuer.value = { ...next }
    announce()
  }

  async function saveSettings(changes: Partial<Settings>): Promise<void> {
    const next = { ...settings.value, ...changes }
    await repository.saveSettings(next)
    settings.value = next
    announce()
  }

  function exportBackup(): string {
    return serializeBackup({
      issuer: issuer.value, settings: settings.value, clients: clients.value,
      logos: [...logos.value.values()], invoices: invoices.value,
    }, nowIso())
  }

  async function replaceData(backup: Backup | null): Promise<void> {
    await repository.replaceAll(backup?.snapshot ?? null)
    await load()
    announce()
  }

  return {
    ready, issuer, settings, clients, invoices, logos, clientById, invoiceById, drafts, issued,
    rectifiedBy, defaultClient, load, seriesById, proposeNumber, numberOwner, clientOf,
    saveInvoice, saveImportedInvoice, deleteDraft, saveClient, deleteClient, saveIssuer, saveSettings, exportBackup, replaceData,
  }
})
