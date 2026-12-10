<template>
  <div class="space-y-4">
    <dl v-if="intake.length" class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
      <div v-for="row in intake" :key="row.label"><dt class="text-muted-foreground">{{ row.label }}</dt><dd class="font-semibold break-words">{{ row.value }}</dd></div>
    </dl>
    <p v-if="ticket.expected_behavior && !profile.isProcurement" class="text-xs whitespace-pre-line">Yang seharusnya terjadi: {{ ticket.expected_behavior }}</p>
    <div v-if="ticket.evidence_steps" class="rich-text text-xs" v-html="toSafeHtml(ticket.evidence_steps)" />
    <p v-if="store.allowedActionsError[ticket.id]" role="alert" class="text-sm text-destructive">
      {{ store.allowedActionsError[ticket.id] }}
      <button class="min-h-11 px-3 underline" @click="store.loadAllowedActions(ticket.id)">Muat ulang</button>
    </p>
    <p v-else-if="!permissions" role="status" class="text-xs text-muted-foreground">Memuat aksi tiket...</p>
    <template v-else>
      <AcknowledgeAction v-if="has('ACKNOWLEDGE')" :ticket="ticket" />
      <TriageFormAction v-if="has('TRIAGE_FORM')" :key="`${ticket.id}-triage`" :ticket="ticket" />
      <DutyConfirmAction v-if="has('DUTY_CONFIRM')" :ticket="ticket" />
      <PelaksanaAction v-if="has('CLAIM') || has('ASSIGN') || has('ACCEPT')" :ticket="ticket" :permissions="permissions" :claim="has('CLAIM')" :assign="has('ASSIGN')" :accept="has('ACCEPT')" />
      <ExecutionAction v-if="has('EXECUTION_FORM') || has('SEND_TO_REQUESTER') || (transition('FINISH') && !reviewPhase && !ticket.phase?.is_final)" :key="`${ticket.id}-execution`" :ticket="ticket" :editable="has('EXECUTION_FORM')" :send="has('SEND_TO_REQUESTER')" :finish="transition('FINISH') && !reviewPhase && !ticket.phase?.is_final" />
      <DelegateAction v-if="transition('DELEGATE') || transition('RETURN_DELEGATION')" :key="`${ticket.id}-delegate`" :ticket="ticket" :delegate="transition('DELEGATE')" :return-delegation="transition('RETURN_DELEGATION')" />
      <RequesterReviewAction v-if="reviewPhase && (has('REQUESTER_REVIEW') || has('FINISH'))" :key="`${ticket.id}-review`" :ticket="ticket" :requester="has('REQUESTER_REVIEW')" :finish="has('FINISH')" />
      <TransferAction v-if="has('TRANSFER')" :key="`${ticket.id}-transfer`" :ticket="ticket" />
      <CloseReopenAction v-if="ticket.phase?.is_final && (transition('FINISH') || transition('REOPEN'))" :ticket="ticket" :finish="transition('FINISH')" :reopen="transition('REOPEN')" />
      <NextPhaseAction v-if="transition('NEXT_PHASE')" :ticket="ticket" :next-name="permissions.next_phase?.name" />
      <p v-if="permissions.required_pending.length" class="text-xs text-muted-foreground">Aksi wajib sebelum lanjut: {{ permissions.required_pending.join(', ') }}.</p>
    </template>
    <section v-for="group in summaries" :key="group.title" class="border-t border-border pt-3 space-y-2">
      <h4 class="text-xs font-bold">{{ group.title }}</h4>
      <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div v-for="row in group.rows" :key="row.label"><dt class="text-muted-foreground">{{ row.label }}</dt><dd class="font-semibold break-words">{{ row.value }}</dd></div>
      </dl>
    </section>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActionKey, OptionMap, Ticket } from '~/types';
import { apiFetch } from '~/services/api';
import { useAppStore } from '~/stores/app';
import { toSafeHtml } from '~/utils/richText';
import { labelOf, TICKET_TYPES, CHANNELS, AFFECTED_SCOPES, WORK_STATUSES, BLOCKED_BY, TRANSFER_TARGETS } from '~/utils/ticketSpec';
import { getFormProfile } from '~/utils/formProfile';
import { COVERAGE_LABEL, SLA_STATUS_LABEL } from '~/utils/slaCalc';
import AcknowledgeAction from './actions/AcknowledgeAction.vue';
import TriageFormAction from './actions/TriageFormAction.vue';
import DutyConfirmAction from './actions/DutyConfirmAction.vue';
import PelaksanaAction from './actions/PelaksanaAction.vue';
import ExecutionAction from './actions/ExecutionAction.vue';
import DelegateAction from './actions/DelegateAction.vue';
import RequesterReviewAction from './actions/RequesterReviewAction.vue';
import TransferAction from './actions/TransferAction.vue';
import CloseReopenAction from './actions/CloseReopenAction.vue';
import NextPhaseAction from './actions/NextPhaseAction.vue';
const props = defineProps<{ ticket: Ticket }>();
const store = useAppStore();
const permissions = computed(() => {
  const value = store.allowedActions[props.ticket.id];
  return value?.phase_id === props.ticket.phase?.id ? value : null;
});
const has = (key: ActionKey) => !!permissions.value?.allowed_actions.includes(key);
const transition = (action: string) => !!permissions.value?.transitions.some(t => t.action === action);
const phases = computed(() => store.phasesOf(props.ticket.category_id));
const reviewPhase = computed(() => phases.value.find(p => p.id === props.ticket.phase?.id)?.actions.some(a => a.key === 'REQUESTER_REVIEW'));
const triageStartedAt = computed(() => props.ticket.phase_log.find(log => phases.value.some(p => p.id === log.phase_id && p.actions.some(a => a.key === 'TRIAGE_FORM' && a.required)))?.entered_at);
watch(() => props.ticket.category_id, id => { void store.loadSlaMaster(id); }, { immediate: true });
watch(() => [props.ticket.id, props.ticket.phase?.id], () => { if (!permissions.value) void store.loadAllowedActions(props.ticket.id); }, { immediate: true });
// Baris kosong disembunyikan: tiap Divisi Layanan punya form dan proses sendiri (mis. Pengadaan tanpa field insiden).
const filled = (rows: { label: string; value?: string | null }[]) => rows.filter(r => r.value != null && !['', '-'].includes(String(r.value).trim()));
const profile = computed(() => getFormProfile(store.categories.find(c => c.id === props.ticket.category_id)?.code));
// Label opsi (Kanal Asal, Jenis/Sifat Permintaan) dari master opsi divisi tiket; fallback ke label bawaan lalu kode.
const options = ref<OptionMap>({});
watch(() => props.ticket.category_id, async (id) => {
  options.value = {};
  if (!id) return;
  try { options.value = (await apiFetch<{ data: OptionMap }>(`/api/options?category_id=${encodeURIComponent(id)}`)).data; } catch { /* kode mentah tetap tampil */ }
}, { immediate: true });
const optLabel = (group: string, v?: string | null) => options.value[group]?.find(o => o.value === v)?.label ?? v;
const intake = computed(() => {
  const t = props.ticket;
  return filled([
    { label: 'Kontak', value: t.contact }, { label: 'Email', value: t.contact_email }, { label: 'Unit', value: t.unit },
    { label: 'Divisi Pemohon', value: t.requested_by_division }, { label: 'Lokasi', value: t.location },
    { label: 'Kanal Asal', value: options.value.CHANNEL?.find(o => o.value === t.channel)?.label ?? labelOf(CHANNELS, t.channel) },
    { label: 'Jenis Permintaan', value: optLabel('REQUEST_KIND', t.request_kind) }, { label: 'Sifat Permintaan', value: optLabel('REQUEST_NATURE', t.request_nature) },
    // Field insiden tidak ada di form Pengadaan.
    ...(profile.value.requiresIncidentFields ? [
      { label: 'Sejak kapan', value: t.since_at },
      { label: 'Jumlah terdampak', value: labelOf(AFFECTED_SCOPES, t.affected_scope) },
      { label: 'Pekerjaan', value: labelOf(WORK_STATUSES, t.work_status) },
      { label: 'Cara lain', value: t.workaround },
    ] : []),
    { label: 'Kode referensi', value: t.external_ref },
  ]);
});
const summaries = computed(() => {
  const t = props.ticket;
  const master = (list: {id: string; label: string}[] | undefined, id?: string | null) => list?.find(x => x.id === id)?.label || id;
  return [
    { title: 'Klasifikasi', rows: [
      { label: 'Jenis Tiket', value: labelOf(TICKET_TYPES, t.ticket_type) },
      { label: 'Urgensi', value: master(store.triageMaster?.urgencies, t.urgency) },
      { label: 'Dampak', value: master(store.triageMaster?.impacts, t.impact) },
      { label: 'Prioritas', value: !t.ticket_type ? null : t.ticket_type === 'INSIDEN' ? t.p_level : 'Hanya untuk Insiden' },
      { label: 'Data lengkap saat masuk', value: t.data_complete }, { label: 'Alasan perubahan', value: t.change_reason },
      { label: 'Tujuan pengalihan', value: labelOf(TRANSFER_TARGETS, t.transfer_target) },
      { label: 'Butir katalog', value: t.catalog_item }, { label: 'Persetujuan PIC data', value: t.data_approval_note },
      { label: 'Duplikat dari', value: t.referenced_ticket_id },
    ] },
    { title: 'SLA', rows: t.sla ? [
      { label: 'Cakupan', value: `${t.sla.key} · ${COVERAGE_LABEL[t.sla.coverage]}` },
      { label: 'Respon', value: `${t.sla.elapsed_response_hours} / ${t.sla.target_response_hours} jam · ${SLA_STATUS_LABEL[t.sla.response_status]}` },
      { label: 'Resolusi', value: `${t.sla.elapsed_resolution_hours} / ${t.sla.target_resolution_hours} jam · ${SLA_STATUS_LABEL[t.sla.resolution_status]}` },
    ] : [] },
    { title: 'Penanganan', rows: [
      { label: 'Waktu pengakuan', value: t.acknowledged_at },
      { label: 'Triase dimulai', value: triageStartedAt.value }, { label: 'Diterima Pelaksana', value: t.accepted_at },
      { label: 'Duty Engineer', value: t.duty_confirmed_at ? `${t.duty_confirmed_by} · ${t.duty_confirmed_at}` : null },
      { label: 'Pemohon menunggu sejak', value: t.waiting_started_at }, { label: 'Tertahan oleh', value: labelOf(BLOCKED_BY, t.blocked_by) },
      { label: 'Task Odoo', value: t.odoo_task_url }, { label: 'Hasil akhir', value: t.outcome },
    ] },
  ].map(g => ({ ...g, rows: filled(g.rows) })).filter(g => g.rows.length);
});
</script>
