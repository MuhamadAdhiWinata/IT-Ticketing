<template>
  <section class="guest-panel" aria-label="Kartu tiket digital">
    <h2>Kartu tiket digital</h2>
    <p class="text-xl font-bold break-words">{{ ticket.number }}</p>
    <p class="mt-2 break-words">{{ ticket.title }}</p>
    <p class="mt-2">Tanggal: {{ fmtAnyUtc(ticket.created_at) }}</p>
    <img v-if="qrUrl" :src="qrUrl" width="224" height="224" class="my-4 max-w-full" alt="QR tautan pelacakan tiket" />
    <p><strong>Simpan tautan ini.</strong> Tanpa tautan, status tiket tidak bisa dibuka. Orang yang memiliki tautan dapat melihat status tiket.</p>
    <a :href="ticket.track_url" class="mt-2">Buka status tiket</a>
    <div class="guest-actions">
      <button type="button" @click="download">Unduh PNG</button>
      <button type="button" @click="copy">Salin tautan</button>
    </div>
    <p v-if="message" role="status" class="mt-3">{{ message }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import { renderSVG } from 'uqr';
import { downloadGuestTicketCard } from '~/utils/guestTicketCard';
import { fmtAnyUtc } from '~/utils/utcTime';
import type { GuestTicketCard } from '~/types';
const props = defineProps<{ ticket: GuestTicketCard }>();
const origin = ref('');
const message = ref('');
const error = ref('');
onMounted(() => { origin.value = window.location.origin; });
const url = computed(() => origin.value ? new URL(props.ticket.track_url, origin.value).href : '');
const qrUrl = computed(() => url.value ? `data:image/svg+xml,${encodeURIComponent(renderSVG(url.value, { border: 4 }))}` : '');
async function copy() {
  error.value = ''; message.value = '';
  try { await navigator.clipboard.writeText(url.value); message.value = 'Tautan disalin.'; }
  catch { error.value = 'Tautan belum tersalin. Buka status tiket lalu salin alamat dari browser.'; }
}
function download() {
  error.value = ''; message.value = '';
  try {
    downloadGuestTicketCard(props.ticket, url.value);
    message.value = 'Kartu PNG siap diunduh.';
  } catch { error.value = 'Kartu belum dapat diunduh. Salin tautan untuk menyimpan akses tiket.'; }
}
</script>
