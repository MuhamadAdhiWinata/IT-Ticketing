import { defineStore } from 'pinia';
import type { GuestTicketCard } from '~/types';

export const useGuestTicketsStore = defineStore('guestTickets', {
  state: () => ({ tickets: [] as GuestTicketCard[], storageError: '' }),
  actions: {
    load() {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem('guestTickets') || '[]');
        this.tickets = Array.isArray(saved) ? saved.filter((t): t is GuestTicketCard =>
          t && typeof t.number === 'string' && typeof t.title === 'string' && typeof t.created_at === 'string'
          && typeof t.track_url === 'string' && /^\/lacak-tiket\?n=[^&]+&k=[A-Za-z0-9_-]{43}$/.test(t.track_url)) : [];
      } catch { this.storageError = 'Riwayat perangkat tidak dapat dibaca. Simpan tautan tiket secara terpisah.'; }
    },
    add(ticket: GuestTicketCard) {
      this.tickets = [ticket, ...this.tickets.filter(t => t.number !== ticket.number)];
      try { localStorage.setItem('guestTickets', JSON.stringify(this.tickets)); }
      catch { this.storageError = 'Tiket berhasil dibuat, tetapi riwayat perangkat tidak tersimpan. Unduh kartu atau salin tautan sekarang.'; }
    },
  },
});
