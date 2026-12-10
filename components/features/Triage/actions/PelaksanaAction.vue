<template>
  <div class="flex flex-wrap gap-2 items-center">
    <p v-if="!ticket.assignedTo" class="w-full text-xs text-muted-foreground">Belum ada Pelaksana.</p>
    <p v-else class="w-full text-xs text-muted-foreground">Pelaksana utama: {{ ticket.assignedToName || store.allUsers.find(user => user.id === ticket.assignedTo)?.name || 'Nama belum tersedia' }}</p>
    <button v-if="claim && !ticket.assignedTo" :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs" @click="run('assignee', { userId: store.currentUser!.id })">Ambil Tiket</button>
    <button v-if="claim && ticket.assignedTo && !permissions.is_assignee && !permissions.is_member" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="run('members', { userIds: [store.currentUser!.id] })">Gabung sebagai Pelaksana</button>
    <button v-if="assign" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="pickerOpen = true">{{ ticket.assignedTo ? 'Atur Anggota Pendukung' : 'Atur Pelaksana' }}</button>
    <button v-if="accept && permissions.is_assignee && !ticket.accepted_at" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="run('accept')">Terima</button>
    <WorkerPickerModal :show="pickerOpen" :users="pickerUsers" :initial="memberIds" @close="pickerOpen = false" @confirm="save" />
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Ticket, TicketAllowedActions } from '~/types';
import { useAppStore } from '~/stores/app';
import { apiFetch } from '~/services/api';
import { isITRole } from '~/utils/roles';
import { useModal } from '~/composables/useModal';
import WorkerPickerModal from '~/components/common/WorkerPickerModal.vue';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket; permissions: TicketAllowedActions; claim: boolean; assign: boolean; accept: boolean }>();
const store = useAppStore();
const { showError } = useModal();
const { busy, run } = useTicketAction(() => props.ticket.id);
const pickerOpen = ref(false);
const memberIds = computed(() => (props.ticket.members ?? []).map(m => m.user_id));
const pickerUsers = computed(() => store.allUsers.filter(u => isITRole(u.role) && u.id !== props.ticket.assignedTo));
async function save(ids: string[]) {
  pickerOpen.value = false;
  busy.value = true;
  try {
    const have = new Set(memberIds.value);
    let add = ids.filter(id => !have.has(id));
    const remove = memberIds.value.filter(id => !ids.includes(id));
    if (!props.ticket.assignedTo && ids.length) {
      const first = ids[0]!;
      await apiFetch(`/api/tickets/${props.ticket.id}/assignee`, { method: 'POST', body: { userId: first } });
      add = add.filter(id => id !== first);
      if (have.has(first)) remove.push(first);
    }
    if (add.length) await apiFetch(`/api/tickets/${props.ticket.id}/members`, { method: 'POST', body: { userIds: add } });
    for (const id of remove) await apiFetch(`/api/tickets/${props.ticket.id}/members/${id}`, { method: 'DELETE' });
  } catch (e: any) { showError('Gagal', e?.data?.statusMessage || e?.message); }
  finally { await store.refreshTicket(props.ticket.id); busy.value = false; }
}
</script>
