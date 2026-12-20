<script setup lang="ts">
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from '@lucide/vue'
import { nextTick } from 'vue'
import { cleanRef, LINE_PREFIX, newLine, newSection, parsePastedLines } from '@/domain/lines'
import { isEmptyLine } from '@/domain/totals'
import type { InvoiceSection } from '@/domain/types'
import { useUiStore } from '@/stores/ui'
import AmountInput from './AmountInput.vue'
import TextField from './TextField.vue'

const sections = defineModel<InvoiceSection[]>('sections', { required: true })
const concept = defineModel<string>('concept', { required: true })
const props = defineProps<{
  errors: Record<string, string>; warnings: Map<string, string>; conceptOptions: string[]; centerOptions: string[]
}>()
const ui = useUiStore()

const focus = async (id: string) => {
  await nextTick()
  const element = document.getElementById(id) as HTMLInputElement | null
  element?.focus()
  element?.select()
}
function insertAfter(section: InvoiceSection, index: number, line = newLine()) {
  section.lines.splice(index + 1, 0, line)
  void focus(`ref-${line.id}`)
}
/** Intro recorre la tabla: referencia → importe → siguiente albarán, creando uno si hace falta. */
function onAmountEnter(section: InvoiceSection, index: number) {
  const next = section.lines[index + 1]
  if (next) void focus(`ref-${next.id}`)
  else if (!isEmptyLine(section.lines[index]!)) insertAfter(section, index)
}
function remove(section: InvoiceSection, index: number) {
  const [line] = section.lines.splice(index, 1)
  if (!section.lines.length) section.lines.push(newLine())
  void focus(`ref-${section.lines[Math.min(index, section.lines.length - 1)]!.id}`)
  if (!line || isEmptyLine(line)) return
  ui.ok('Albarán eliminado', {
    label: 'Deshacer',
    run: () => {
      if (section.lines.length === 1 && isEmptyLine(section.lines[0]!)) section.lines.splice(0, 1, line)
      else section.lines.splice(index, 0, line)
    },
  })
}
function move(section: InvoiceSection, index: number, step: number) {
  const target = index + step
  if (target < 0 || target >= section.lines.length) return
  const [line] = section.lines.splice(index, 1)
  section.lines.splice(target, 0, line!)
}
function moveByKey(section: InvoiceSection, index: number, step: number, event: KeyboardEvent) {
  event.preventDefault()
  const { id } = event.target as HTMLElement
  move(section, index, step)
  void focus(id)
}
function onPaste(section: InvoiceSection, index: number, event: ClipboardEvent) {
  const lines = parsePastedLines(event.clipboardData?.getData('text') ?? '')
  if (!lines) return
  event.preventDefault()
  section.lines.splice(index, isEmptyLine(section.lines[index]!) ? 1 : 0, ...lines)
  const incomplete = lines.filter((line) => line.amount === null).length
  ui.ok(`${lines.length === 1 ? 'Pegado 1 albarán' : `Pegados ${lines.length} albaranes`}${incomplete ? `, ${incomplete} sin importe` : ''}`)
  void focus(`importe-${lines.at(-1)!.id}`)
}
function removeSection(index: number) {
  const [section] = sections.value.splice(index, 1)
  if (section?.lines.some((line) => !isEmptyLine(line))) {
    ui.ok('Centro eliminado con sus albaranes', { label: 'Deshacer', run: () => sections.value.splice(index, 0, section) })
  }
}
function addSection() {
  const section = newSection()
  sections.value.push(section)
  void focus(`centro-${section.id}`)
}
const message = (id: string) => props.errors[`ref-${id}`] ?? props.errors[`importe-${id}`]
</script>

<template>
  <section class="pad" aria-labelledby="lineas-titulo">
    <div class="pad__head">
      <h2 id="lineas-titulo">Albaranes</h2>
      <p class="small soft pad__tip"><kbd>Intro</kbd> pasa al siguiente. También puedes pegar filas de Excel.</p>
    </div>
    <div v-for="(section, position) in sections" :key="section.id" class="section">
      <div class="section__head">
        <TextField v-if="position === 0" v-model="concept" label="Concepto" name="invoice-concept" optional :suggestions="conceptOptions" />
        <TextField :id="`centro-${section.id}`" v-model="section.center" label="Centro de trabajo" name="invoice-center" optional :suggestions="centerOptions" />
        <button v-if="sections.length > 1" type="button" class="link-btn section__remove" @click="removeSection(position)">Quitar centro</button>
      </div>
      <table class="lines">
        <thead><tr>
          <th scope="col">Referencia</th><th scope="col" class="lines__amount">Importe</th>
          <th scope="col"><span class="visually-hidden">Acciones</span></th>
        </tr></thead>
        <tbody>
          <tr v-for="(line, index) in section.lines" :key="line.id">
            <td>
              <div class="ref">
                <span class="ref__prefix" aria-hidden="true">{{ LINE_PREFIX }}</span>
                <input
                  :id="`ref-${line.id}`" v-model="line.ref" class="input ref__input" name="line-ref" autocomplete="off" spellcheck="false"
                  :aria-label="`Referencia del albarán ${index + 1}`" :aria-invalid="Boolean(errors[`ref-${line.id}`])"
                  :aria-describedby="message(line.id) || warnings.get(line.id) ? `nota-${line.id}` : undefined"
                  @blur="line.ref = cleanRef(line.ref)" @paste="onPaste(section, index, $event)"
                  @keydown.enter.prevent="focus(`importe-${line.id}`)"
                  @keydown.alt.up="moveByKey(section, index, -1, $event)" @keydown.alt.down="moveByKey(section, index, 1, $event)"
                />
              </div>
              <p v-if="message(line.id)" :id="`nota-${line.id}`" class="field__error">{{ message(line.id) }}</p>
              <p v-else-if="warnings.get(line.id)" :id="`nota-${line.id}`" class="field__warning">{{ warnings.get(line.id) }}</p>
            </td>
            <td class="lines__amount">
              <AmountInput
                :id="`importe-${line.id}`" v-model="line.amount" name="line-amount" :aria-label="`Importe del albarán ${index + 1}`"
                :invalid="Boolean(errors[`importe-${line.id}`])" @keydown.enter.prevent="onAmountEnter(section, index)"
                @keydown.alt.up="moveByKey(section, index, -1, $event)" @keydown.alt.down="moveByKey(section, index, 1, $event)"
              />
            </td>
            <td class="lines__actions">
              <button type="button" class="icon-btn" :disabled="index === 0" :aria-label="`Subir albarán ${index + 1}`" title="Subir (Alt + ↑)" @click="move(section, index, -1)"><ArrowUp :size="16" aria-hidden="true" /></button>
              <button type="button" class="icon-btn" :disabled="index === section.lines.length - 1" :aria-label="`Bajar albarán ${index + 1}`" title="Bajar (Alt + ↓)" @click="move(section, index, 1)"><ArrowDown :size="16" aria-hidden="true" /></button>
              <button type="button" class="icon-btn" :aria-label="`Duplicar albarán ${index + 1}`" title="Duplicar" @click="insertAfter(section, index, newLine(line.ref, line.amount))"><Copy :size="16" aria-hidden="true" /></button>
              <button type="button" class="icon-btn" :aria-label="`Eliminar albarán ${index + 1}`" title="Eliminar" @click="remove(section, index)"><Trash2 :size="16" aria-hidden="true" /></button>
            </td>
          </tr>
        </tbody>
      </table>
      <button type="button" class="link-btn" @click="insertAfter(section, section.lines.length - 1)"><Plus :size="16" aria-hidden="true" /> Añadir albarán</button>
    </div>
    <button type="button" class="link-btn pad__section" @click="addSection"><Plus :size="16" aria-hidden="true" /> Añadir otro centro de trabajo</button>
  </section>
</template>

<style scoped>
.pad { padding: var(--s4) var(--s5) var(--s3); background: var(--pending-soft); border: 1px solid var(--pending-border); border-radius: var(--radius-lg); container-type: inline-size; }
.pad__head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 var(--s4); margin-bottom: var(--s3); }
kbd { font: inherit; font-weight: var(--weight-medium); color: var(--text); }
.section + .section { margin-top: var(--s4); padding-top: var(--s4); border-top: 1px solid var(--pending-border); }
.section__head { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s3); align-items: end; margin-bottom: var(--s3); }
.section__remove { justify-self: end; }
.lines th { padding: 0 0 var(--s1); text-align: left; font-size: var(--size-sm); font-weight: var(--weight-medium); }
.lines td { padding: 0 0 var(--s2); vertical-align: top; }
.lines .lines__amount { width: 148px; padding-left: var(--s2); }
.lines__actions { width: 136px; white-space: nowrap; text-align: right; padding-top: 4px !important; }
.ref { position: relative; }
.ref__prefix { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); font-size: var(--size-sm); color: var(--text-soft); pointer-events: none; }
.ref__input { padding-left: 82px; font-weight: var(--weight-medium); }
.pad__section { border-top: 1px solid var(--pending-border); width: 100%; margin-top: var(--s2); padding-top: var(--s3); }
@container (max-width: 400px) { .section__head { grid-template-columns: minmax(0, 1fr); } }
@container (max-width: 500px) {
  .lines thead { display: none; }
  .lines tr { display: grid; grid-template-columns: minmax(0, 1fr) 118px; padding-bottom: var(--s2); margin-bottom: var(--s2); border-bottom: 1px solid var(--pending-border); }
  .lines .lines__amount { width: auto; }
  .lines__actions { grid-column: 1 / -1; width: auto; padding: 0 !important; }
  .ref__prefix { display: none; }
  .ref__input { padding-left: 12px; }
}
@media (max-width: 760px) { .pad { padding: var(--s4); } .pad__tip { display: none; } }
</style>
