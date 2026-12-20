import { lineLabel } from '@/domain/lines'
import { formatEuro, formatRate } from '@/domain/money'
import { formatDate } from '@/domain/periods'
import { computeTotals, isEmptyLine } from '@/domain/totals'
import type { ClientSnapshot, Invoice, Issuer, Logo } from '@/domain/types'

export interface DocumentModel {
  title: string
  draft: boolean
  number: string
  date: string
  logo: Logo | null
  issuerName: string
  issuerLines: string[]
  recipientName: string
  recipientReference: string
  recipientLines: string[]
  paymentTerms: string
  rectification: string
  conceptHeading: string
  sections: { center: string; rows: { label: string; amount: string }[] }[]
  totals: { label: string; value: string; strong: boolean }[]
  paymentText: string
  extraInfo: string
  thanksText: string
}

const join = (...parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(' ')

/**
 * Traduce una factura a los textos exactos del documento. La vista previa y la
 * descarga parten de aquí, así que no pueden mostrar cantidades distintas.
 */
export function buildDocument(
  invoice: Invoice, currentIssuer: Issuer, client: ClientSnapshot | null, logos: ReadonlyMap<string, Logo>,
): DocumentModel {
  const issuer = invoice.issuer ?? currentIssuer
  const totals = computeTotals(invoice)
  const { tax, rectifies } = invoice

  const sections = invoice.sections
    .map((section) => ({
      center: section.center.trim(),
      rows: section.lines.filter((line) => !isEmptyLine(line)).map((line) => ({
        label: lineLabel(line.ref),
        amount: line.amount === null || Number.isNaN(line.amount) ? '' : formatEuro(line.amount),
      })),
    }))
    .filter((section) => section.rows.length)
  if (!sections.length) {
    sections.push({ center: invoice.sections[0]?.center.trim() ?? '', rows: [{ label: '', amount: '' }] })
  }

  const rows: DocumentModel['totals'] = [
    { label: 'SUBTOTAL', value: formatEuro(totals.subtotal), strong: true },
  ]
  if (tax.mode === 'percent' || tax.mode === 'amount') {
    const rate = tax.mode === 'percent' && tax.rate !== null && !Number.isNaN(tax.rate)
      ? ` (${formatRate(tax.rate)} %)` : ''
    rows.push({ label: `${tax.label.trim()}${rate}`, value: formatEuro(totals.tax), strong: false })
  } else if (tax.mode === 'pending') {
    rows.push({ label: 'IMPUESTO', value: 'Sin definir', strong: false })
  }
  rows.push({ label: 'MANIPULACIÓN Y ENVÍO', value: formatEuro(totals.charges), strong: false })
  for (const item of totals.adjustments) {
    rows.push({ label: item.label.trim() || 'AJUSTE', value: formatEuro(item.amount), strong: false })
  }
  rows.push({ label: 'TOTAL A PAGAR', value: formatEuro(totals.total), strong: true })

  const reason = rectifies?.reason.trim()
  return {
    title: rectifies ? 'FACTURA RECTIFICATIVA' : 'FACTURA',
    draft: invoice.status === 'draft',
    number: invoice.number.trim(),
    date: formatDate(invoice.date),
    logo: (issuer.logoId && logos.get(issuer.logoId)) || null,
    issuerName: issuer.name.trim(),
    issuerLines: [
      issuer.taxId.trim() && `N.I.F. ${issuer.taxId.trim()}`,
      issuer.address.trim(),
      join(issuer.postalCode, issuer.city, issuer.province),
      issuer.phone.trim() && `Tel.: ${issuer.phone.trim()}`,
      issuer.email.trim(),
    ].filter(Boolean),
    recipientName: client?.name.trim() ?? '',
    recipientReference: invoice.reference.trim(),
    recipientLines: client
      ? [
          client.taxId.trim(), client.address.trim(),
          join(client.postalCode, client.city, client.province), client.country.trim(),
        ].filter(Boolean)
      : [],
    paymentTerms: invoice.paymentTerms.trim(),
    rectification: rectifies
      ? `Rectifica la factura ${rectifies.number} de ${formatDate(rectifies.date)}.${reason ? ` Motivo: ${reason}` : ''}`
      : '',
    conceptHeading: invoice.concept.trim(),
    sections,
    totals: rows,
    paymentText: (invoice.paymentText ?? issuer.paymentText).trim(),
    extraInfo: issuer.extraInfo.trim(),
    thanksText: (invoice.thanksText ?? issuer.thanksText).trim(),
  }
}
