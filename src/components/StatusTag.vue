<script setup lang="ts">
import { computed } from 'vue'
import type { Invoice } from '@/domain/types'
import { useDataStore } from '@/stores/data'

const props = defineProps<{ invoice: Invoice }>()
const data = useDataStore()
const status = computed(() => {
  if (props.invoice.status === 'draft') return { kind: 'draft', label: 'Borrador' }
  if (data.rectifiedBy.has(props.invoice.id)) return { kind: 'rectified', label: 'Rectificada' }
  return { kind: 'issued', label: 'Finalizada' }
})
</script>

<template><span class="tag" :class="`tag--${status.kind}`">{{ status.label }}</span></template>
