<template>
  <div class="flex flex-wrap gap-2">
    <button v-if="finish" type="button" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs font-bold disabled:opacity-50" @click="run('stages/complete', { action: 'FINISH' })">Tutup Tiket</button>
    <button v-if="reopen" type="button" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs font-bold disabled:opacity-50" @click="confirmReopen">Buka Ulang</button>
  </div>
</template>
<script setup lang="ts">
import type { Ticket } from '~/types';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket; finish: boolean; reopen: boolean }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
function confirmReopen() {
  if (window.confirm('Buka ulang tiket ini? Jumlah pembukaan ulang bertambah satu.')) run('stages/complete', { action: 'REOPEN' });
}
</script>
