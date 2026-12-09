<template>
  <div class="space-y-1">
    <button type="button" :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50" @click="run('stages/complete', { action: 'NEXT_PHASE' })">Lanjut ke {{ nextName || 'fase berikutnya' }}</button>
  </div>
</template>
<script setup lang="ts">
import type { Ticket } from '~/types';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket; nextName?: string }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
</script>
