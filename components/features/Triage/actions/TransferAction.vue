<template>
  <form class="p-4 border border-border rounded-lg space-y-3" @submit.prevent="submit">
    <AppSelect v-model="target" :options="TRANSFER_TARGETS" label="Tujuan Pengalihan" placeholder="Pilih tujuan" size="sm" />
    <label v-if="target === 'DUPLIKAT'" class="block text-xs font-semibold">Duplikat Dari (nomor tiket)
      <input v-model="duplicate" required class="block mt-1 w-full min-h-11 px-3 rounded-lg border border-border bg-surface" />
    </label>
    <p class="text-xs text-muted-foreground">Pengalihan menutup tiket ini (hasil Dialihkan).</p>
    <button :disabled="busy || !target || (target === 'DUPLIKAT' && !duplicate.trim())" class="min-h-11 px-4 rounded-lg border border-border text-xs font-bold disabled:opacity-50">Alihkan Tiket</button>
  </form>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import type { Ticket } from '~/types';
import { TRANSFER_TARGETS } from '~/utils/ticketSpec';
import AppSelect from '~/components/common/AppSelect.vue';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
const target = ref('');
const duplicate = ref('');
const submit = () => run('triage', { transfer_target: target.value, ...(target.value === 'DUPLIKAT' ? { duplicate_of: duplicate.value.trim() } : {}) }, 'Tiket dialihkan.');
</script>
