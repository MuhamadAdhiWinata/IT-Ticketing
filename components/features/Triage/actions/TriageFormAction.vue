<template>
  <form class="p-4 rounded-lg border border-border space-y-3" @submit.prevent="submit">
    <h4 class="text-sm font-bold">Triase</h4>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <AppSelect v-model="form.ticket_type" :options="TICKET_TYPES" label="Jenis Tiket" size="sm" />
      <AppSelect v-model="form.urgency" :options="urgencies" label="Urgensi" size="sm" />
      <AppSelect v-model="form.impact" :options="impacts" label="Dampak" size="sm" />
      <AppSelect v-model="form.priority" :options="priorities" :disabled="form.ticket_type !== 'INSIDEN'" :label="`Prioritas (saran matriks: ${suggested || '-'})`" size="sm" />
      <AppSelect v-model="form.data_complete" :options="[{value:'YA',label:'Ya'},{value:'TIDAK',label:'Tidak'}]" label="Data Lengkap Saat Masuk" size="sm" />
    </div>
    <label class="block text-xs font-semibold">Alasan Perubahan Jenis / Prioritas
      <input v-model="form.change_reason" class="block mt-1 w-full min-h-11 px-3 rounded-lg border border-border bg-surface" />
    </label>
    <label v-if="form.ticket_type === 'PL_DATA'" class="block text-xs font-semibold">Persetujuan PIC Data
      <input v-model="form.data_approval_note" class="block mt-1 w-full min-h-11 px-3 rounded-lg border border-border bg-surface" />
    </label>
    <p v-if="form.ticket_type === 'PL_DATA'" class="text-xs text-muted-foreground">Catatan persetujuan atau lampiran wajib tersedia.</p>
    <div class="flex flex-wrap gap-2">
      <button type="submit" :disabled="busy" class="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50">Simpan Triase</button>
      <button type="button" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="Object.assign(form, initial())">Batalkan Perubahan</button>
    </div>
  </form>
</template>
<script setup lang="ts">
import { reactive, computed } from 'vue';
import type { Ticket } from '~/types';
import { useAppStore } from '~/stores/app';
import { TICKET_TYPES, priorityFromMatrix } from '~/utils/ticketSpec';
import { COVERAGE_LABEL } from '~/utils/slaCalc';
import AppSelect from '~/components/common/AppSelect.vue';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket }>();
const store = useAppStore();
const { busy, run } = useTicketAction(() => props.ticket.id);
const initial = () => ({ ticket_type: props.ticket.ticket_type || '', urgency: props.ticket.urgency || '', impact: props.ticket.impact || '', priority: props.ticket.p_level || '', data_complete: props.ticket.data_complete || '', change_reason: '', data_approval_note: props.ticket.data_approval_note || '' });
const form = reactive(initial());
const urgencies = computed(() => (store.triageMaster?.urgencies ?? []).filter(x => x.is_active !== false || x.id === props.ticket.urgency).map(x => ({ value: x.id, label: x.label })));
const impacts = computed(() => (store.triageMaster?.impacts ?? []).filter(x => x.is_active !== false || x.id === props.ticket.impact).map(x => ({ value: x.id, label: x.label })));
const priorities = computed(() => (store.triageMaster?.priorities ?? []).map(x => {
  const target = store.slaMaster?.targets.find(t => t.priority_id === x.id);
  return { value: x.id, label: `${x.id} · ${x.label}`, detail: target ? `Respon ${target.response_hours} jam · Resolusi ${target.resolution_hours} jam · ${COVERAGE_LABEL[target.coverage]}` : x.label };
}));
const suggested = computed(() => priorityFromMatrix(form.impact, form.urgency, store.triageMaster?.matrix));
async function submit() {
  const body = Object.fromEntries(Object.entries(form).filter(([, value]) => !!value));
  if (form.ticket_type !== 'INSIDEN') delete body.priority;
  if (await run('triage', body, 'Triase tersimpan.')) Object.assign(form, initial());
}
</script>
