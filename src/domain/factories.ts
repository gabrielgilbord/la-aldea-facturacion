import { newId, nowIso } from './ids'
import { newLine, newSection } from './lines'
import { today } from './periods'
import { isEmptyLine } from './totals'
import {
  FUEL_SERIES, MAIN_SERIES, RECTIFYING_SERIES,
  type Client, type ClientSnapshot, type Invoice, type Issuer, type Settings, type TaxConfig,
} from './types'

export const BRAND_LOGO_ID = 'marca-m-la-aldea'

export const emptyIssuer = (): Issuer => ({
  name: '', taxId: '', address: '', postalCode: '', city: '', province: '',
  phone: '', email: '', logoId: BRAND_LOGO_ID, paymentText: '',
  thanksText: '¡GRACIAS POR SU CONFIANZA!', extraInfo: '',
})

export const pendingTax = (): TaxConfig => ({
  mode: 'pending', label: 'IMPUESTO SOBRE LAS VENTAS', rate: null, amount: null, includeCharges: false,
})

export const defaultSettings = (): Settings => ({
  numberMode: 'auto',
  series: [
    { id: MAIN_SERIES, name: 'General', prefix: '', padding: 4, start: 1 },
    { id: RECTIFYING_SERIES, name: 'Rectificativas', prefix: 'R-', padding: 4, start: 1 },
    { id: FUEL_SERIES, name: 'Gasolineras', prefix: 'G-', padding: 4, start: 1 },
  ],
  fuelImport: { clientIds: { DISA: null, SHELL: null }, seriesId: FUEL_SERIES },
  defaultTax: pendingTax(),
  defaultClientId: null,
  lastBackupAt: null,
  demo: false,
  business: false,
})

/**
 * Completa la configuración guardada con lo que ha ido apareciendo en versiones
 * posteriores (series nuevas, importación de albaranes) sin tocar lo que ya había.
 */
export function completeSettings(stored: Partial<Settings> | undefined): Settings {
  const defaults = defaultSettings()
  const series = defaults.series.map((base) => stored?.series?.find((item) => item.id === base.id) ?? base)
  const fuel = stored?.fuelImport
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
  return {
    ...defaults,
    ...stored,
    series,
    fuelImport: {
      clientIds: { DISA: text(fuel?.clientIds?.DISA), SHELL: text(fuel?.clientIds?.SHELL) },
      seriesId: series.some((item) => item.id === fuel?.seriesId) ? fuel!.seriesId : FUEL_SERIES,
    },
  }
}

export const emptyClient = (): Client => ({
  id: newId(), name: '', taxId: '', address: '', postalCode: '', city: '', province: '',
  country: '', email: '', phone: '', paymentTerms: '', usualReference: '', usualConcept: '',
  usualCenter: '', notes: '', favorite: false, createdAt: nowIso(), updatedAt: nowIso(),
})

export const snapshotClient = (client: ClientSnapshot): ClientSnapshot => ({
  name: client.name, taxId: client.taxId, address: client.address,
  postalCode: client.postalCode, city: client.city, province: client.province,
  country: client.country,
})

/** Vuelca en la factura todo lo que se puede recuperar del cliente. */
export function applyClient(invoice: Invoice, client: Client): void {
  invoice.clientId = client.id
  invoice.client = snapshotClient(client)
  invoice.paymentTerms = client.paymentTerms
  invoice.reference = client.usualReference
  invoice.concept = client.usualConcept
  if (invoice.sections[0]) invoice.sections[0].center = client.usualCenter
}

export function newInvoice(settings: Settings, client: Client | null, date = today()): Invoice {
  const invoice: Invoice = {
    id: newId(), status: 'draft', seriesId: MAIN_SERIES, number: '',
    numberMode: settings.numberMode, date, clientId: null, client: null, issuer: null,
    paymentTerms: '', reference: '', concept: '', sections: [newSection()],
    tax: { ...settings.defaultTax }, handling: null, shipping: null, adjustments: [],
    paymentText: null, thanksText: null, rectifies: null,
    createdAt: nowIso(), updatedAt: nowIso(), issuedAt: null,
  }
  if (client) applyClient(invoice, client)
  return invoice
}

/**
 * Corrige una factura finalizada sin tocarla: crea un borrador nuevo que la cita.
 * `cancel` invierte los importes para anularla; `replace` copia los datos para corregirlos.
 */
export function newRectification(
  original: Invoice, kind: 'cancel' | 'replace', reason: string, date = today(),
): Invoice {
  const sign = (value: number | null) => (value && kind === 'cancel' ? -value : value)
  return {
    ...structuredClone(original),
    id: newId(), status: 'draft', seriesId: RECTIFYING_SERIES, number: '', numberMode: 'auto',
    date, issuer: null,
    sections: original.sections.map((section) => ({
      id: newId(), center: section.center,
      lines: section.lines.filter((line) => !isEmptyLine(line))
        .map((line) => newLine(line.ref, sign(line.amount))),
    })),
    // Los porcentajes se recalculan sobre la base ya invertida; solo cambian los importes fijos.
    tax: { ...original.tax, amount: sign(original.tax.amount) },
    handling: sign(original.handling), shipping: sign(original.shipping),
    adjustments: original.adjustments.map((item) => ({
      ...item, id: newId(), amount: sign(item.amount),
    })),
    rectifies: { invoiceId: original.id, number: original.number, date: original.date, reason },
    createdAt: nowIso(), updatedAt: nowIso(), issuedAt: null,
  }
}
