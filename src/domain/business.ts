import { BRAND_LOGO_ID, defaultSettings } from './factories'
import { MAIN_SERIES, type Client, type Issuer, type Settings } from './types'

/**
 * Datos fijos de M La Aldea, sacados de sus facturas 06123 y 06124. La aplicación
 * es solo para este negocio: vienen puestos de serie y sustituyen a los de prueba.
 */
export const BUSINESS_ISSUER: Issuer = {
  name: 'Miguel Ángel Ortega Santiago', taxId: '44.321.129 - Z', address: 'Calle Vía 8014, Nº 20',
  postalCode: '', city: 'Tamaraceite', province: 'Las Palmas', phone: '656 53 52 92',
  email: 'miguelangelortegasantiago1@gmail.com', logoId: BRAND_LOGO_ID,
  paymentText: 'Todos los cheques se extenderán a nombre de Miguel Ángel Ortega Santiago',
  thanksText: '¡GRACIAS POR SU CONFIANZA!', extraInfo: '',
}

export const BUSINESS_CLIENT_ID = 'prodalca'

export const businessClient = (now: string): Client => ({
  id: BUSINESS_CLIENT_ID, name: 'PRODALCA ESPAÑA S.A.U.', taxId: 'A-38013611', address: '', postalCode: '',
  city: 'Las Palmas', province: '', country: '', email: '', phone: '', paymentTerms: 'Pago Mensual',
  usualReference: '', usualConcept: 'DISA / SHELL', usualCenter: '', notes: '', favorite: true,
  createdAt: now, updatedAt: now,
})

/** La última factura que nos pasaron es la 06124: se sigue desde la 06125. */
export const BUSINESS_NEXT_NUMBER = 6125

/**
 * Completa la configuración con los datos del negocio sin pisar lo que el
 * usuario ya haya cambiado. `hasInvoices` evita mover una numeración en uso.
 */
export function withBusinessSettings(settings: Settings, hasInvoices: boolean, clientId: string): Settings {
  const next = structuredClone(settings)
  const main = next.series.find((item) => item.id === MAIN_SERIES)
  const untouched = defaultSettings().series.find((item) => item.id === MAIN_SERIES)!
  if (main && !hasInvoices && main.start === untouched.start && main.padding === untouched.padding && !main.prefix) {
    main.padding = 5
    main.start = BUSINESS_NEXT_NUMBER
  }
  if (next.defaultTax.mode === 'pending') {
    next.defaultTax = { ...next.defaultTax, mode: 'amount', label: 'IMPUESTO SOBRE LAS VENTAS', amount: 0, rate: null }
  }
  next.defaultClientId ??= clientId
  next.fuelImport.clientIds.DISA ??= clientId
  next.fuelImport.clientIds.SHELL ??= clientId
  if (!hasInvoices) next.fuelImport.seriesId = MAIN_SERIES
  next.business = true
  return next
}
