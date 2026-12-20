import { zip } from 'fflate'
import type { Invoice } from '@/domain/types'

const safe = (text: string) =>
  text.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')

export const invoiceFileName = (invoice: Pick<Invoice, 'number' | 'status'>): string =>
  `${invoice.status === 'draft' ? 'Borrador' : 'Factura'}_${safe(invoice.number) || 'sin-numero'}.pdf`

/** Dos series pueden compartir número: se añade un sufijo para que ninguna pise a otra. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    let candidate = name
    for (let copy = 2; used.has(candidate.toLowerCase()); copy += 1) {
      candidate = name.replace(/(\.[^.]+)$/, `_${copy}$1`)
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

export function assertPdf(bytes: Uint8Array, name: string): void {
  if (bytes.length < 1000 || String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error(`El documento ${name} no se ha generado bien. Inténtalo de nuevo.`)
  }
}

export function createZip(files: { name: string; bytes: Uint8Array }[]): Promise<Uint8Array<ArrayBuffer>> {
  const names = uniqueNames(files.map((file) => file.name))
  const entries = Object.fromEntries(files.map((file, index) => [names[index]!, file.bytes]))
  return new Promise((resolve, reject) => {
    // Los PDF ya van comprimidos: se empaquetan sin volver a comprimir.
    zip(entries, { level: 0 }, (error, data) =>
      error ? reject(error) : resolve(data as Uint8Array<ArrayBuffer>))
  })
}

export function downloadFile(content: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
