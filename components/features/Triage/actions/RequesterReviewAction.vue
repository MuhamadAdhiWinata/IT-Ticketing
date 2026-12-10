<template>
  <section class="space-y-3">
    <h4 class="text-sm font-bold">Pengecekan Hasil</h4>
    <ol class="space-y-1 text-xs text-muted-foreground">
      <li v-if="ticket.waiting_started_at">Dikirim: {{ fmtLocal(ticket.waiting_started_at) }} · {{ userName(ticket.submitted_by) }}</li>
      <li v-if="ticket.review_started_at">Mulai diperiksa: {{ fmtLocal(ticket.review_started_at) }} · {{ userName(ticket.review_started_by) }}</li>
      <li v-if="ticket.verified_at">{{ ticket.review_skipped ? 'Pengecekan dilewati' : 'Lolos pengecekan' }}: {{ fmtLocal(ticket.verified_at) }} · {{ userName(ticket.verified_by) }}</li>
    </ol>
    <div class="flex flex-wrap gap-2">
      <template v-if="requester && !ticket.verified_at">
        <button v-if="!ticket.review_started_at" :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs" @click="run('review', { action: 'start' })">Mulai Cek Hasil</button>
        <template v-else>
          <button :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs" @click="run('review', { action: 'pass' })">Lolos Pengecekan</button>
          <button :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="mode = 'reject'">Belum Sesuai</button>
        </template>
      </template>
      <template v-if="finish">
        <button v-if="!ticket.verified_at" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="mode = 'skip'">Lewati Pengecekan</button>
        <template v-else>
          <button :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs" @click="run('review', { action: 'finish', outcome: 'SELESAI' })">Selesaikan</button>
          <button :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="run('review', { action: 'finish', outcome: 'DITUTUP' })">Tutup</button>
        </template>
      </template>
    </div>
    <form v-if="mode" class="space-y-2" @submit.prevent="submit">
      <label class="block text-xs font-semibold">{{ mode === 'reject' ? 'Alasan hasil belum sesuai' : 'Alasan melewati pengecekan pemohon' }}
        <textarea v-model="reason" required rows="3" class="block mt-1 w-full p-3 rounded-lg border border-border bg-surface" />
      </label>
      <p class="text-xs text-muted-foreground">Alasan dicatat di histori dan diberitahukan kepada pihak tiket.</p>
      <button :disabled="busy || !reason.trim()" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs disabled:opacity-50">{{ mode === 'reject' ? 'Kembalikan ke fase sebelumnya' : 'Lewati Pengecekan' }}</button>
      <button type="button" class="min-h-11 px-4 text-xs" @click="mode = ''">Batal</button>
    </form>
  </section>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import type { Ticket } from '~/types';
import { useTicketAction } from './useTicketAction';
import { useAppStore } from '~/stores/app';
import { fmtLocal } from '~/utils/utcTime';
const store = useAppStore();
const userName = (id?: string | null) => store.allUsers.find(user => user.id === id)?.name || (store.currentUser?.id === id ? store.currentUser?.name : null) || 'Nama belum tersedia';
const props = defineProps<{ ticket: Ticket; requester: boolean; finish: boolean }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
const mode = ref('');
const reason = ref('');
async function submit() { if (await run('review', { action: mode.value, reason: reason.value.trim() })) { mode.value = ''; reason.value = ''; } }
</script>
