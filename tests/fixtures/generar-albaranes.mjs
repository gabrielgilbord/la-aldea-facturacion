// Genera las fotos de prueba de albaranes. Todos los datos son ficticios.
// Uso: node tests/fixtures/generar-albaranes.mjs [nombre…]  (sin nombres, todas)
// En Windows, con Edge: CHROMIUM_CHANNEL=msedge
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

/** Albarán suelto, con su papel, colocado sobre la mesa. */
const paper = ({ store, number, lines, total, x, y, angle, width = 760, header = 'M LA ALDEA REPOSTERÍA' }) => `
<div style="position:absolute;left:${x}px;top:${y}px;width:${width}px;transform:rotate(${angle}deg);background:#fdfcf7;color:#1a1a1a;
 padding:36px 40px;box-sizing:border-box;font:28px/1.45 Arial,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.45)">
 <div style="font-weight:700">${header}</div><div style="font-size:22px">DOCUMENTO DE PRUEBA</div>
 <div style="display:flex;justify-content:space-between;margin:18px 0 6px"><b>ALBARÁN Nº ${number}</b><span>Fecha: 03/11/2026</span></div>
 <div>Tienda: ${store}</div>
 <table style="width:100%;margin-top:16px;border-collapse:collapse;font-size:25px">${lines.map(([units, name, amount]) =>
    `<tr><td style="width:60px">${units}</td><td>${name}</td><td style="text-align:right">${amount}</td></tr>`).join('')}</table>
 <div style="display:flex;justify-content:space-between;border-top:2px solid #333;margin-top:14px;padding-top:8px;font-weight:700"><span>TOTAL</span><span>${total} €</span></div>
</div>`
const table = (width, height, papers) => `<!doctype html><html><body style="margin:0"><div style="position:relative;width:${width}px;height:${height}px;overflow:hidden;
 background:repeating-linear-gradient(92deg,#8a6a4a 0 38px,#7d5f42 38px 80px)">${papers.map(paper).join('')}</div></body></html>`

Object.assign(docs, {
  'cuatro-en-la-mesa.png': table(1800, 1500, [
    { x: 70, y: 60, angle: -1.5, store: 'Shell Gáldar', number: '4101', lines: [['6', 'Queque de limón', '9,60'], ['4', 'Truchas de batata', '7,20']], total: '16,80' },
    { x: 960, y: 90, angle: 1.8, store: 'Tamaraceite', number: '4102/4103', lines: [['12', 'Polvitos', '30,00'], ['2', 'Tarta de almendra', '28,50'], ['3', 'Bizcochón', '10,35']], total: '68,85' },
    { x: 90, y: 780, angle: 1.2, store: 'Arucas', number: '4107', lines: [['10', 'Mimos', '12,00']], total: '12,00' },
    { x: 940, y: 800, angle: -2, store: 'Shell Agüimes', number: '4110', lines: [['5', 'Queque marmolado', '8,75'], ['1', 'Tarta de queso', '1.022,40']], total: '1.031,15' },
  ]),
  'tres-apilados.png': table(860, 1500, [
    { x: 40, y: 20, angle: 0, store: 'Tamaraceite', number: '4120', lines: [['8', 'Truchas de cabello', '14,40']], total: '14,40' },
    { x: 60, y: 505, angle: 0.6, store: 'Shell Gáldar', number: '4121', lines: [['3', 'Bizcochón', '10,35'], ['2', 'Polvitos', '5,00']], total: '15,35' },
    { x: 40, y: 1025, angle: -0.5, store: 'Arucas', number: '4122', lines: [['1', 'Tarta de almendra', '14,25']], total: '14,25' },
  ]),
})

const wanted = process.argv.slice(2)
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  ...(process.env.CHROMIUM_CHANNEL ? { channel: process.env.CHROMIUM_CHANNEL } : {}),
})
const page = await browser.newPage({ viewport: { width: 620, height: 700 }, deviceScaleFactor: 1 })
for (const [name, html] of Object.entries(docs)) {
  if (wanted.length && !wanted.includes(name)) continue
  await page.setContent(html)
  const table = !/^(disa|shell)/.test(name)
  await page.setViewportSize(table ? { width: 100, height: 100 } : { width: 620, height: 700 })
  if (table) {
    // Un poco desenfocada y con sombra, como una foto de móvil.
    await page.addStyleTag({ content: `body{filter:blur(.7px) contrast(.85)}body>div::after{content:'';position:absolute;inset:0;background:linear-gradient(120deg,transparent 40%,rgba(0,0,0,.28))}` })
    await page.locator('body > div').screenshot({ path: join(out, name.replace('.png', '.jpg')), type: 'jpeg', quality: 80 })
    continue
  }
  if (name.includes('mal')) {
    // Foto torcida, desenfocada, con poco contraste y una sombra encima.
    await page.addStyleTag({ content: `pre{transform:rotate(-4deg);filter:blur(1.6px) contrast(.45) brightness(1.1)}
      body::after{content:'';position:fixed;inset:0 0 0 55%;background:linear-gradient(90deg,transparent,rgba(0,0,0,.55))}` })
  }
  await page.screenshot({ path: join(out, name), fullPage: true })
}
await browser.close()
console.log('Albaranes de prueba generados en', out)
