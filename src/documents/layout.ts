import type { DocumentModel } from './model'

/** Maquetación pura: decide qué va en cada página sin depender de la librería de PDF. */

export const PAGE = { width: 595.28, height: 841.89 }
const LEFT = 54
const RIGHT = PAGE.width - 54
const WIDTH = RIGHT - LEFT
const TOP = 40
export const BOTTOM = PAGE.height - 56

const SIZE = 9
const LEADING = 12
const CELL = 8
const ROW = 20
const TOTAL_ROW = 19
const HEADER_ROW = 18
const AMOUNT_COLUMN = 118
const CONCEPT_COLUMN = 116

export type Op =
  | { kind: 'text'; x: number; y: number; text: string; size: number; bold: boolean; gray: boolean }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'fill'; x: number; y: number; w: number; h: number }
  | { kind: 'logo'; x: number; y: number; w: number; h: number }

export type Measure = (text: string, size: number, bold: boolean) => number
type Align = 'left' | 'center' | 'right'

/** Parte por palabras y, si una sola no cabe, por letras. */
export function wrap(text: string, width: number, size: number, bold: boolean, measure: Measure): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let current = ''
    for (let word of paragraph.split(' ')) {
      const candidate = current ? `${current} ${word}` : word
      if (measure(candidate, size, bold) <= width) {
        current = candidate
        continue
      }
      if (current) lines.push(current)
      while (measure(word, size, bold) > width && word.length > 1) {
        let cut = word.length - 1
        while (cut > 1 && measure(word.slice(0, cut), size, bold) > width) cut -= 1
        lines.push(word.slice(0, cut))
        word = word.slice(cut)
      }
      current = word
    }
    lines.push(current)
  }
  return lines
}

interface Row { label: string[]; amount: string; height: number; section: number }

export function layoutDocument(model: DocumentModel, measure: Measure): Op[][] {
  const pages: Op[][] = [[]]
  let y = TOP
  const page = () => pages[pages.length - 1]!

  const text = (
    value: string, x: number, baseline: number,
    { size = SIZE, bold = false, gray = false, align = 'left' as Align } = {},
  ) => {
    if (!value) return
    const offset = align === 'left' ? 0 : measure(value, size, bold) / (align === 'center' ? 2 : 1)
    page().push({ kind: 'text', x: x - offset, y: baseline, text: value, size, bold, gray })
  }
  const line = (x1: number, y1: number, x2: number, y2: number) => page().push({ kind: 'line', x1, y1, x2, y2 })
  /** Centra en vertical un bloque de líneas dentro de una celda. */
  const cell = (
    lines: string[], x: number, top: number, height: number, options: { bold?: boolean; align?: Align } = {},
  ) => {
    const first = top + (height - lines.length * LEADING) / 2 + LEADING - 2.9
    lines.forEach((value, index) => text(value, x, first + index * LEADING, options))
  }

  // Cabecera: emisor a la izquierda; título, número y fecha a la derecha.
  const half = WIDTH * 0.56
  let leftY = TOP
  if (model.logo) {
    const scale = Math.min(132 / model.logo.width, 66 / model.logo.height)
    const w = model.logo.width * scale
    const h = model.logo.height * scale
    page().push({ kind: 'logo', x: LEFT, y: leftY, w, h })
    leftY += h + 8
  }
  leftY += 11
  for (const value of wrap(model.issuerName, half, 12, true, measure)) {
    text(value, LEFT, leftY, { size: 12, bold: true })
    leftY += 14
  }
  for (const entry of model.issuerLines) {
    for (const value of wrap(entry, half, SIZE, false, measure)) {
      text(value, LEFT, leftY)
      leftY += LEADING
    }
  }

  const side = WIDTH - half - 16
  let rightY = TOP + 20
  const titleSize = measure(model.title, 20, true) <= side ? 20 : 14
  text(model.title, RIGHT, rightY, { size: titleSize, bold: true, gray: true, align: 'right' })
  rightY += 26
  for (const value of wrap(`FACTURA N.º ${model.number || '—'}`, side, 10, true, measure)) {
    text(value, RIGHT, rightY, { size: 10, bold: true, align: 'right' })
    rightY += 14
  }
  text(`FECHA: ${model.date || '—'}`, RIGHT, rightY, { align: 'right' })
  rightY += LEADING
  if (model.draft) {
    text('BORRADOR', RIGHT, rightY + 2, { bold: true, gray: true, align: 'right' })
    rightY += LEADING + 2
  }

  // Destinatario.
  y = Math.max(leftY, rightY) + 12
  text('A:', LEFT, y, { bold: true })
  y += LEADING
  const recipient: [string, boolean][] = [
    [model.recipientName, false], [model.recipientReference, true],
    ...model.recipientLines.map((value): [string, boolean] => [value, false]),
    [model.paymentTerms, true],
  ]
  for (const [entry, bold] of recipient) {
    if (!entry) continue
    for (const value of wrap(entry, WIDTH * 0.7, SIZE, bold, measure)) {
      text(value, LEFT, y, { bold })
      y += LEADING
    }
  }
  if (model.rectification) {
    y += 6
    for (const value of wrap(model.rectification, WIDTH, SIZE, false, measure)) {
      text(value, LEFT, y)
      y += LEADING
    }
  }
  y += 8

  // Tabla. La columna de agrupación desaparece si no se usa.
  const hasConcept = Boolean(model.conceptHeading) || model.sections.some((section) => section.center)
  const labelLeft = LEFT + (hasConcept ? CONCEPT_COLUMN : 0)
  const amountLeft = RIGHT - AMOUNT_COLUMN
  const labelWidth = amountLeft - labelLeft - CELL * 2

  const rows: Row[] = model.sections.flatMap((section, index) =>
    section.rows.map((row) => {
      const label = wrap(row.label, labelWidth, SIZE, false, measure)
      return { label, amount: row.amount, section: index, height: Math.max(ROW, label.length * LEADING + CELL) }
    }))
  const centers = model.sections.map((section) =>
    section.center ? wrap(section.center, CONCEPT_COLUMN - CELL * 2, SIZE, false, measure) : [])
  // Un centro con nombre largo y pocos albaranes necesita filas más altas.
  centers.forEach((lines, index) => {
    const own = rows.filter((row) => row.section === index)
    const missing = lines.length * LEADING + CELL - own.reduce((sum, row) => sum + row.height, 0)
    if (missing > 0) own.forEach((row) => { row.height += missing / own.length })
  })

  const headingLines = wrap(model.conceptHeading || 'CONCEPTO', CONCEPT_COLUMN - CELL * 2, SIZE, true, measure)
  const headerHeight = hasConcept ? Math.max(HEADER_ROW, headingLines.length * LEADING + 6) : HEADER_ROW

  const continueOnNewPage = () => {
    pages.push([])
    y = TOP + 10
    const heading = `${model.title} N.º ${model.number || '—'} (continuación)`
    text(heading, RIGHT, y, { align: 'right' })
    const room = WIDTH - measure(heading, SIZE, false) - 16
    text(wrap(model.issuerName, room, SIZE, true, measure)[0]!, LEFT, y, { bold: true })
    y += 16
  }
  const drawHeader = () => {
    page().push({ kind: 'fill', x: LEFT, y, w: WIDTH, h: headerHeight })
    line(LEFT, y, RIGHT, y)
    const edges = hasConcept ? [LEFT, labelLeft, amountLeft, RIGHT] : [LEFT, amountLeft, RIGHT]
    for (const x of edges) line(x, y, x, y + headerHeight)
    if (hasConcept) cell(headingLines, LEFT + CONCEPT_COLUMN / 2, y, headerHeight, { bold: true, align: 'center' })
    cell(['ALBARÁN RELACIONADO'], (labelLeft + amountLeft) / 2, y, headerHeight, { bold: true, align: 'center' })
    cell(['TOTAL'], RIGHT - CELL, y, headerHeight, { bold: true, align: 'right' })
    y += headerHeight
    line(LEFT, y, RIGHT, y)
  }
  const drawRows = (chunk: Row[]) => {
    let index = 0
    while (index < chunk.length) {
      const { section } = chunk[index]!
      const top = y
      while (index < chunk.length && chunk[index]!.section === section) {
        const row = chunk[index]!
        cell(row.label, (labelLeft + amountLeft) / 2, y, row.height, { align: 'center' })
        cell([row.amount], RIGHT - CELL, y, row.height, { align: 'right' })
        y += row.height
        line(labelLeft, y, RIGHT, y)
        index += 1
      }
      for (const x of [labelLeft, amountLeft, RIGHT]) line(x, top, x, y)
      if (hasConcept) {
        line(LEFT, top, LEFT, y)
        line(LEFT, y, labelLeft, y)
        const fitting = Math.max(1, Math.floor((y - top - 4) / LEADING))
        cell(centers[section]!.slice(0, fitting), LEFT + CONCEPT_COLUMN / 2, top, y - top, { align: 'center' })
      }
    }
  }

  const totalLabels = model.totals.map((item) =>
    wrap(item.label, amountLeft - LEFT - CELL * 2, SIZE, item.strong, measure))
  const totalHeights = totalLabels.map((lines) => Math.max(TOTAL_ROW, lines.length * LEADING + 7))
  const totalsHeight = totalHeights.reduce((sum, height) => sum + height, 0)

  // Reparto de filas: los totales no se cortan y, si cambian de página, arrastran
  // los últimos albaranes para no quedar solos.
  let index = 0
  while (index < rows.length) {
    if (y + headerHeight + rows[index]!.height > BOTTOM) continueOnNewPage()
    drawHeader()
    const available = BOTTOM - y
    let height = 0
    let end = index
    while (end < rows.length && (end === index || height + rows[end]!.height <= available)) {
      height += rows[end++]!.height
    }
    const totalsFit = height + totalsHeight <= available
    if (end === rows.length && !totalsFit) end = Math.max(index + 1, end - 2)
    drawRows(rows.slice(index, end))
    index = end
    if (index < rows.length || !totalsFit) continueOnNewPage()
  }

  model.totals.forEach((item, position) => {
    const height = totalHeights[position]!
    if (position === model.totals.length - 1) {
      page().push({ kind: 'fill', x: amountLeft, y, w: AMOUNT_COLUMN, h: height })
    }
    cell(totalLabels[position]!, amountLeft - CELL, y, height, { bold: item.strong, align: 'right' })
    cell([item.value], RIGHT - CELL, y, height, { bold: item.strong, align: 'right' })
    line(amountLeft, y, amountLeft, y + height)
    line(RIGHT, y, RIGHT, y + height)
    y += height
    line(amountLeft, y, RIGHT, y)
  })

  // Pie: fluye tras los totales y cambia de página línea a línea si hace falta.
  const flow = (value: string, gap: number, bold: boolean, align: Align) => {
    if (!value) return
    y += gap
    for (const entry of wrap(value, WIDTH, SIZE, bold, measure)) {
      if (y > BOTTOM) {
        continueOnNewPage()
        y += 10
      }
      text(entry, align === 'center' ? PAGE.width / 2 : LEFT, y, { bold, align })
      y += LEADING
    }
  }
  flow(model.paymentText, 26, false, 'left')
  flow(model.extraInfo, model.paymentText ? 8 : 26, false, 'left')
  flow(model.thanksText, 26, true, 'center')

  if (pages.length > 1) {
    pages.forEach((ops, position) => {
      const value = `Página ${position + 1} de ${pages.length}`
      ops.push({
        kind: 'text', x: RIGHT - measure(value, 8, false), y: PAGE.height - 30,
        text: value, size: 8, bold: false, gray: true,
      })
    })
  }
  return pages
}
