import type { ReadLine, ReadText } from '@/domain/receipts/parse'

/** Lo que devuelve el OCR (tesseract.js) con `{ blocks: true }`; solo lo que se usa. */
export interface OcrPage {
  blocks: { paragraphs: { lines: { words: { text: string; confidence: number }[] }[] }[] }[] | null
}

export function fromOcr(page: OcrPage): ReadText {
  const lines: ReadLine[] = (page.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) =>
    paragraph.lines.map((line) => ({
      words: line.words
        .map((word) => ({ text: word.text.trim(), confidence: Math.round(word.confidence) }))
        .filter((word) => word.text),
    }))))
  return { lines: lines.filter((line) => line.words.length) }
}

/** Trozo de texto de un PDF con su posición (de pdf.js). */
export interface PdfTextItem { str: string; transform: number[] }

/**
 * Un PDF con capa de texto no necesita OCR: el texto es exacto. Se agrupan los
 * trozos por altura para rehacer las líneas y se les da confianza alta.
 */
export function fromPdfText(items: PdfTextItem[], confidence = 98): ReadText {
  const rows: { y: number; parts: { x: number; text: string }[] }[] = []
  for (const item of items) {
    if (!item.str.trim()) continue
    const x = item.transform[4] ?? 0
    const y = item.transform[5] ?? 0
    const row = rows.find((candidate) => Math.abs(candidate.y - y) < 3)
    if (row) row.parts.push({ x, text: item.str })
    else rows.push({ y, parts: [{ x, text: item.str }] })
  }
  return {
    lines: rows
      .sort((a, b) => b.y - a.y)
      .map((row) => ({
        words: row.parts.sort((a, b) => a.x - b.x)
          .flatMap((part) => part.text.split(/\s+/))
          .filter(Boolean)
          .map((text) => ({ text, confidence })),
      })),
  }
}

export const plainText = (read: ReadText) =>
  read.lines.map((line) => line.words.map((word) => word.text).join(' ')).join('\n')
