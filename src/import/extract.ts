import type { Worker } from 'tesseract.js'
import { ExtractionError, parseReceiptText, type ReadText } from '@/domain/receipts/parse'
import type { ReceiptData } from '@/domain/receipts/types'
import { fromOcr, fromPdfText, plainText, type OcrPage, type PdfTextItem } from './read'

/**
 * Lectura de albaranes en el propio navegador. Las fotos pasan por OCR local
 * (tesseract.js, con el motor y el idioma servidos desde la propia aplicación)
 * y los PDF con texto se leen directamente. Nada se envía a ningún servicio.
 */

export interface ExtractedPage {
  /** Nombre que se muestra: el del archivo y, si es un PDF de varias páginas, la página. */
  name: string
  /** Huella para detectar duplicados: la del archivo, más la página si hay varias. */
  hash: string
  /** Imagen (JPEG o PNG) que se guarda para revisarla. */
  image: { type: string; bytes: ArrayBuffer }
  method: 'pdf-text' | 'ocr'
  rawText: string
  data: ReceiptData | null
  error: string
}

export type Progress = (message: string) => void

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

/** Las fotos del móvil son enormes: por encima de esto no se lee mejor y se tarda mucho más. */
const MAX_SIDE = 2400

async function toCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

const canvasBytes = (canvas: HTMLCanvasElement): Promise<{ type: string; bytes: ArrayBuffer }> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) reject(new ExtractionError('No se ha podido preparar la imagen.'))
    else void blob.arrayBuffer().then((bytes) => resolve({ type: 'image/jpeg', bytes }))
  }, 'image/jpeg', 0.85))

async function recognize(canvas: HTMLCanvasElement): Promise<ReadText> {
  const worker = await ocrWorker()
  const { data } = await worker.recognize(canvas, {}, { blocks: true })
  return fromOcr(data as unknown as OcrPage)
}

function interpret(read: ReadText): { data: ReceiptData | null; error: string } {
  try {
    return { data: parseReceiptText(read), error: '' }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : 'No se ha podido leer el documento.' }
  }
}

async function readImage(file: File, hash: string, progress: Progress): Promise<ExtractedPage[]> {
  let source: Blob = file
  if (isHeic(file)) {
    progress(`Convirtiendo ${file.name} (HEIC)…`)
    const { default: heic2any } = await import('heic2any')
    const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
    source = Array.isArray(converted) ? converted[0]! : converted
  }
  const canvas = await toCanvas(source)
  progress(`Leyendo ${file.name}…`)
  const read = await recognize(canvas)
  return [{
    name: file.name, hash, image: await canvasBytes(canvas), method: 'ocr', rawText: plainText(read), ...interpret(read),
  }]
}

/**
 * Un PDF puede traer varios albaranes escaneados: cada página se trata como un
 * documento. Si la página tiene texto se usa tal cual; si es una imagen, OCR.
 */
async function readPdf(file: File, bytes: ArrayBuffer, hash: string, progress: Progress): Promise<ExtractedPage[]> {
  const { openPdf } = await import('@/documents/viewer')
  const task = openPdf(new Uint8Array(bytes.slice(0)))
  try {
    const pdf = await task.promise
    const pages: ExtractedPage[] = []
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const name = pdf.numPages > 1 ? `${file.name} (pág. ${index})` : file.name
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
      const read = textual ? fromPdfText(items) : await recognize(canvas)
      pages.push({
        name, hash: pdf.numPages > 1 ? `${hash}#${index}` : hash, image: await canvasBytes(canvas),
        method: textual ? 'pdf-text' : 'ocr', rawText: plainText(read), ...interpret(read),
      })
    }
    return pages
  } finally {
    void task.destroy()
  }
}

/** Lee un archivo subido. Nunca lanza por un documento ilegible: lo devuelve con su error. */
export async function extractFile(file: File, progress: Progress): Promise<ExtractedPage[]> {
  const bytes = await file.arrayBuffer()
  const hash = await sha256(bytes)
  try {
    return isPdf(file) ? await readPdf(file, bytes, hash, progress) : await readImage(file, hash, progress)
  } catch (error) {
    console.error(error)
    return [{
      name: file.name, hash, image: { type: file.type || 'application/octet-stream', bytes }, method: 'ocr',
      rawText: '', data: null,
      error: error instanceof ExtractionError
        ? error.message
        : 'No se ha podido abrir el archivo. Comprueba que es una foto (JPG, PNG, HEIC) o un PDF y que no está dañado.',
    }]
  }
}
