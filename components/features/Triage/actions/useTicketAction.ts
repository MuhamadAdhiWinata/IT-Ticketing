import { ref } from 'vue';
import { useAppStore } from '~/stores/app';
import { useModal } from '~/composables/useModal';
import { useToast } from '~/composables/useToast';

export function useTicketAction(ticketId: () => string) {
  const store = useAppStore();
  const busy = ref(false);
  const { showError } = useModal();
  const { toast } = useToast();
  async function run(path: string, body: Record<string, unknown> = {}, message = 'Tersimpan.') {
    if (busy.value) return false;
    busy.value = true;
    try {
      await store.postTicketAction(ticketId(), path, body);
      toast(message, 'success');
      return true;
    } catch (e: any) {
      showError('Gagal', e?.data?.statusMessage || e?.message || 'Terjadi kesalahan.');
      return false;
    } finally { busy.value = false; }
  }
  return { busy, run };
}
