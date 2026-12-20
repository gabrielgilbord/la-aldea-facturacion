<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import AppDialog from './AppDialog.vue'

const ui = useUiStore()
</script>

<template>
  <AppDialog v-if="ui.confirmation" :title="ui.confirmation.title" @close="ui.answer('cancel')">
    <p class="message">{{ ui.confirmation.message }}</p>
    <div class="buttons">
      <button type="button" class="btn btn--quiet" @click="ui.answer('cancel')">{{ ui.confirmation.cancel ?? 'Cancelar' }}</button>
      <button v-if="ui.confirmation.alternative" type="button" class="btn" @click="ui.answer('alternative')">
        {{ ui.confirmation.alternative }}
      </button>
      <button type="button" class="btn" :class="ui.confirmation.danger ? 'btn--danger-solid' : 'btn--primary'" @click="ui.answer('confirm')">
        {{ ui.confirmation.confirm }}
      </button>
    </div>
  </AppDialog>
</template>

<style scoped>
.message { white-space: pre-line; overflow-wrap: anywhere; }
.buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--s2); margin-top: var(--s5); }
</style>
