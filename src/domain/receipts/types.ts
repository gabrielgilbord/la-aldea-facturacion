import type { Cents } from '../types'

/** Marcas con cliente propio en la configuración. La marca se deduce del nombre de la tienda. */
export type Brand = 'DISA' | 'SHELL'
export const BRANDS: readonly Brand[] = ['DISA', 'SHELL']
export const BRAND_NAMES: Record<Brand, string> = { DISA: 'DISA', SHELL: 'Shell' }

/** Confianza de 0 a 100. `MANUAL` = lo ha escrito o confirmado una persona. */
export type Confidence = number
export const MANUAL: Confidence = 100
/** Por debajo de este valor un campo se marca en rojo para revisarlo. */
export const DOUBTFUL_BELOW: Confidence = 85

/** Lo único que se lee de un albarán. */
export type ReceiptField = 'number' | 'station' | 'total'
export const RECEIPT_FIELDS: readonly ReceiptField[] = ['number', 'station', 'total']

export interface ReceiptReading {
  /** Número del albarán, tal como aparece. */
  number: string
  /** Nombre de la tienda; con «SHELL» delante si es de esa marca. */
  station: string
  total: Cents | null
  confidence: Record<ReceiptField, Confidence>
}

export interface ReceiptData extends ReceiptReading {
  /** AAAA-MM. No se lee de la foto: es el mes elegido para todo el lote. */
  month: string
}

export type ReceiptStatus = 'extracted' | 'failed' | 'invoiced' | 'discarded'

export interface Receipt {
  id: string
  /** Lote de subida: los que se suben a la vez se revisan juntos. */
  batchId: string
  fileName: string
  fileType: string
  /** SHA-256 del archivo original; con `#n` si en la foto hay varios albaranes. */
  fileHash: string
  status: ReceiptStatus
  /** Mensaje para el usuario si la extracción falló. */
  error: string
  /** Texto bruto leído, para poder comprobar a mano qué vio el OCR. */
  rawText: string
  /** Con qué se leyó: texto del PDF, OCR o a mano. */
  method: 'pdf-text' | 'ocr' | 'ai' | 'manual'
  data: ReceiptData
  /** Avisos que no impiden facturar, como cuentas que no cuadran en el papel. */
  notes?: string[]
  invoiceId: string | null
  createdAt: string
  updatedAt: string
}

/** Datos vacíos: se rellenan a mano. */
export const emptyReading = (): ReceiptReading => ({
  number: '', station: '', total: null, confidence: { number: 0, station: 0, total: 0 },
})

/** Lo que guardaban las versiones anteriores, con muchos más campos. */
interface OldReceiptData {
  number: string
  date: string
  brand: Brand | null
  station: string
  total: Cents | null
  confidence: Record<ReceiptField, Confidence>
}

/** Pasa un albarán guardado por una versión anterior al formato actual. */
export function upgradeReceipt(receipt: Receipt): Receipt {
  if ('month' in receipt.data) return receipt
  const { number, date, brand, station, total, confidence } = receipt.data as unknown as OldReceiptData
  const named = brand === 'SHELL' && station.trim() && !/shell/i.test(station) ? `SHELL ${station}` : station
  return {
    ...receipt,
    data: {
      number, station: named, total, month: date.slice(0, 7),
      confidence: { number: confidence.number, station: confidence.station, total: confidence.total },
    },
  }
}
