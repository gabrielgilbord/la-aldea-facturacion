// Genera las fotos de prueba de albaranes. Todos los datos son ficticios.
// Uso: node tests/fixtures/generar-albaranes.mjs
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'albaranes')

const ticket = (lines) => `<!doctype html><html><body style="margin:0;background:#fff">
<pre style="font:22px/1.35 'DejaVu Sans Mono',monospace;padding:28px 36px;margin:0;color:#111">${lines}</pre></body></html>`

const docs = {
  'disa-la-aldea.png': ticket(`        DISA
 ESTACION DE SERVICIO LA ALDEA
 Ctra. Ficticia GC-200, km 1
 DOCUMENTO DE PRUEBA

ALBARAN N.: 104233
FECHA: 03/11/2026  08:41
MATRICULA: 1234-ABC

PRODUCTO     LITROS  PRECIO  IMPORTE
GASOLEO A     45,20   1,329    60,07

BASE IMPONIBLE              60,07
IGIC 0,00%                   0,00
TOTAL                    60,07 EUR`),
  'shell-la-aldea.png': ticket(`        Shell
 E.S. SHELL LA ALDEA
 Avda. Inventada, 5
 DOCUMENTO DE PRUEBA

Albaran: S-55817
Fecha: 12/11/2026
Matricula: 5678-XYZ

PRODUCTO     LITROS  PRECIO  IMPORTE
SIN PLOMO 95  30,00   1,459    43,77

BASE IMPONIBLE              43,77
IGIC 0,00%                   0,00
TOTAL                    43,77 EUR`),
  'disa-mal-fotografiado.png': ticket(`        DISA
 ESTACION DE SERVICIO LA ALDEA
 DOCUMENTO DE PRUEBA

ALBARAN N.: 104251
FECHA: 18/11/2026

PRODUCTO     LITROS  PRECIO  IMPORTE
GASOLEO A     52,10   1,329    69,24

TOTAL                    69,24 EUR`),
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await browser.newPage({ viewport: { width: 620, height: 700 }, deviceScaleFactor: 1 })
for (const [name, html] of Object.entries(docs)) {
  await page.setContent(html)
  if (name.includes('mal')) {
    // Foto torcida, desenfocada, con poco contraste y una sombra encima.
    await page.addStyleTag({ content: `pre{transform:rotate(-4deg);filter:blur(1.6px) contrast(.45) brightness(1.1)}
      body::after{content:'';position:fixed;inset:0 0 0 55%;background:linear-gradient(90deg,transparent,rgba(0,0,0,.55))}` })
  }
  await page.screenshot({ path: join(out, name), fullPage: true })
}
await browser.close()
console.log('Albaranes de prueba generados en', out)
