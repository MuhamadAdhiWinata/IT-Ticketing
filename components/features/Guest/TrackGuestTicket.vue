<template>
  <GuestShell>
    <h1>Status tiket</h1>
    <p v-if="loading" role="status">Memuat status tiket...</p>
    <div v-else-if="error" role="alert"><p>{{ error }}</p><button @click="load">Coba lagi</button></div>
    <template v-else-if="ticket">
      <TicketCard :ticket="{ ...ticket, track_url: trackUrl }" />
      <section class="guest-panel"><h2>Fase sekarang: {{ ticket.phase.name }}</h2><p>Hasil akhir: {{ ticket.outcome || 'Belum ada' }}</p></section>
      <section><h2>Riwayat fase</h2>
        <ol v-if="ticket.phase_log.length"><li v-for="(phase, i) in ticket.phase_log" :key="i" class="py-3 border-b border-slate-500"><strong>{{ phase.name }}</strong><p>Masuk: {{ fmtAnyUtc(phase.entered_at) }}</p><p v-if="phase.left_at">Keluar: {{ fmtAnyUtc(phase.left_at) }}</p></li></ol>
        <p v-else>Riwayat fase belum tersedia.</p>
      </section>
      <p class="mt-6">Diskusi tiket memerlukan login.</p>
    </template>
  </GuestShell>
</template>

<script setup lang="ts">
import GuestShell from './GuestShell.vue';
import TicketCard from './TicketCard.vue';
import { fmtAnyUtc } from '~/utils/utcTime';
import { guestTicketsApi } from '~/services/guestTickets';
import type { GuestTicketStatus } from '~/types';
const route = useRoute();
const ticket = ref<GuestTicketStatus>(); const loading = ref(true); const error = ref('');
const number = computed(() => typeof route.query.n === 'string' ? route.query.n : '');
const token = computed(() => typeof route.query.k === 'string' ? route.query.k : '');
const trackUrl = computed(() => `/lacak-tiket?n=${encodeURIComponent(number.value)}&k=${encodeURIComponent(token.value)}`);
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] });
async function load() {
  loading.value = true; error.value = ''; ticket.value = undefined;
  try { ticket.value = await guestTicketsApi.track(number.value, token.value); }
  catch (e: any) { error.value = e.statusCode === 429 ? 'Terlalu banyak permintaan. Coba lagi setelah 10 menit.' : 'Tiket tidak ditemukan. Buka tautan lengkap dari kartu tiket yang disimpan.'; }
  finally { loading.value = false; }
}
onMounted(load);
watch([number, token], load);
</script>
