import { computed, nextTick, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { describeStorageError, loadRecovery, saveRecovery } from '@/data/repository'
import { applyClient, newInvoice, snapshotClient } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import { findRepeatedRefs } from '@/domain/lines'
import { isValidDate } from '@/domain/periods'
import { allLines, computeTotals, isEmptyLine } from '@/domain/totals'
import type { Client, Invoice, NumberMode } from '@/domain/types'
import { validateDraft, validateIssue, type FieldError } from '@/domain/validation'
import { useDataStore } from '@/stores/data'
import { useUiStore } from '@/stores/ui'

const copy = (invoice: Invoice): Invoice => structuredClone(toRaw(invoice))
/** `NaN` (importe mal escrito) se convertiría en `null` y el cambio pasaría inadvertido. */
const fingerprint = (invoice: Invoice) =>
  JSON.stringify(invoice, (_key, value) => (Number.isNaN(value) ? 'NaN' : value))

/** Estado y reglas de la factura que se está editando; la vista solo la dibuja. */
export function useInvoiceEditor() {
  const data = useDataStore()
  const ui = useUiStore()

  const draft = ref<Invoice>(newInvoice(data.settings, null))
  const baseline = ref('')
  const attempted = ref<'draft' | 'issue' | null>(null)
  const saving = ref(false)
  const recovery = ref<Invoice | null>(null)

  const persisted = computed(() => data.invoiceById.has(draft.value.id))
  /** Una factura nueva sin albaranes no tiene nada que perder: no se pregunta al salir. */
  const dirty = computed(() =>
    (persisted.value || !allLines(draft.value).every(isEmptyLine)) && fingerprint(draft.value) !== baseline.value)
  const totals = computed(() => computeTotals(draft.value))
  const client = computed(() => (draft.value.clientId && data.clientById.get(draft.value.clientId)) || null)
  const repeated = computed(() => findRepeatedRefs(draft.value, data.invoices))
  const owner = computed(() => data.numberOwner(draft.value.seriesId, draft.value.number, draft.value.id))

  const errorList = computed<FieldError[]>(() => {
    const list = attempted.value === 'issue'
      ? validateIssue({ ...draft.value, client: data.clientOf(draft.value) }, data.issuer)
      : attempted.value === 'draft' ? validateDraft(draft.value) : []
    // El duplicado se avisa siempre, sin esperar a guardar.
    return owner.value && draft.value.numberMode === 'manual'
      ? [{ field: 'numero', message: `Ya existe la factura ${owner.value.number} en esta serie. Escribe otro número.` }, ...list]
      : list
  })
  const errors = computed(() => Object.fromEntries([...errorList.value].reverse().map((error) => [error.field, error.message])))

  const settle = () => {
    baseline.value = fingerprint(draft.value)
    attempted.value = null
  }
  function edit(invoice: Invoice) {
    draft.value = copy(invoice)
    settle()
  }
  function start(selected: Client | null, date?: string) {
    const invoice = newInvoice(data.settings, selected, date)
    if (invoice.numberMode === 'auto') invoice.number = data.proposeNumber(invoice.seriesId)
    draft.value = invoice
    settle()
  }

  // Mientras no se guarda, el número automático es solo una propuesta y sigue a los datos.
  watch(() => [data.invoices, data.settings], () => {
    if (persisted.value || draft.value.numberMode !== 'auto') return
    const clean = !dirty.value
    draft.value.number = data.proposeNumber(draft.value.seriesId, draft.value.id)
    if (clean) settle()
  })

  function selectClient(selected: Client) {
    applyClient(draft.value, selected)
  }
  async function setNumberMode(mode: NumberMode) {
    draft.value.numberMode = mode
    if (mode === 'auto') draft.value.number = data.proposeNumber(draft.value.seriesId, draft.value.id)
    try {
      await data.saveSettings({ numberMode: mode })
    } catch (error) {
      ui.error(describeStorageError(error))
    }
  }

  async function focusFirstError() {
    await nextTick()
    for (const { field } of errorList.value) {
      const element = document.getElementById(field)
      if (element) {
        element.focus()
        element.scrollIntoView({ block: 'center' })
        return
      }
    }
  }

  async function store(changes: Partial<Invoice>): Promise<Invoice | null> {
    if (saving.value) return null
    saving.value = true
    try {
      const expected = draft.value.number
      const holder = data.clientOf(draft.value)
      const saved = await data.saveInvoice({
        ...copy(draft.value), client: holder && snapshotClient(holder), ...changes,
      })
      if (saved.numberMode === 'auto' && expected && saved.number !== expected) {
        ui.ok(`La ${expected} ya estaba ocupada: se ha asignado la ${saved.number}`)
      }
      draft.value = copy(saved)
      settle()
      clearTimeout(recoveryTimer)
      await saveRecovery(null)
      return saved
    } catch (error) {
      ui.error(describeStorageError(error))
      return null
    } finally {
      saving.value = false
    }
  }

  async function save(): Promise<Invoice | null> {
    attempted.value = 'draft'
    if (errorList.value.length) {
      await focusFirstError()
      return null
    }
    return store({})
  }

  /** Avisos que no impiden finalizar, pero conviene ver antes de que sea definitivo. */
  function issueWarnings(): string[] {
    const list: string[] = []
    if (repeated.value.size) list.push(repeated.value.size === 1 ? 'Hay un albarán que parece repetido.' : `Hay ${repeated.value.size} albaranes que parecen repetidos.`)
    const later = data.issued.find((item) => item.seriesId === draft.value.seriesId && item.date > draft.value.date)
    if (later) list.push('Ya hay facturas finalizadas con fecha posterior en esta serie.')
    return list
  }

  async function validateForIssue(): Promise<boolean> {
    attempted.value = 'issue'
    if (!errorList.value.length) return true
    await focusFirstError()
    return false
  }
  const issue = () => store({ status: 'issued', issuer: { ...data.issuer }, issuedAt: nowIso() })

  // Red de seguridad: si la ventana se cierra sin guardar, se podrá recuperar.
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined
  watch(draft, () => {
    clearTimeout(recoveryTimer)
    recoveryTimer = setTimeout(() => {
      if (dirty.value) saveRecovery(copy(draft.value)).catch(() => undefined)
    }, 500)
  }, { deep: true })
  onBeforeUnmount(() => clearTimeout(recoveryTimer))

  async function checkRecovery() {
    const found = await loadRecovery().catch(() => null)
    if (!found || data.invoiceById.get(found.id)?.status === 'issued' || !isValidDate(found.date)) return
    if (allLines(found).every(isEmptyLine)) return
    recovery.value = found
  }
  function recover() {
    if (!recovery.value) return
    const found = copy(recovery.value)
    if (!data.invoiceById.has(found.id) && found.numberMode === 'auto') found.number = data.proposeNumber(found.seriesId, found.id)
    draft.value = found
    baseline.value = ''
    attempted.value = null
    recovery.value = null
  }
  async function forget() {
    recovery.value = null
    clearTimeout(recoveryTimer)
    await saveRecovery(null).catch(() => undefined)
  }

  return {
    draft, client, totals, repeated, errors, errorList, attempted, dirty, persisted, saving, recovery,
    edit, start, selectClient, setNumberMode, save, validateForIssue, issue, issueWarnings, focusFirstError,
    checkRecovery, recover, forget,
  }
}
