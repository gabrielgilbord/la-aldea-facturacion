import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

/** Recorre todas las pantallas con datos de prueba: captura, desbordes y tamaño de los controles. */
const sizes = [
  { name: 'escritorio', width: 1440, height: 900 }, { name: 'tableta', width: 820, height: 1180 },
  { name: 'movil', width: 375, height: 812 },
]
for (const size of sizes) {
  test(`pantallas en ${size.name}`, async ({ browser }) => {
    const touch = size.name !== 'escritorio'
    const context = await browser.newContext({ viewport: size, locale: 'es-ES', hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const check = async (name: string) => {
      await page.waitForTimeout(700)
      await page.screenshot({ path: `e2e/salida/${size.name}-${name}.png`, fullPage: /^(0|1|13)-/.test(name) })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `desborde horizontal en ${name}`).toBeLessThanOrEqual(0)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      expect.soft(violations.map((item) => `${item.id}: ${item.nodes.slice(0, 3).map((node) => node.html.slice(0, 160)).join(' | ')}`), name).toEqual([])
    }
    await page.goto('/#/?ejemplo')
    await check('0-bienvenida')
    await page.getByRole('button', { name: 'Probar con datos ficticios' }).click()
    await expect(page.getByText('Datos de prueba cargados')).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar aviso' }).click()
    await check('1-inicio')
    await page.goto('/#/facturas')
    await check('2-facturas')
    await page.getByRole('checkbox').nth(touch && size.width < 700 ? 0 : 1).click()
    await page.getByRole('checkbox').nth(2).click()
    await check('3-seleccion')
    await page.getByRole('link', { name: '0117' }).click()
    await check('4-editor')
    await page.evaluate(() => window.scrollTo(0, 620))
    await check('5-editor-abajo')
    if (size.name !== 'escritorio') {
      await page.getByRole('button', { name: 'Vista previa' }).click()
      await expect(page.locator('dialog canvas')).toBeVisible()
      await check('6-vista-previa')
      await page.keyboard.press('Escape')
    }
    await page.getByRole('button', { name: 'Finalizar', exact: true }).click()
    await check('7-finalizar')
    await page.getByRole('button', { name: 'Finalizar factura' }).click()
    await expect(page.locator('.detail canvas')).toBeVisible()
    await check('8-detalle')
    await page.goto('/#/clientes')
    await check('9-clientes')
    await page.getByRole('link', { name: 'Distribuciones Prueba, S.L.', exact: true }).click()
    await check('10-cliente')
    await page.getByRole('button', { name: 'Editar' }).click()
    await check('11-cliente-editar')
    await page.keyboard.press('Escape')
    await page.goto('/#/ajustes')
    await check('12-ajustes')
    await page.goto('/#/ayuda')
    await check('13-ayuda')
    await context.close()
  })
}
