import { jsPDF } from 'jspdf'
import { layoutDocument } from './layout'
import type { DocumentModel } from './model'

export interface DocumentFonts {
  /** Archivos TTF en base64. */
  regular: string
  bold: string
}

const FONT = 'Arimo'

/** Los caracteres sin dibujo en la fuente (emojis, controles) saldrían como cuadros vacíos. */
const printable = (text: string): string =>
  text.normalize('NFC').replace(/\t/g, ' ')
    .replace(/[^\P{Cc}\n]|\p{Extended_Pictographic}(?<![©®™])|[​-‏️]/gu, '')

function cleanModel<T>(value: T): T {
  if (typeof value === 'string') return (value.startsWith('data:') ? value : printable(value)) as T
  if (Array.isArray(value)) return value.map(cleanModel) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanModel(item)])) as T
  }
  return value
}

/** Genera el PDF A4 con texto seleccionable y fuentes incrustadas. */
export function renderPdf(source: DocumentModel, fonts: DocumentFonts): Uint8Array<ArrayBuffer> {
  const model = cleanModel(source)
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true })
  doc.addFileToVFS('Arimo-Regular.ttf', fonts.regular)
  doc.addFont('Arimo-Regular.ttf', FONT, 'normal')
  doc.addFileToVFS('Arimo-Bold.ttf', fonts.bold)
  doc.addFont('Arimo-Bold.ttf', FONT, 'bold')
  doc.setLanguage('es-ES')
  doc.setProperties({ title: `Factura ${model.number}`.trim(), author: model.issuerName })

  const use = (size: number, bold: boolean) => {
    doc.setFont(FONT, bold ? 'bold' : 'normal')
    doc.setFontSize(size)
  }
  const measure = (text: string, size: number, bold: boolean) => {
    use(size, bold)
    return doc.getTextWidth(text)
  }

  layoutDocument(model, measure).forEach((ops, index) => {
    if (index) doc.addPage('a4')
    doc.setDrawColor(176, 176, 176)
    doc.setLineWidth(0.6)
    // Los fondos van primero para no tapar líneas ni texto.
    for (const op of ops) {
      if (op.kind !== 'fill') continue
      doc.setFillColor(243, 243, 243)
      doc.rect(op.x, op.y, op.w, op.h, 'F')
    }
    for (const op of ops) {
      if (op.kind === 'line') doc.line(op.x1, op.y1, op.x2, op.y2)
      if (op.kind === 'logo' && model.logo) {
        const format = model.logo.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG'
        doc.addImage(model.logo.dataUrl, format, op.x, op.y, op.w, op.h, model.logo.id)
      }
      if (op.kind === 'text') {
        use(op.size, op.bold)
        const shade = op.gray ? 89 : 20
        doc.setTextColor(shade, shade, shade)
        doc.text(op.text, op.x, op.y)
      }
    }
  })
  return new Uint8Array(doc.output('arraybuffer'))
}
