import { readFileSync } from 'node:fs'
import { emptyClient, emptyIssuer, newInvoice, defaultSettings } from '@/domain/factories'
import { newLine } from '@/domain/lines'
import type { Client, Invoice, Issuer } from '@/domain/types'
import type { DocumentFonts } from '@/documents/render'

const font = (path: string) =>
  readFileSync(`node_modules/@expo-google-fonts/arimo/${path}`).toString('base64')

export const fonts = (): DocumentFonts => ({
  regular: font('400Regular/Arimo_400Regular.ttf'),
  bold: font('700Bold/Arimo_700Bold.ttf'),
})

export const testIssuer = (): Issuer => ({
  ...emptyIssuer(), name: 'Obrador Ficticio (PRUEBA)', taxId: '00000000T',
  address: 'Calle Inventada, 1', postalCode: '00000', city: 'Villaprueba', province: 'Provincia Ficticia',
  phone: '000 000 000', email: 'obrador@example.com',
  paymentText: 'Pago por transferencia a la cuenta indicada.',
})

export const testClient = (): Client => ({
  ...emptyClient(), name: 'Cliente de Prueba, S.L.', taxId: 'B00000000', address: 'Avenida Ejemplo, 2',
  postalCode: '00001', city: 'Villaprueba', paymentTerms: 'Pago mensual',
  usualReference: 'TIENDA NORTE', usualConcept: 'GRUPO / MARCA', usualCenter: 'NORTE',
})

export function testInvoice(lines: [string, number | null][], changes: Partial<Invoice> = {}): Invoice {
  const invoice = newInvoice(defaultSettings(), testClient(), '2025-08-31')
  invoice.sections[0]!.lines = lines.map(([ref, amount]) => newLine(ref, amount))
  invoice.tax = { ...invoice.tax, mode: 'amount', amount: 0 }
  return Object.assign(invoice, changes)
}
