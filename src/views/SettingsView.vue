<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { onBeforeRouteLeave, useRoute } from 'vue-router'
import PdfPreview from '@/components/PdfPreview.vue'
import TaxFields from '@/components/TaxFields.vue'
import TextField from '@/components/TextField.vue'
import { BackupError, parseBackup } from '@/data/backup'
import { describeStorageError, saveRecovery } from '@/data/repository'
import { downloadFile } from '@/documents/files'
import { readLogo } from '@/documents/logo'
import { brandLogo } from '@/documents/brand'
import { newInvoice } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import { newLine } from '@/domain/lines'
import { formatNumber } from '@/domain/numbering'
import { today } from '@/domain/periods'
import { MAIN_SERIES, type Invoice, type Issuer, type Logo, type TaxConfig } from '@/domain/types'
import { validateEmail } from '@/domain/validation'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const data = useDataStore()
const ui = useUiStore()
const route = useRoute()

// Emisor
const issuer = reactive<Issuer>({ ...data.issuer })
const newLogo = ref<Logo | null>(null)
const emailError = ref<string | null>(null)
const issuerDirty = computed(() => Boolean(newLogo.value) || JSON.stringify(issuer) !== JSON.stringify(data.issuer))
const shownLogo = computed(() => newLogo.value ?? (issuer.logoId ? data.logos.get(issuer.logoId) : null) ?? null)

async function pickLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    newLogo.value = await readLogo(file)
    issuer.logoId = newLogo.value.id
  } catch (error) {
    ui.error((error as Error).message)
  }
}
const removeLogo = () => {
  newLogo.value = null
  issuer.logoId = null
}
const useBrandLogo = () => {
  newLogo.value = null
  issuer.logoId = brandLogo.id
}
async function saveIssuer(): Promise<boolean> {
  emailError.value = validateEmail(issuer.email)
  if (emailError.value) {
    document.getElementById('emisor-correo')?.focus()
    return false
  }
  try {
    await data.saveIssuer({ ...issuer }, newLogo.value)
    newLogo.value = null
    ui.ok('Datos guardados. Se usarán en los borradores y en las facturas nuevas')
    return true
  } catch (error) {
    ui.error(describeStorageError(error))
    return false
  }
}

// Numeración e impuesto
const series = reactive(data.settings.series.map((item) => ({ ...item, startText: String(item.start) })))
const tax = ref<TaxConfig>({ ...data.settings.defaultTax })
const startValid = (text: string) => /^\d{1,9}$/.test(text.trim()) && Number(text) > 0
const cleanSeries = () => series.map(({ startText, ...item }) => ({
  ...item, prefix: item.prefix.trim(), padding: Number(item.padding), start: startValid(startText) ? Number(startText) : item.start,
}))
const numberingDirty = computed(() => JSON.stringify(cleanSeries()) !== JSON.stringify(data.settings.series))
const taxDirty = computed(() => JSON.stringify(tax.value) !== JSON.stringify(data.settings.defaultTax))
const samePrefix = computed(() => new Set(series.map((item) => item.prefix.trim())).size < series.length)

async function saveNumbering(): Promise<boolean> {
  const wrong = series.find((item) => !startValid(item.startText))
  if (wrong) {
    document.getElementById(`inicio-${wrong.id}`)?.focus()
    return false
  }
  try {
    await data.saveSettings({ series: cleanSeries() })
    ui.ok(`Numeración guardada. La próxima factura será la ${data.proposeNumber(MAIN_SERIES)}`)
    return true
  } catch (error) {
    ui.error(describeStorageError(error))
    return false
  }
}
const taxErrors = computed((): Record<string, string> =>
  Number.isNaN(tax.value.rate) || Number.isNaN(tax.value.amount) ? { 'impuesto-valor': 'Valor no válido. Escríbelo así: 3,5' } : ({} as Record<string, string>))
async function saveTax(): Promise<boolean> {
  if (Object.keys(taxErrors.value).length) {
    document.getElementById('impuesto-valor')?.focus()
    return false
  }
  try {
    await data.saveSettings({ defaultTax: { ...tax.value } })
    ui.ok('Impuesto habitual guardado')
    return true
  } catch (error) {
    ui.error(describeStorageError(error))
    return false
  }
}

/** Documento de muestra para ver el logotipo y los textos antes de guardar. */
const sample = computed<Invoice>(() => {
  const invoice = newInvoice({ ...data.settings, defaultTax: { ...tax.value } }, null)
  invoice.number = 'MUESTRA'
  invoice.client = { name: 'Nombre del cliente', taxId: 'NIF del cliente', address: 'Dirección', postalCode: '', city: 'Municipio', province: '', country: '' }
  invoice.paymentTerms = 'Condiciones de pago'
  invoice.concept = 'CONCEPTO'
  invoice.sections[0]!.center = 'CENTRO'
  invoice.sections[0]!.lines = [newLine('0001', 10000), newLine('0002/0003', 2550)]
  return invoice
})

// Copia de seguridad
const lastBackup = computed(() => data.settings.lastBackupAt
  ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(data.settings.lastBackupAt)) : null)
async function exportBackup() {
  try {
    await data.saveSettings({ lastBackupAt: nowIso() })
    downloadFile(data.exportBackup(), `Copia_facturacion_${today()}.json`, 'application/json')
    ui.ok('Copia descargada. Guárdala fuera de este ordenador')
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
async function restore(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const backup = parseBackup(await file.text())
    const { clients, invoices } = backup.snapshot
    const date = backup.exportedAt && !Number.isNaN(Date.parse(backup.exportedAt))
      ? ` del ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(new Date(backup.exportedAt))}` : ''
    const existing = data.invoices.length || data.clients.length
    const result = await ui.ask({
      title: 'Restaurar esta copia', danger: Boolean(existing), confirm: 'Sustituir y restaurar',
      message: `La copia${date} contiene ${count(invoices.length, 'factura', 'facturas')} y ${count(clients.length, 'cliente', 'clientes')}.`
        + (existing ? `\n\nSe borrará lo que hay ahora: ${count(data.invoices.length, 'factura', 'facturas')} y ${count(data.clients.length, 'cliente', 'clientes')}. Si lo necesitas, cancela y haz antes una copia.` : ''),
    })
    if (result !== 'confirm') return
    await data.replaceData(backup)
    resetForms()
    ui.ok(`Copia restaurada: ${count(invoices.length, 'factura', 'facturas')} y ${count(clients.length, 'cliente', 'clientes')}`)
  } catch (error) {
    ui.error(error instanceof BackupError ? error.message : describeStorageError(error))
  }
}
async function eraseAll() {
  const result = await ui.ask({
    title: data.settings.demo ? 'Borrar los datos de prueba' : 'Borrar todos los datos', danger: true, confirm: 'Borrar todo', cancel: 'Conservar',
    message: `Se eliminan ${count(data.invoices.length, 'factura', 'facturas')}, ${count(data.clients.length, 'cliente', 'clientes')} y tus ajustes de este navegador. No se puede deshacer.`,
  })
  if (result !== 'confirm') return
  try {
    await data.replaceData(null)
    await saveRecovery(null)
    resetForms()
    ui.ok('Datos borrados')
  } catch (error) {
    ui.error(describeStorageError(error))
  }
}
function resetForms() {
  Object.assign(issuer, data.issuer)
  newLogo.value = null
  series.splice(0, series.length, ...data.settings.series.map((item) => ({ ...item, startText: String(item.start) })))
  tax.value = { ...data.settings.defaultTax }
}

onMounted(async () => {
  await nextTick()
  const target = String(route.query.ir ?? '')
  if (['copia', 'datos', 'numeracion', 'impuesto'].includes(target)) document.getElementById(target)?.scrollIntoView()
})
onBeforeRouteLeave(async () => {
  if (!issuerDirty.value && !numberingDirty.value && !taxDirty.value) return true
  const result = await ui.ask({
    title: 'Hay ajustes sin guardar', message: 'Si sales ahora se pierden los cambios.', confirm: 'Guardar y salir', alternative: 'Salir sin guardar', cancel: 'Seguir aquí',
  })
  if (result === 'cancel') return false
  if (result === 'alternative') return true
  return (!issuerDirty.value || await saveIssuer()) && (!numberingDirty.value || await saveNumbering()) && (!taxDirty.value || await saveTax())
})
</script>

<template>
  <div class="page settings">
    <header><h1>Ajustes</h1><p class="soft">Se rellenan una vez y se aplican a las facturas nuevas.</p></header>
    <div class="columns">
      <div class="forms">
        <form class="panel panel--body form" novalidate aria-labelledby="t-emisor" @submit.prevent="saveIssuer">
          <div><h2 id="t-emisor">Tus datos</h2><p class="soft small">Aparecen en todas las facturas. Cambiarlos no altera las que ya están finalizadas.</p></div>
          <div class="logo">
            <img v-if="shownLogo" :src="shownLogo.dataUrl" :width="shownLogo.width" :height="shownLogo.height" alt="Logotipo actual" />
            <div class="actions">
              <label class="btn file">{{ shownLogo ? 'Cambiar logotipo' : 'Añadir logotipo' }}<input type="file" name="logo" accept="image/*" @change="pickLogo" /></label>
              <button v-if="shownLogo" type="button" class="btn btn--quiet" @click="removeLogo">Quitar</button>
              <button v-if="issuer.logoId !== brandLogo.id" type="button" class="btn btn--quiet" @click="useBrandLogo">Usar el de M La Aldea</button>
            </div>
          </div>
          <div class="grid-2">
            <TextField v-model="issuer.name" class="span-2" label="Nombre o razón social" name="issuer-name" autocomplete="organization" />
            <TextField v-model="issuer.taxId" label="NIF/CIF" name="issuer-tax-id" spellcheck="false" />
            <TextField v-model="issuer.phone" label="Teléfono" name="issuer-phone" type="tel" autocomplete="tel" />
            <TextField id="emisor-correo" v-model="issuer.email" class="span-2" label="Correo electrónico" name="issuer-email" type="email" autocomplete="email" spellcheck="false" :error="emailError" @input="emailError = null" />
            <TextField v-model="issuer.address" class="span-2" label="Dirección" name="issuer-address" autocomplete="street-address" />
            <TextField v-model="issuer.postalCode" label="Código postal" name="issuer-postal-code" inputmode="numeric" autocomplete="postal-code" />
            <TextField v-model="issuer.city" label="Municipio" name="issuer-city" autocomplete="address-level2" />
            <TextField v-model="issuer.province" label="Provincia" name="issuer-province" autocomplete="address-level1" />
          </div>
          <TextField v-model="issuer.paymentText" label="Instrucciones de pago" name="issuer-payment" multiline hint="Debajo de los totales. Por ejemplo, cómo y a nombre de quién se paga." />
          <TextField v-model="issuer.extraInfo" label="Información adicional" name="issuer-extra" multiline optional />
          <TextField v-model="issuer.thanksText" label="Mensaje de agradecimiento" name="issuer-thanks" />
          <button type="submit" class="btn btn--primary save" :disabled="!issuerDirty">Guardar tus datos</button>
        </form>

        <form id="numeracion" class="panel panel--body form" novalidate aria-labelledby="t-numeracion" @submit.prevent="saveNumbering">
          <div><h2 id="t-numeracion">Numeración</h2><p class="soft small">Se propone el primer número libre a partir del inicial. La numeración automática se activa o desactiva en la propia factura.</p></div>
          <fieldset v-for="item in series" :key="item.id" class="series">
            <legend class="label">{{ item.id === MAIN_SERIES ? 'Facturas' : item.name }}</legend>
            <TextField v-model="item.prefix" label="Prefijo" :name="`prefix-${item.id}`" optional spellcheck="false" />
            <TextField :id="`inicio-${item.id}`" v-model="item.startText" label="Número inicial" :name="`start-${item.id}`" inputmode="numeric" :error="startValid(item.startText) ? null : 'Escribe un número mayor que 0.'" />
            <div class="field">
              <label :for="`cifras-${item.id}`">Cifras</label>
              <select :id="`cifras-${item.id}`" v-model.number="item.padding" class="input" :name="`padding-${item.id}`"><option v-for="digits in 8" :key="digits" :value="digits">{{ digits }}</option></select>
            </div>
            <p class="small series__sample">Empieza en <strong class="num">{{ startValid(item.startText) ? formatNumber({ ...item, prefix: item.prefix.trim() }, Number(item.startText)) : '—' }}</strong>. Siguiente libre con lo guardado: <strong class="num">{{ data.proposeNumber(item.id) }}</strong></p>
          </fieldset>
          <p v-if="samePrefix" class="field__warning">Hay series con el mismo prefijo y podrían confundirse en los documentos.</p>
          <button type="submit" class="btn btn--primary save" :disabled="!numberingDirty">Guardar numeración</button>
        </form>

        <form id="impuesto" class="panel panel--body form" novalidate aria-labelledby="t-impuesto" @submit.prevent="saveTax">
          <div><h2 id="t-impuesto">Impuesto habitual</h2><p class="soft small">Punto de partida de las facturas nuevas. Se puede cambiar en cada una. Confirma el tratamiento con tu asesoría: la aplicación no comprueba la normativa.</p></div>
          <TaxFields v-model="tax" :errors="taxErrors" />
          <button type="submit" class="btn btn--primary save" :disabled="!taxDirty">Guardar impuesto</button>
        </form>

        <section id="copia" class="panel panel--body form" aria-labelledby="t-copia">
          <div><h2 id="t-copia">Copia de seguridad</h2><p class="soft small">Tus facturas están solo en este navegador de este dispositivo. Si borras sus datos de navegación o cambias de ordenador, necesitarás una copia.</p></div>
          <p>{{ lastBackup ? `Última copia: ${lastBackup}.` : 'Todavía no has hecho ninguna copia.' }}</p>
          <div class="actions">
            <button type="button" class="btn btn--primary" @click="exportBackup">Descargar copia</button>
            <label class="btn file">Restaurar una copia<input type="file" name="backup" accept=".json,application/json" @change="restore" /></label>
          </div>
          <p class="small soft">El archivo contiene datos fiscales sin cifrar. Guárdalo en un lugar privado.</p>
        </section>

        <section id="datos" class="panel panel--body form" aria-labelledby="t-datos">
          <div><h2 id="t-datos">{{ data.settings.demo ? 'Datos de prueba' : 'Borrar datos' }}</h2><p class="soft small">{{ data.settings.demo ? 'Todo lo que ves es ficticio. Bórralo para empezar con tu información.' : 'Elimina facturas, clientes y ajustes de este navegador.' }}</p></div>
          <button type="button" class="btn btn--danger save" @click="eraseAll">{{ data.settings.demo ? 'Borrar los datos de prueba' : 'Borrar todos los datos' }}</button>
        </section>
      </div>
      <aside class="sample" aria-label="Muestra de factura">
        <p class="small soft">Muestra con lo que estás escribiendo</p>
        <PdfPreview :invoice="sample" :issuer="issuer" :extra-logo="newLogo" />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.settings { max-width: 1360px; }
.columns { display: grid; gap: var(--s5); grid-template-columns: minmax(0, 720px); }
.forms, .form { display: grid; gap: var(--s4); min-width: 0; align-content: start; }
.forms > * { scroll-margin-top: var(--s4); }
.logo { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s4); }
.logo img { width: auto; height: auto; max-width: 180px; max-height: 88px; border: 1px solid var(--border); }
.file { position: relative; cursor: pointer; }
.file input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; font-size: 0; }
.file:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.series { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 90px; gap: var(--s2) var(--s3); }
.series legend { margin-bottom: var(--s1); font-weight: var(--weight-bold); }
.series__sample { grid-column: 1 / -1; }
.save { justify-self: start; }
.sample { display: none; }
@media (min-width: 1180px) { .columns { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); } .sample { display: grid; gap: var(--s2); position: sticky; top: var(--s4); align-self: start; } }
</style>
