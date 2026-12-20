<script setup lang="ts">
defineProps<{ items: { label: string; value: string; note?: string }[] }>()
</script>

<template>
  <dl class="strip">
    <div v-for="item in items" :key="item.label">
      <dt>{{ item.label }}</dt>
      <dd class="value">{{ item.value }}</dd>
      <dd v-if="item.note" class="small soft">{{ item.note }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.strip {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--s4) var(--s5);
  padding: var(--s4) 0; border-block: 1.5px solid var(--negro);
}
dt { font-size: var(--size-sm); color: var(--text-soft); }
.value { font-size: var(--size-lg); font-weight: var(--weight-bold); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; line-height: 1.35; }
@media (max-width: 760px) { .strip { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
