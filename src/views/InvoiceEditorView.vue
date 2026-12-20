<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import AppDialog from '@/components/AppDialog.vue'
import AppMenu from '@/components/AppMenu.vue'
import ClientForm from '@/components/ClientForm.vue'
import ClientPicker from '@/components/ClientPicker.vue'
import LinesEditor from '@/components/LinesEditor.vue'
import PdfPreview from '@/components/PdfPreview.vue'
import StatusTag from '@/components/StatusTag.vue'
import TextField from '@/components/TextField.vue'
import TotalsEditor from '@/components/TotalsEditor.vue'
import { useDocuments } from '@/composables/useDocuments'
import { useInvoiceEditor } from '@/composables/useInvoiceEditor'
import { describeStorageError } from '@/data/repository'
import { formatEuro } from '@/domain/money'
import { formatDate, isValidDate } from '@/domain/periods'
import type { Client } from '@/domain/types'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const data = useDataStore()
const ui = useUiStore()
const { downloadPdf, openPdf } = useDocuments()
const editor = useInvoiceEditor()
const { draft, client, totals, repeated, errors, errorList, attempted, dirty, persisted, saving, recovery } = editor

const clientForm = ref<{ client?: Client; name?: string } | null>(null)
const previewOpen = ref(false)
const textsOpen = ref(false)
const wide = window.matchMedia('(min-width: 1180px)')
const isWide = ref(wide.matches)
const onWide = () => { isWide.value = wide.matches }

const title = computed(() => {
  if (draft.value.rectifies) return `Rectificativa de la ${draft.value.rectifies.number}`
  return persisted.value ? `Factura ${draft.value.number || 'sin número'}` : 'Nueva factura'
})
const series = computed(() => data.seriesById(draft.value.seriesId))
const holder = computed(() => data.clientOf(draft.value))
const address = computed(() => holder.value && [
  holder.value.taxId, holder.value.address,
  [holder.value.postalCode, holder.value.city].filter(Boolean).join(' '), holder.value.province,
].filter(Boolean).join(', '))

/** Lo ya usado con este cliente se ofrece como sugerencia en lugar de volver a escribirlo. */
const history = computed(() => data.invoices.filter((item) => item.clientId && item.clientId === draft.value.clientId))
const distinct = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))]
const conceptOptions = computed(() => distinct([client.value?.usualConcept ?? '', ...history.value.map((item) => item.concept)]))
const centerOptions = computed(() => distinct([client.value?.usualCenter ?? '', ...history.value.flatMap((item) => item.sections.map((section) => section.center))]))
const referenceOptions = computed(() => distinct([client.value?.usualReference ?? '', ...history.value.map((item) => item.reference)]))

const focusFirstLine = async () => {
  await nextTick()
  const first = draft.value.sections[0]?.lines[0]
  // En táctil no se abre el teclado sin que lo pidan.
  if (first && window.matchMedia('(pointer: fine)').matches) document.getElementById(`ref-${first.id}`)?.focus()
}
function open() {
  const id = route.params.id as string | undefined
  if (id === draft.value.id) return
  if (id) {
    const invoice = data.invoiceById.get(id)
    if (!invoice) return void router.replace({ name: 'invoices' })
    if (invoice.status === 'issued') return void router.replace({ name: 'invoice', params: { id } })
    editor.edit(invoice)
    return
  }
  const asked = data.clientById.get(String(route.query.cliente ?? ''))
  const date = String(route.query.fecha ?? '')
  editor.start(asked ?? data.defaultClient, isValidDate(date) ? date : undefined)
  if (draft.value.clientId) void focusFirstLine()
}
open()
void editor.checkRecovery()
watch(() => route.fullPath, () => { if (route.name === 'invoice-new' || route.name === 'invoice-edit') open() })

function choose(selected: Client) {
  editor.selectClient(selected)
  void focusFirstLine()
}
function onClientSaved(saved: Client) {
  const creating = !clientForm.value?.client
  clientForm.value = null
  if (creating) choose(saved)
}

const saveDraft = async () => {
  const saved = await editor.save()
  if (!saved) return
  ui.ok(saved.number ? `Borrador ${saved.number} guardado` : 'Borrador guardado sin número')
  if (route.params.id !== saved.id) await router.replace({ name: 'invoice-edit', params: { id: saved.id } })
}
async function saveAndList() {
  const saved = await editor.save()
  if (!saved) return
  ui.ok(saved.number ? `Borrador ${saved.number} guardado` : 'Borrador guardado sin número')
  await router.push({ name: 'invoices', params: { year: saved.date.slice(0, 4), month: String(Number(saved.date.slice(5, 7))) } })
}
async function saveAndNew() {
  const saved = await editor.save()
  if (!saved) return
  const next = { name: 'invoice-new', query: { cliente: saved.clientId ?? undefined, fecha: saved.date } }
  ui.ok(saved.number ? `Borrador ${saved.number} guardado. Ya puedes escribir la siguiente` : 'Borrador guardado. Ya puedes escribir la siguiente')
  await router.push(next)
  // Con el mismo cliente y fecha la dirección no cambia, así que se reinicia a mano.
  if (draft.value.id === saved.id) editor.start(client.value, saved.date)
  window.scrollTo({ top: 0 })
  if (draft.value.clientId) await focusFirstLine()
}
async function finish() {
  if (!(await editor.validateForIssue())) return
  const warnings = editor.issueWarnings()
  const result = await ui.ask({
    title: `Finalizar la factura ${draft.value.number}`,
    message: [
      `${holder.value?.name}\n${formatDate(draft.value.date)}\nTotal a pagar: ${formatEuro(totals.value.total)}`,
      ...warnings, 'Al finalizarla queda bloqueada. Para corregirla después tendrás que emitir una rectificativa.',
    ].join('\n\n'),
    confirm: 'Finalizar factura', cancel: 'Seguir editando',
  })
  if (result !== 'confirm') return
  const saved = await editor.issue()
  if (!saved) return
  ui.ok(`Factura ${saved.number} finalizada`)
  await router.replace({ name: 'invoice', params: { id: saved.id } })
}
async function discard() {
  if (persisted.value) {
    const result = await ui.ask({
      title: `Eliminar el borrador ${draft.value.number}`.trim(), danger: true, confirm: 'Eliminar borrador', cancel: 'Conservar',
      message: 'Se borra para siempre y su número queda libre para otra factura.',
    })
    if (result !== 'confirm') return
    try {
      await data.deleteDraft(draft.value.id)
      ui.ok('Borrador eliminado')
    } catch (error) {
      return ui.error(describeStorageError(error))
    }
  } else if (dirty.value) {
    const result = await ui.ask({
      title: 'Descartar esta factura', message: 'Se perderá lo que has escrito.', danger: true,
      confirm: 'Descartar', cancel: 'Seguir editando',
    })
    if (result !== 'confirm') return
  }
  await editor.forget()
  leaving = true
  await router.push({ name: 'invoices' })
}

// Salir con cambios: siempre hay una opción que los guarda.
let leaving = false
async function guard(): Promise<boolean> {
  if (leaving || !dirty.value || saving.value) return true
  const result = await ui.ask({
    title: 'Hay cambios sin guardar', message: 'Puedes guardar esta factura como borrador y terminarla más tarde.',
    confirm: 'Guardar borrador', alternative: 'Descartar cambios', cancel: 'Seguir editando',
  })
  if (result === 'cancel') return false
  if (result === 'confirm') return Boolean(await editor.save())
  await editor.forget()
  return true
}
onBeforeRouteLeave(guard)
onBeforeRouteUpdate(guard)

const onUnload = (event: BeforeUnloadEvent) => { if (dirty.value) event.preventDefault() }
const onKeydown = (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
  event.preventDefault()
  if (!document.querySelector('dialog[open]')) void saveDraft()
}
onMounted(() => {
  wide.addEventListener('change', onWide)
  window.addEventListener('beforeunload', onUnload)
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  wide.removeEventListener('change', onWide)
  window.removeEventListener('beforeunload', onUnload)
  window.removeEventListener('keydown', onKeydown)
})

const menu = computed(() => [
  ...(isWide.value ? [] : [
    { label: 'Guardar borrador', run: saveDraft },
    { label: 'Guardar y crear otra', run: saveAndNew },
    { label: 'Guardar y volver al listado', run: saveAndList },
  ]),
  { label: 'Descargar PDF del borrador', run: () => void downloadPdf(draft.value) },
  { label: 'Abrir PDF para imprimir', run: () => void openPdf(draft.value) },
  { label: persisted.value ? 'Eliminar borrador' : 'Descartar factura', run: discard, danger: true },
])
const overrideText = (key: 'paymentText' | 'thanksText') => computed({
  get: () => draft.value[key] ?? data.issuer[key],
  set: (value: string) => { draft.value[key] = value === data.issuer[key] ? null : value },
})
const paymentText = overrideText('paymentText')
const thanksText = overrideText('thanksText')
</script>

<template>
  <div class="editor">
    <form class="editor__form" novalidate @submit.prevent>
      <header class="page__head">
        <h1>{{ title }}</h1>
        <div class="actions small">
          <span class="soft" role="status">{{ dirty ? 'Cambios sin guardar' : persisted ? 'Guardado' : '' }}</span>
          <StatusTag :invoice="draft" />
        </div>
      </header>

      <div v-if="recovery" class="notice" role="status">
        <span>Quedó una factura sin guardar{{ recovery.client?.name ? ` de ${recovery.client.name}` : '' }}.</span>
        <div class="actions">
          <button type="button" class="btn" @click="editor.recover">Recuperarla</button>
          <button type="button" class="btn btn--quiet" @click="editor.forget">Descartarla</button>
        </div>
      </div>
      <p v-if="!data.issuer.name || !data.issuer.taxId" class="notice">
        <span>Todavía no has rellenado tus datos de emisor. Se necesitan para finalizar.</span>
        <RouterLink id="emisor" class="btn" :to="{ name: 'settings' }">Completar datos</RouterLink>
      </p>
      <p v-if="draft.rectifies" class="notice">
        <span>La factura {{ draft.rectifies.number }} de {{ formatDate(draft.rectifies.date) }} no se modifica. Esta la corrige y la cita en el documento.</span>
      </p>

      <section class="panel panel--body block" aria-label="Datos de la factura">
        <div class="field">
          <label for="cliente">Cliente</label>
          <ClientPicker
            :selected="client" :fallback-name="holder?.name" :invalid="Boolean(errors.cliente)"
            @select="choose" @create="clientForm = { name: $event }"
          />
          <p v-if="errors.cliente" class="field__error">{{ errors.cliente }}</p>
          <p v-if="holder" class="holder small soft">
            <span>{{ address || 'Sin dirección ni identificador fiscal' }}</span>
            <button v-if="client" type="button" class="link-btn small" @click="clientForm = { client }">Editar cliente</button>
          </p>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="numero">Número de factura</label>
            <input
              id="numero" v-model="draft.number" class="input number" name="invoice-number" autocomplete="off" spellcheck="false" translate="no"
              :readonly="draft.numberMode === 'auto'" :aria-invalid="Boolean(errors.numero)" aria-describedby="numero-ayuda"
            />
            <button
              type="button" class="switch small" role="switch" :aria-checked="draft.numberMode === 'auto'"
              @click="editor.setNumberMode(draft.numberMode === 'auto' ? 'manual' : 'auto')"
            ><span class="switch__track" aria-hidden="true" /> Numeración automática</button>
            <p v-if="errors.numero" id="numero-ayuda" class="field__error">{{ errors.numero }}</p>
            <p v-else id="numero-ayuda" class="field__hint">
              {{ draft.numberMode === 'manual' ? 'Escribe el número que necesites.' : persisted ? 'Reservado para este borrador.' : 'Se reserva al guardar.' }}
              <template v-if="draft.rectifies">Serie {{ series.name }}.</template>
            </p>
          </div>
          <div class="field">
            <label for="fecha">Fecha</label>
            <input id="fecha" v-model="draft.date" class="input num" type="date" name="invoice-date" :aria-invalid="Boolean(errors.fecha)" />
            <p v-if="errors.fecha" class="field__error">{{ errors.fecha }}</p>
          </div>
          <TextField v-model="draft.reference" label="Referencia" name="invoice-reference" optional :suggestions="referenceOptions" />
          <TextField v-model="draft.paymentTerms" label="Condiciones de pago" name="invoice-terms" optional />
        </div>
      </section>

      <LinesEditor
        v-model:sections="draft.sections" v-model:concept="draft.concept" :errors="errors" :warnings="repeated"
        :concept-options="conceptOptions" :center-options="centerOptions"
      />
      <TotalsEditor v-model="draft" :totals="totals" :errors="errors" />

      <section class="panel panel--body block">
        <button type="button" class="link-btn" :aria-expanded="textsOpen" aria-controls="textos" @click="textsOpen = !textsOpen">
          {{ textsOpen ? 'Ocultar los textos del pie' : 'Cambiar los textos del pie en esta factura' }}
        </button>
        <div v-if="textsOpen" id="textos" class="block">
          <TextField v-model="paymentText" label="Instrucciones de pago" name="invoice-payment-text" multiline />
          <TextField v-model="thanksText" label="Mensaje de agradecimiento" name="invoice-thanks" />
          <TextField v-if="draft.rectifies" v-model="draft.rectifies.reason" label="Motivo de la rectificación" name="invoice-reason" />
        </div>
      </section>

      <div v-if="attempted && errorList.length" class="notice notice--error" role="alert">
        <span>{{ errorList.length === 1 ? errorList[0]!.message : `Faltan ${errorList.length} datos por corregir.` }}</span>
        <button type="button" class="btn" @click="editor.focusFirstError">Ir al campo</button>
      </div>
    </form>

    <aside v-if="isWide" class="editor__preview" aria-label="Vista previa"><PdfPreview :invoice="draft" /></aside>

    <div class="bar">
      <p class="bar__total"><span class="small">Total</span> <strong class="num">{{ formatEuro(totals.total) }}</strong></p>
      <div class="bar__actions">
        <AppMenu :items="menu" label="Más acciones" up>Más</AppMenu>
        <template v-if="isWide">
          <button type="button" class="btn" :disabled="saving" title="Ctrl + S guarda sin salir" @click="saveAndList">Guardar y volver</button>
          <button type="button" class="btn" :disabled="saving" @click="saveAndNew">Guardar y crear otra</button>
        </template>
        <button v-else type="button" class="btn" @click="previewOpen = true">Vista previa</button>
        <button type="button" class="btn btn--primary" :disabled="saving" @click="finish">Finalizar</button>
      </div>
    </div>

    <AppDialog v-if="previewOpen" title="Vista previa" wide @close="previewOpen = false">
      <PdfPreview :invoice="draft" />
      <div class="actions preview-actions">
        <button type="button" class="btn" @click="downloadPdf(draft)">Descargar PDF</button>
        <button type="button" class="btn" @click="openPdf(draft)">Abrir para imprimir</button>
      </div>
    </AppDialog>
    <ClientForm v-if="clientForm" :client="clientForm.client" :initial-name="clientForm.name" @close="clientForm = null" @saved="onClientSaved" />
  </div>
</template>

<style scoped>
.editor { display: grid; grid-template-columns: minmax(0, 1fr); max-width: 1560px; }
.editor__form { padding: var(--s5) var(--s5) 104px; display: grid; gap: var(--s4); align-content: start; grid-template-columns: minmax(0, 760px); justify-content: center; min-width: 0; }
.block { display: grid; gap: var(--s4); }
.holder { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s3); overflow-wrap: anywhere; }
.number { font-size: var(--size-lg); font-weight: var(--weight-bold); font-stretch: 112%; font-variant-numeric: tabular-nums; padding-block: 0; }
.number[readonly] { background: var(--surface-soft); border-color: var(--border); }
.bar {
  position: fixed; z-index: var(--z-bar); left: var(--sidebar); right: 0; bottom: 0; display: flex; align-items: center; justify-content: space-between;
  gap: var(--s4); padding: var(--s3) var(--s5); background: var(--surface); border-top: 1px solid var(--border);
}
.bar__total strong { font-size: var(--size-xl); font-stretch: 112%; line-height: 1.2; }
.bar__actions { display: flex; gap: var(--s2); }
.preview-actions { margin-top: var(--s4); }
@media (min-width: 1180px) {
  .editor { grid-template-columns: minmax(520px, 1.12fr) minmax(0, 1fr); }
  .editor__preview { position: sticky; top: 0; height: calc(100dvh - 65px); overflow-y: auto; padding: var(--s5) var(--s5) var(--s5) var(--s2); }
}
@media (max-width: 760px) {
  .editor__form { padding: var(--s4) var(--s3) 150px; }
  .bar { left: 0; bottom: calc(60px + env(safe-area-inset-bottom)); padding: var(--s2) var(--s3); gap: var(--s2); }
  .bar__total { line-height: 1.15; }
  .bar__total .small { display: block; }
  .bar__total strong { font-size: var(--size-md); }
  .bar .btn { padding: 0 var(--s3); }
}
</style>
