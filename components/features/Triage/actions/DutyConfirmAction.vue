<template>
  <button type="button" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs font-bold disabled:opacity-50" @click="run('duty-confirm')">{{ ticket.duty_confirmed_at ? 'Konfirmasi Ulang Duty Engineer' : 'Konfirmasi Duty Engineer' }}</button>
</template>
<script setup lang="ts">
import type { Ticket } from '~/types';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
</script>
