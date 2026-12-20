<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId } from 'vue'

export interface MenuItem { label: string; run: () => void; danger?: boolean }

defineProps<{ items: MenuItem[]; label: string; icon?: boolean; up?: boolean }>()
const open = ref(false)
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const menuId = useId()

const buttons = () => [...(root.value?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
const outside = (event: Event) => {
  if (!root.value?.contains(event.target as Node)) close(false)
}
function close(refocus = true) {
  open.value = false
  document.removeEventListener('pointerdown', outside)
  if (refocus) trigger.value?.focus()
}
async function toggle() {
  if (open.value) return close()
  open.value = true
  document.addEventListener('pointerdown', outside)
  await nextTick()
  buttons()[0]?.focus()
}
function onKeydown(event: KeyboardEvent) {
  if (!open.value) return
  const items = buttons()
  const index = items.indexOf(document.activeElement as HTMLElement)
  const target = {
    ArrowDown: items[(index + 1) % items.length],
    ArrowUp: items[(index - 1 + items.length) % items.length],
    Home: items[0], End: items.at(-1),
  }[event.key]
  if (target) {
    event.preventDefault()
    target.focus()
  } else if (event.key === 'Escape') {
    event.stopPropagation()
    close()
  } else if (event.key === 'Tab') close(false)
}
const choose = (item: MenuItem) => {
  close()
  item.run()
}
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
</script>

<template>
  <div ref="root" class="menu" @keydown="onKeydown">
    <button
      ref="trigger" type="button" :class="icon ? 'icon-btn' : 'btn'" aria-haspopup="menu" :aria-expanded="open"
      :aria-controls="open ? menuId : undefined" :aria-label="icon ? label : undefined" @click="toggle"
    ><slot>{{ label }}</slot></button>
    <div v-if="open" :id="menuId" class="menu__list" :class="{ 'menu__list--up': up }" role="menu" :aria-label="label">
      <button
        v-for="item in items" :key="item.label" type="button" role="menuitem" tabindex="-1"
        class="menu__item" :class="{ 'menu__item--danger': item.danger }" @click="choose(item)"
      >{{ item.label }}</button>
    </div>
  </div>
</template>

<style scoped>
.menu { position: relative; display: inline-block; }
.menu__list {
  position: absolute; z-index: var(--z-menu); top: calc(100% + 4px); right: 0; min-width: 210px; padding: var(--s1);
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-float);
  transform-origin: top right; transition: opacity var(--fast) var(--ease-out), transform var(--fast) var(--ease-out);
}
.menu__list--up { top: auto; bottom: calc(100% + 4px); transform-origin: bottom right; }
@starting-style { .menu__list { opacity: 0; transform: scale(0.96); } }
.menu__item {
  display: block; width: 100%; min-height: 36px; padding: var(--s2) var(--s3); border: 0; border-radius: 4px;
  background: none; text-align: left; white-space: nowrap;
}
.menu__item:hover, .menu__item:focus-visible { background: var(--accent-soft); outline: none; }
.menu__item--danger { color: var(--danger); }
@media (pointer: coarse) { .menu__item { min-height: 44px; } }
</style>
