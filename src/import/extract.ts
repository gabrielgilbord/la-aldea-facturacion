import type { Worker } from 'tesseract.js'
import { ExtractionError, mergeReadings, parseReceipts, type FoundReceipt, type ReadText } from '@/domain/receipts/parse'
import { combineReadings, interpretSlip, pickSlip, SlipError, type SlipPhoto } from '@/domain/receipts/slip'
import type { Box } from '@/domain/receipts/split'
import { DOUBTFUL_BELOW, RECEIPT_FIELDS, type ReceiptReading } from '@/domain/receipts/types'
import type { AiAccess } from './ai'
import { fromOcr, fromPdfText, plainText, type OcrPage, type PdfTextItem } from './read'

/**
 * Lectura de albaranes. Con la lectura con IA activada, las fotos las lee
 * Claude o el servicio de Cloudflare (`ai.ts`), que entienden la letra a mano. Sin ella pasan por OCR local (tesseract.js), que
 * solo sirve para texto impreso, y nada sale del navegador. Los PDF con texto se
 * leen directamente en los dos casos.
 */

/** Un albarán leído. De una misma foto o página pueden salir varios. */
export interface ExtractedReceipt {
  /** El del archivo y, si es un PDF de varias páginas, la página. */
  name: string
  /** Huella para detectar duplicados: la del archivo, más la página y la posición si hay varios. */
  hash: string
  /** Recorte de la foto con este albarán, para revisarlo. */
  image: { type: string; bytes: ArrayBuffer }
  method: 'pdf-text' | 'ocr' | 'ai'
  notes?: string[]
  rawText: string
  reading: ReceiptReading | null
  error: string
}

export type Progress = (message: string) => void

export interface ReadOptions {
  /** Tiendas ya usadas. */
  known: string[]
  /** Acceso a la lectura con IA; sin él se lee en este dispositivo. */
  ai: AiAccess | null
  progress: Progress
  /** Albaranes cortados por el borde de la foto, que no se han incluido. */
  onCutOff: (count: number) => void
}

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
const isHeic = (file: File) => /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(file.name)

export async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

let ocr: Promise<Worker> | null = null

/** El motor de OCR pesa varios megas: se carga una vez, la primera vez que hace falta. */
function ocrWorker(): Promise<Worker> {
  ocr ??= import('tesseract.js').then(({ createWorker }) => {
    const base = new URL('ocr/', document.baseURI).href
    return createWorker('spa', 1, {
      workerPath: `${base}worker.min.js`, corePath: base, langPath: base, gzip: true,
      // Sin almacenar el idioma en otra base del navegador: se sirve desde la propia aplicación.
      cacheMethod: 'none',
      workerBlobURL: false,
    })
  }).catch((error: unknown) => {
    ocr = null
    throw error
  })
  return ocr
}

export async function stopOcr(): Promise<void> {
  const current = ocr
  ocr = null
  await (await current?.catch(() => null))?.terminate()
}

/** Se guarda la foto con detalle para ampliar cada albarán; para localizarlos basta menos. */
const FULL_SIDE = 4000
const FIRST_SIDE = 2600
/** Al releer un recorte pequeño se amplía: el OCR falla con letra de pocos píxeles. */
const CROP_SIDE = 1800

function newCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  return [canvas, context]
}

async function toCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, FULL_SIDE / Math.max(bitmap.width, bitmap.height))
  const [canvas, context] = newCanvas(bitmap.width * scale, bitmap.height * scale)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

/** Trozo de una imagen, con un margen alrededor y escalado. */
function crop(source: HTMLCanvasElement, box: Box, scaleOf: (width: number, height: number) => number): HTMLCanvasElement {
  const margin = Math.max(source.width, source.height) * 0.012
  const x = Math.max(0, box.x0 - margin)
  const y = Math.max(0, box.y0 - margin)
  const width = Math.min(source.width, box.x1 + margin) - x
  const height = Math.min(source.height, box.y1 + margin) - y
  const scale = scaleOf(width, height)
  const [canvas, context] = newCanvas(width * scale, height * scale)
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return canvas
}

const canvasBytes = (canvas: HTMLCanvasElement): Promise<{ type: string; bytes: ArrayBuffer }> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) reject(new ExtractionError('No se ha podido preparar la imagen.'))
    else void blob.arrayBuffer().then((bytes) => resolve({ type: 'image/jpeg', bytes }))
  }, 'image/jpeg', 0.85))

/** `shadows` decide el blanco y negro por zonas: ayuda con sombras y luz desigual. */
async function recognize(canvas: HTMLCanvasElement, shadows = false): Promise<ReadText> {
  const worker = await ocrWorker()
  await worker.setParameters({ thresholding_method: shadows ? '2' : '0' } as Parameters<Worker['setParameters']>[0])
  const { data } = await worker.recognize(canvas, {}, { blocks: true })
  return fromOcr(data as unknown as OcrPage)
}

const isSure = (reading: ReceiptReading) =>
  RECEIPT_FIELDS.every((field) => reading.confidence[field] >= DOUBTFUL_BELOW)

/** Relee un recorte ampliado y se queda con lo más seguro de cada lectura. */
async function reread(
  photo: HTMLCanvasElement, found: FoundReceipt, twin: FoundReceipt | undefined, box: Box, known: string[],
): Promise<ReceiptReading> {
  const readings = [found.reading, ...(twin ? [twin.reading] : [])]
  const image = crop(photo, box, (width, height) => Math.min(3, Math.max(1, CROP_SIDE / Math.max(width, height))))
  for (const shadows of [false, true]) {
    const current = mergeReadings(readings)
    if (isSure(current)) break
    const read = await recognize(image, shadows)
    // Una relectura en blanco no borra lo que ya se había leído.
    if (!read.lines.length) continue
    const again = parseReceipts(read, known).map((item) => item.reading)
    // Si en el margen se ha colado el albarán de al lado, solo vale el que coincide.
    const same = again.length === 1 ? again[0] : again.find((item) => item.number === current.number)
    if (same) readings.push(same)
  }
  return mergeReadings(readings)
}

type Named = Pick<ExtractedReceipt, 'name' | 'hash'>

/** Localiza los albaranes de una foto y lee cada uno por separado. */
async function readPhoto(photo: HTMLCanvasElement, named: Named, { known, progress }: ReadOptions): Promise<ExtractedReceipt[]> {
  const whole: Box = { x0: 0, y0: 0, x1: photo.width, y1: photo.height }
  const shrink = Math.min(1, FIRST_SIDE / Math.max(photo.width, photo.height))
  const small = shrink < 1 ? crop(photo, whole, () => shrink) : photo
  // Dos lecturas de la foto entera: con sombras, una puede ver albaranes que la otra no.
  const passes: FoundReceipt[][] = []
  for (const shadows of [false, true]) {
    const read = await recognize(small, shadows)
    if (read.lines.length) passes.push(parseReceipts(read, known))
  }
  if (!passes.length) throw new ExtractionError('No se ha leído ningún texto. Prueba con una foto más nítida.')
  const numbered = (pass: FoundReceipt[]) => pass.filter((item) => item.reading.number).length
  const [found, other] = passes.sort((a, b) => numbered(b) - numbered(a)) as [FoundReceipt[], FoundReceipt[]?]
  // El mismo albarán en la otra lectura, si las dos han visto los mismos.
  const twin = (item: FoundReceipt) =>
    (other?.length === found.length ? other.find(({ reading }) => found.length === 1 || reading.number === item.reading.number) : undefined)
  const results: ExtractedReceipt[] = []
  for (const [index, item] of found.entries()) {
    const several = found.length > 1
    if (several) progress(`Leyendo ${named.name}: albarán ${index + 1} de ${found.length}…`)
    const box = several
      ? { x0: item.box.x0 / shrink, y0: item.box.y0 / shrink, x1: item.box.x1 / shrink, y1: item.box.y1 / shrink }
      : whole
    results.push({
      name: named.name, hash: several ? `${named.hash}#${index + 1}` : named.hash,
      image: await canvasBytes(crop(photo, box, (width, height) => Math.min(1, 1600 / Math.max(width, height)))),
      method: 'ocr', rawText: plainText({ lines: item.lines }), reading: await reread(photo, item, twin(item), box, known), error: '',
    })
  }
  return results
}

const failed = (named: Named, image: ExtractedReceipt['image'], error: string): ExtractedReceipt => ({
  ...named, image, method: 'ocr', rawText: '', reading: null, error,
})

/** Lado mayor de lo que se envía: la foto entera para localizar y cada recorte para leer. */
const AI_PHOTO_SIDE = 1600
const AI_SLIP_SIDE = 1500
const jpegUrl = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.9)

/** Claude lee la foto de una vez. Cloudflare localiza los albaranes y después lee cada uno ampliado. */
async function readPhotoWithAi(photo: HTMLCanvasElement, named: Named, access: AiAccess, options: ReadOptions): Promise<ExtractedReceipt[]> {
  const whole: Box = { x0: 0, y0: 0, x1: photo.width, y1: photo.height }
  const { readWithWorker } = await import('./ai')
  let first: SlipPhoto
  if (access.url) {
    first = await readWithWorker(access, jpegUrl(crop(photo, whole, (w, h) => Math.min(1, AI_PHOTO_SIDE / Math.max(w, h)))), 'localizar')
  } else {
    const { readWithClaude, sizeForClaude } = await import('./claude')
    const sized = crop(photo, whole, (w, h) => sizeForClaude(w, h)[0] / w)
    first = await readWithClaude(access.key, jpegUrl(sized), sized.width, sized.height)
  }
  options.onCutOff(first.cutOff)
  if (!first.slips.length) throw new ExtractionError('No se ha encontrado ningún albarán entero en la foto.')
  const { length } = first.slips

  const areas = first.slips.map(({ box }): Box => {
    const at = (value: number, size: number) => (Math.min(1000, Math.max(0, value)) / 1000) * size
    const area = { x0: at(box.x0, photo.width), x1: at(box.x1, photo.width), y0: at(box.y0, photo.height), y1: at(box.y1, photo.height) }
    // Si la posición no tiene sentido, se usa la foto entera.
    return area.x1 - area.x0 > photo.width * 0.05 && area.y1 - area.y0 > photo.height * 0.05 ? area : whole
  })
  const closeUp = () => Promise.all(first.slips.map(async (slip, index) => {
    try {
      const { slips } = await readWithWorker(access, jpegUrl(crop(photo, areas[index]!, (w, h) => Math.min(3, AI_SLIP_SIDE / Math.max(w, h)))), 'leer')
      return { first: slip, close: pickSlip(slips, slip) }
    } catch (error) {
      // Si falla solo un recorte queda la primera lectura, toda marcada para revisar.
      if (error instanceof SlipError) return { first: slip, close: null }
      throw error
    }
  }))
  if (access.url) options.progress(`Leyendo ${named.name}: ${length === 1 ? '1 albarán' : `${length} albaranes`}…`)
  const slips = access.url ? combineReadings(await closeUp()) : first.slips
  return Promise.all(slips.map(async (slip, index): Promise<ExtractedReceipt> => {
    const { reading, notes } = interpretSlip(slip, options.known)
    return {
      name: named.name, hash: length > 1 ? `${named.hash}#${index + 1}` : named.hash,
      image: await canvasBytes(crop(photo, areas[index]!, (w, h) => Math.min(1, 1600 / Math.max(w, h)))),
      method: 'ai', reading, notes, error: '',
      rawText: slip.lines.map((line) => [line.quantity, line.concept, line.price, line.amount].join(' ')).join('\n'),
    }
  }))
}

/** Lee la foto; si no hay forma, la devuelve para rellenarla a mano. */
async function readPhotoOrFail(photo: HTMLCanvasElement, named: Named, options: ReadOptions): Promise<ExtractedReceipt[]> {
  try {
    return options.ai ? await readPhotoWithAi(photo, named, options.ai, options) : await readPhoto(photo, named, options)
  } catch (error) {
    if (!(error instanceof ExtractionError || error instanceof SlipError)) throw error
    return [failed(named, await canvasBytes(photo), error.message)]
  }
}

async function readImage(file: File, hash: string, options: ReadOptions): Promise<ExtractedReceipt[]> {
  const { progress } = options
  let source: Blob = file
  if (isHeic(file)) {
    progress(`Convirtiendo ${file.name} (HEIC)…`)
    const { default: heic2any } = await import('heic2any')
    const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
    source = Array.isArray(converted) ? converted[0]! : converted
  }
  const photo = await toCanvas(source)
  progress(`Leyendo ${file.name}…`)
  return readPhotoOrFail(photo, { name: file.name, hash }, options)
}

/**
 * Un PDF puede traer varios albaranes escaneados: cada página se trata
 * como una foto. Si la página tiene texto se usa tal cual; si es una imagen, OCR.
 */
async function readPdf(
  file: File, bytes: ArrayBuffer, hash: string, options: ReadOptions,
): Promise<ExtractedReceipt[]> {
  const { known, progress } = options
  const { openPdf } = await import('@/documents/viewer')
  const task = openPdf(new Uint8Array(bytes.slice(0)))
  try {
    const pdf = await task.promise
    const results: ExtractedReceipt[] = []
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const several = pdf.numPages > 1
      const name = several ? `${file.name} (pág. ${index})` : file.name
      const named = { name, hash: several ? `${hash}#p${index}` : hash }
      progress(`Leyendo ${name}…`)
      const page = await pdf.getPage(index)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      const content = await page.getTextContent()
      const items: PdfTextItem[] = content.items.flatMap((item) => ('str' in item ? [item] : []))
      const textual = items.map((item) => item.str).join('').replace(/\s/g, '').length > 30
      if (!textual) {
        results.push(...await readPhotoOrFail(canvas, named, options))
        continue
      }
      const image = await canvasBytes(canvas)
      const found = parseReceipts(fromPdfText(items), known)
      results.push(...found.map((item, position): ExtractedReceipt => ({
        name, hash: found.length > 1 ? `${named.hash}#${position + 1}` : named.hash, image,
        method: 'pdf-text', rawText: plainText({ lines: item.lines }), reading: item.reading, error: '',
      })))
    }
    return results
  } finally {
    void task.destroy()
  }
}

/** Lee un archivo subido. Un documento ilegible se devuelve con su error; solo lanza si falla la IA para todos. */
export async function extractFile(file: File, options: ReadOptions): Promise<ExtractedReceipt[]> {
  const bytes = await file.arrayBuffer()
  const hash = await sha256(bytes)
  try {
    return isPdf(file) ? await readPdf(file, bytes, hash, options) : await readImage(file, hash, options)
  } catch (error) {
    if (options.ai && error instanceof (await import('./ai')).AiError) throw error
    console.error(error)
    return [failed(
      { name: file.name, hash }, { type: file.type || 'application/octet-stream', bytes },
      error instanceof ExtractionError
        ? error.message
        : 'No se ha podido abrir el archivo. Comprueba que es una foto (JPG, PNG, HEIC) o un PDF y que no está dañado.',
    )]
  }
}
