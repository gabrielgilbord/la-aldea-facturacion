<script setup lang="ts">
import { computed } from 'vue'
import { formatEuro } from '@/domain/money'
import type { RankedItem } from '@/domain/stats'

const props = withDefaults(defineProps<{ items: RankedItem[]; one?: string; many?: string }>(), { one: 'factura', many: 'facturas' })
const max = computed(() => Math.max(1, ...props.items.map((item) => item.total)))
</script>

<template>
  <ul class="rank">
    <li v-for="item in items" :key="item.key">
      <RouterLink v-if="item.clientId" class="name" :to="{ name: 'client', params: { id: item.clientId } }">{{ item.name }}</RouterLink>
      <span v-else class="name">{{ item.name }}</span>
      <strong class="num">{{ formatEuro(item.total) }}</strong>
      <span class="track" aria-hidden="true"><span :style="{ width: `${Math.max(0, item.total / max * 100)}%` }" /></span>
      <span class="small soft num count">{{ item.count }} {{ item.count === 1 ? one : many }}</span>
    </li>
  </ul>
</template>

<style scoped>
.rank { display: grid; gap: var(--s4); }
li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--s3); align-items: center; }
.name { color: var(--text); overflow-wrap: anywhere; }
.track { height: 10px; }
.track span { display: block; height: 100%; min-width: 3px; background: var(--amarillo); border: 1px solid var(--negro); border-radius: 0 4px 4px 0; }
li > strong { text-align: right; }
.count { text-align: right; min-width: 72px; }
</style>
