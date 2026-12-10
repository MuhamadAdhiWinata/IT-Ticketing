import { useAppStore } from '~/stores/app';

// Navigasi app lewat store (bukan router), jadi reload bawaan Nuxt saat build baru tidak pernah jalan.
// Begitu build baru terdeteksi: muat ulang setelah URL tampilan berikutnya tercatat, atau saat tab dibuka lagi; tidak saat mengetik.
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:manifest:update', () => {
    const reload = () => window.location.reload();
    useAppStore().$onAction(({ name, after }) => { if (name === 'pushHistoryState') after(reload); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reload(); });
  });
});
