import { useAppStore } from '~/stores/app';

// Navigasi app lewat store (bukan router), jadi reload bawaan Nuxt saat build baru tidak pernah jalan.
// Begitu build baru terdeteksi: muat ulang setelah pindah tampilan berikutnya, saat form lama memang sudah ditinggalkan.
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:manifest:update', () => {
    useAppStore().$onAction(({ name, after }) => { if (name === 'pushHistoryState') after(() => window.location.reload()); });
  });
});
