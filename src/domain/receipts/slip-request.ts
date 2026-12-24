import { RECEIPT_FIELDS } from './types'

/** Lo que se le pide a la IA para leer un albarán. Lo usa el servicio de `cloudflare/worker.ts`. */
export const SLIP_PROMPT = `La foto muestra uno o varios albaranes de un talonario de una repostería de Gran Canaria. Están impresos y rellenados a mano; cada uno lleva su propio «ALBARÁN Nº». Transcribe cada albarán.

- number: el número impreso bajo «ALBARÁN Nº», completo, con su letra y sus ceros (por ejemplo «M 000123»).
- store: la tienda a la que se entrega. Está a mano en «CLIENTE D.» y suele repetirse en el sello de la estación, que puede estar girado: usa los dos para leerla bien. Escribe solo el nombre, sin «E.S.» ni razón social. Si es una estación Shell, empieza por «Shell» aunque también ponga DISA; si es solo DISA, omite «DISA». No es la tienda ni el emisor impreso arriba con su dirección, ni la empresa PRODALCA, ni el código que a veces hay en «POBLACIÓN».
- lines: las líneas escritas, sin las tachadas del todo. quantity es la cantidad, price la columna «Precio» y amount la columna «EUROS».
- total: el importe escrito en la última casilla de la columna «EUROS». Si no hay total escrito, déjalo vacío.
- Importes: el apóstrofo es la coma decimal; escribe 13'30 como «13,30».
- Transcribe lo que está escrito aunque las cuentas no salgan: no corrijas ni calcules importes. Una firma o un sello encima no anulan un importe.
- unsure: los datos (number, station, total) que no se lean con seguridad. Lo que no se lea, vacío; no lo inventes.
- box: el rectángulo del papel de ese albarán, con coordenadas de 0 a 1000: x de izquierda a derecha, y de arriba abajo.
- cutOff: cuántos albaranes salen cortados por el borde de la foto sin que se vean enteros el número, la tienda y el total. No los incluyas en slips.`

/** Primera pasada, con la foto entera: dónde está cada albarán y sus tres datos, sin las líneas. */
export const LOCATE_PROMPT = SLIP_PROMPT.replace(/^- lines: .*\n/m, '')

const schema = (withLines: boolean) => {
  const text = { type: 'string' }
  const integer = { type: 'integer' }
  const object = (properties: Record<string, unknown>) =>
    ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
  return object({
    slips: {
      type: 'array',
      items: object({
        number: text, store: text,
        ...(withLines && { lines: { type: 'array', items: object({ quantity: text, concept: text, price: text, amount: text }) } }),
        total: text,
        unsure: { type: 'array', items: { type: 'string', enum: [...RECEIPT_FIELDS] } },
        box: object({ x0: integer, y0: integer, x1: integer, y1: integer }),
      }),
    },
    cutOff: integer,
  })
}

/** Forma exacta de cada respuesta. */
export const SLIP_SCHEMA = schema(true)
export const LOCATE_SCHEMA = schema(false)
