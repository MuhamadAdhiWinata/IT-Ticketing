import type { GuestFormMaster, GuestTicketStatus } from '~/types';

export const guestTicketsApi = {
  form: () => $fetch<GuestFormMaster>('/api/public/form'),
  create: (body: FormData) => $fetch<{ number: string; token: string; track_url: string }>('/api/public/tickets', { method: 'POST', body }),
  track: (number: string, token: string) => $fetch<GuestTicketStatus>(`/api/public/tickets/${encodeURIComponent(number)}`, { query: { k: token } }),
};
