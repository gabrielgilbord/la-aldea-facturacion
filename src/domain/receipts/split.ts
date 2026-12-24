/**
 * Separa los albaranes que salen en una misma foto. Trabaja con la posición de
 * las palabras: cada «ALBARÁN nº» es un ancla y se busca por dónde cortar para
 * que en cada trozo quede una sola.
 */

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Una palabra leída, dónde está y lo seguro que está el lector de ella (0-100). */
export interface ReadWord { text: string; confidence: number; box: Box }
export interface ReadLine { words: ReadWord[] }

export interface Anchor { number: string; box: Box }

const middle = (from: number, to: number) => (from + to) / 2
export const unionBox = (boxes: Box[]): Box => ({
  x0: Math.min(...boxes.map((box) => box.x0)), y0: Math.min(...boxes.map((box) => box.y0)),
  x1: Math.max(...boxes.map((box) => box.x1)), y1: Math.max(...boxes.map((box) => box.y1)),
})

export function medianHeight(words: ReadWord[]): number {
  const heights = words.map((word) => word.box.y1 - word.box.y0).sort((a, b) => a - b)
  return heights[Math.floor(heights.length / 2)] || 1
}

/** Rehace las filas por altura: el OCR a veces separa «TOTAL» de su importe si están lejos. */
export function rowsOf(words: ReadWord[]): ReadLine[] {
  const rows: { words: ReadWord[]; y: number }[] = []
  const reach = medianHeight(words) * 0.6
  for (const word of [...words].sort((a, b) => middle(a.box.y0, a.box.y1) - middle(b.box.y0, b.box.y1))) {
    const y = middle(word.box.y0, word.box.y1)
    const row = rows.at(-1)
    if (row && y - row.y <= reach) {
      row.words.push(word)
      row.y += (y - row.y) / row.words.length
    } else rows.push({ words: [word], y })
  }
  return rows.map((row) => ({ words: row.words.sort((a, b) => a.box.x0 - b.box.x0) }))
}

/** Huecos sin ninguna palabra a lo ancho. Lo leído con poca seguridad suele ser el fondo: no cuenta. */
function columnGaps(words: ReadWord[]): [number, number][] {
  const spans = words.filter((word) => word.confidence >= 40).map((word) => [word.box.x0, word.box.x1] as const)
    .sort((a, b) => a[0] - b[0])
  const gaps: [number, number][] = []
  let end = spans[0]?.[1] ?? 0
  for (const [from, to] of spans) {
    if (from > end) gaps.push([end, from])
    end = Math.max(end, to)
  }
  return gaps
}

/** Corte vertical entre albaranes puestos uno al lado del otro. */
function cutX(words: ReadWord[], anchors: Anchor[], force: boolean): number | null {
  const separates = (x: number) =>
    anchors.some((item) => item.box.x1 <= x) && anchors.some((item) => item.box.x0 >= x)
    && anchors.every((item) => item.box.x1 <= x || item.box.x0 >= x)
  const clear = columnGaps(words)
    .filter(([from, to]) => to - from >= medianHeight(words) && separates(middle(from, to)))
    .sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0]
  if (clear) return middle(...clear)
  if (!force) return null
  // Sin hueco limpio (fotos torcidas): por donde menos palabras se corten.
  const sorted = [...anchors].sort((a, b) => a.box.x0 - b.box.x0)
  let best: { x: number; crossed: number } | null = null
  for (let index = 1; index < sorted.length; index += 1) {
    const from = sorted[index - 1]!.box.x1
    const to = sorted[index]!.box.x0
    for (let step = 1; step < 40; step += 1) {
      const x = from + ((to - from) * step) / 40
      if (!separates(x)) continue
      const crossed = words.filter((word) => word.box.x0 < x && word.box.x1 > x).length
      if (!best || crossed <= best.crossed) best = { x, crossed }
    }
  }
  return best?.x ?? null
}

const text = (line: ReadLine) => line.words.map((word) => word.text).join(' ').toUpperCase()

/** Corte horizontal entre albaranes apilados: el hueco más grande después del total del de arriba. */
function cutY(words: ReadWord[], anchors: Anchor[]): number | null {
  const sorted = [...anchors].sort((a, b) => a.box.y0 - b.box.y0)
  let pair: [Anchor, Anchor] | null = null
  for (let index = 1; index < sorted.length; index += 1) {
    const candidate: [Anchor, Anchor] = [sorted[index - 1]!, sorted[index]!]
    const distance = (items: [Anchor, Anchor]) => items[1].box.y0 - items[0].box.y1
    if (distance(candidate) >= 0 && (!pair || distance(candidate) > distance(pair))) pair = candidate
  }
  if (!pair) return null
  const top = middle(pair[0].box.y0, pair[0].box.y1)
  const bottom = middle(pair[1].box.y0, pair[1].box.y1)
  const rows = rowsOf(words.filter((word) => word.confidence >= 40 || /\d/.test(word.text)))
    .map((line) => ({ line, box: unionBox(line.words.map((word) => word.box)) }))
    .filter(({ box }) => middle(box.y0, box.y1) >= top - 1 && middle(box.y0, box.y1) <= bottom + 1)
  const lastTotal = rows.findLastIndex(({ line }, index) =>
    index < rows.length - 1 && /\bTOTAL\b(?!\s+(?:LITROS|UNID))/.test(text(line)))
  let best: { y: number; gap: number } | null = null
  for (let index = Math.max(0, lastTotal); index < rows.length - 1; index += 1) {
    const gap = rows[index + 1]!.box.y0 - rows[index]!.box.y1
    if (!best || gap > best.gap) best = { y: middle(rows[index]!.box.y1, rows[index + 1]!.box.y0), gap }
  }
  return best?.y ?? middle(pair[0].box.y1, pair[1].box.y0)
}

/** Reparte las líneas entre los dos lados de un corte, partiendo las que lo cruzan. */
function divide(lines: ReadLine[], isFirst: (box: Box) => boolean): [ReadLine[], ReadLine[]] {
  const side = (first: boolean) => lines
    .map((line) => ({ words: line.words.filter((word) => isFirst(word.box) === first) }))
    .filter((line) => line.words.length)
  return [side(true), side(false)]
}

/** Devuelve un grupo de líneas por ancla. Con una o ninguna, todo junto. */
export function splitByAnchors(lines: ReadLine[], anchors: Anchor[]): ReadLine[][] {
  if (anchors.length < 2) return [lines]
  const words = lines.flatMap((line) => line.words)
  const x = cutX(words, anchors, false)
  const y = x === null ? cutY(words, anchors) : null
  const cut = x ?? y ?? cutX(words, anchors, true)
  if (cut === null) return [lines]
  const isFirst = x === null && y !== null
    ? (box: Box) => middle(box.y0, box.y1) < cut
    : (box: Box) => middle(box.x0, box.x1) < cut
  const [first, second] = divide(lines, isFirst)
  const firstAnchors = anchors.filter((item) => isFirst(item.box))
  if (!firstAnchors.length || firstAnchors.length === anchors.length) return [lines]
  return [
    ...splitByAnchors(first, firstAnchors),
    ...splitByAnchors(second, anchors.filter((item) => !isFirst(item.box))),
  ]
}
