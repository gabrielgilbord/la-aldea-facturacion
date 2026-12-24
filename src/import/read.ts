import type { ReadText } from '@/domain/receipts/parse'
import type { Box, ReadLine } from '@/domain/receipts/split'

/** Lo que devuelve el OCR (tesseract.js) con `{ blocks: true }`; solo lo que se usa. */
export interface OcrPage {
  blocks: { paragraphs: { lines: { words: { text: string; confidence: number; bbox: Box }[] }[] }[] }[] | null
}

export function fromOcr(page: OcrPage): ReadText {
  const lines: ReadLine[] = (page.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) =>
    paragraph.lines.map((line) => ({
      words: line.words
        .map((word) => ({ text: word.text.trim(), confidence: Math.round(word.confidence), box: word.bbox }))
        .filter((word) => word.text),
    }))))
  return { lines: lines.filter((line) => line.words.length) }
}

/** Trozo de texto de un PDF con su posición (de pdf.js). */
export interface PdfTextItem { str: string; transform: number[]; width?: number }

/**
 * Un PDF con capa de texto no necesita OCR: el texto es exacto. Se agrupan los
 * trozos por altura para rehacer las líneas y se les da confianza alta.
 */
export function fromPdfText(items: PdfTextItem[], confidence = 98): ReadText {
  const rows: { y: number; parts: { x: number; width: number; text: string }[] }[] = []
  for (const item of items) {
    if (!item.str.trim()) continue
    const x = item.transform[4] ?? 0
    const y = item.transform[5] ?? 0
    const row = rows.find((candidate) => Math.abs(candidate.y - y) < 3)
    const part = { x, width: item.width ?? item.str.length * 6, text: item.str }
    if (row) row.parts.push(part)
    else rows.push({ y, parts: [part] })
  }
  return {
    lines: rows
      .sort((a, b) => b.y - a.y)
      .map((row) => ({
        words: row.parts.sort((a, b) => a.x - b.x)
          .flatMap((part) => [...part.text.matchAll(/\S+/g)].map((match) => {
            const x = (index: number) => part.x + (part.width * index) / part.text.length
            // En un PDF la altura crece hacia arriba; aquí, como en una foto, hacia abajo.
            return {
              text: match[0], confidence,
              box: { x0: x(match.index), x1: x(match.index + match[0].length), y0: -row.y - 8, y1: -row.y },
            }
          })),
      })),
  }
}

export const plainText = (read: ReadText) =>
  read.lines.map((line) => line.words.map((word) => word.text).join(' ')).join('\n')
