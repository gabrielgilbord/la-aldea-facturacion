<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { computed, reactive, watch } from 'vue'
import { useRoute } from 'vue-router'
import { groupByPeriod, monthName, today, yearOf } from '@/domain/periods'
import { useDataStore } from '@/stores/data'

const data = useDataStore()
const route = useRoute()
const years = computed(() => groupByPeriod(data.invoices.map((invoice) => invoice.date)))
const selected = computed(() => (route.name === 'invoices' ? { year: Number(route.params.year), month: Number(route.params.month) } : null))

const open = reactive(new Set<number>([yearOf(today())]))
watch(selected, (value) => { if (value?.year) open.add(value.year) }, { immediate: true })
const toggle = (year: number) => { if (!open.delete(year)) open.add(year) }
</script>

<template>
  <nav aria-label="Archivo por años y meses">
    <ul>
      <li v-for="group in years" :key="group.year">
        <div class="year">
          <button type="button" class="year__toggle" :aria-expanded="open.has(group.year)" :aria-label="`Meses de ${group.year}`" @click="toggle(group.year)">
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
          <RouterLink
            class="link link--year" :to="{ name: 'invoices', params: { year: group.year } }"
            :class="{ 'link--active': selected?.year === group.year && !selected.month }"
          ><span>{{ group.year }}</span><span class="num count">{{ group.count }}</span></RouterLink>
        </div>
        <ul v-show="open.has(group.year)">
          <li v-for="item in group.months" :key="item.month">
            <RouterLink
              class="link link--month" :to="{ name: 'invoices', params: { year: group.year, month: item.month } }"
              :class="{ 'link--active': selected?.year === group.year && selected.month === item.month }"
            ><span>{{ monthName(item.month) }}</span><span class="num count">{{ item.count }}</span></RouterLink>
          </li>
        </ul>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.year { display: flex; align-items: center; }
.year__toggle { display: grid; place-items: center; width: 28px; height: 32px; padding: 0; border: 0; background: none; border-radius: var(--radius); color: var(--text); }
.year__toggle svg { transition: transform var(--fast) var(--ease-out); }
.year__toggle[aria-expanded='true'] svg { transform: rotate(90deg); }
.link { flex: 1; display: flex; align-items: center; justify-content: space-between; min-height: 32px; padding: 0 var(--s3) 0 var(--s2); border-radius: var(--radius); color: var(--text); text-decoration: none; }
.link:hover { background: rgb(23 21 15 / 9%); }
.link--year { font-weight: var(--weight-bold); }
.link--month { margin-left: 28px; }
.link--active, .link--active:hover { background: var(--surface); font-weight: var(--weight-bold); }
.count { font-size: var(--size-sm); font-weight: 400; }
</style>
