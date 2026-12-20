<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { formatEuro } from '@/domain/money'
import { monthName, today } from '@/domain/periods'
import type { MonthSummary } from '@/domain/stats'

const props = defineProps<{ months: MonthSummary[]; year: number }>()
const max = computed(() => Math.max(0, ...props.months.map((item) => item.total)))
const current = today().slice(0, 7)
const isCurrent = (month: number) => `${props.year}-${String(month).padStart(2, '0')}` === current
const height = (total: number) => (max.value && total > 0 ? `${Math.max(1.5, total / max.value * 100)}%` : '0')
const detail = (item: MonthSummary) => [
  item.count ? `${item.count} ${item.count === 1 ? 'finalizada' : 'finalizadas'}` : '',
  item.drafts ? `${item.drafts} ${item.drafts === 1 ? 'borrador' : 'borradores'}` : '',
].filter(Boolean).join(', ') || 'Sin facturas'
</script>

<template>
  <ul class="chart">
    <li v-for="item in months" :key="item.month" :class="{ now: isCurrent(item.month) }">
      <component
        :is="item.count || item.drafts ? RouterLink : 'span'" class="col"
        v-bind="item.count || item.drafts ? { to: { name: 'invoices', params: { year, month: item.month } } } : {}"
      >
        <span class="visually-hidden">{{ monthName(item.month) }}: {{ formatEuro(item.total) }}. {{ detail(item) }}</span>
        <span class="plot" aria-hidden="true">
          <span class="bar" :style="{ height: height(item.total) }">
            <span v-if="max > 0 && item.total === max" class="peak num">{{ formatEuro(item.total) }}</span>
          </span>
        </span>
        <span class="month" aria-hidden="true">{{ monthName(item.month).slice(0, 3) }}</span>
        <span class="tip small" aria-hidden="true">
          <strong>{{ monthName(item.month) }}</strong><span class="num">{{ formatEuro(item.total) }}</span><span>{{ detail(item) }}</span>
        </span>
      </component>
    </li>
  </ul>
</template>

<style scoped>
.chart { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); padding-top: var(--s5); }
.col { position: relative; display: block; color: var(--text); text-decoration: none; border-radius: 4px; }
.plot { display: flex; align-items: flex-end; justify-content: center; height: 170px; border-bottom: 1.5px solid var(--negro); }
.bar { position: relative; width: min(60%, 36px); background: var(--amarillo); border-radius: 4px 4px 0 0; box-shadow: inset 0 0 0 1px var(--negro); }
.peak { position: absolute; bottom: calc(100% + 4px); left: 50%; transform: translateX(-50%); font-size: var(--size-sm); font-weight: var(--weight-bold); }
li:first-child .peak { left: 0; transform: none; }
li:last-child .peak { left: auto; right: 0; transform: none; }
.month { display: block; padding: var(--s1) 0; text-align: center; font-size: var(--size-sm); color: var(--text-soft); }
.now .month { color: var(--text); font-weight: var(--weight-bold); text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; }
.tip {
  position: absolute; z-index: 2; left: 50%; top: -28px; transform: translateX(-50%); display: none; width: max-content;
  padding: var(--s2) var(--s3); border-radius: var(--radius); background: var(--negro); color: #fff; pointer-events: none;
}
li:nth-child(-n + 2) .tip { left: 0; transform: none; }
li:nth-child(n + 11) .tip { left: auto; right: 0; transform: none; }
.col:hover .tip, .col:focus-visible .tip { display: grid; }
a.col:hover .plot { background: var(--pending-soft); }
@media (max-width: 760px) { .plot { height: 130px; } .month { font-size: var(--size-xs); } .bar { width: 68%; } }
</style>
