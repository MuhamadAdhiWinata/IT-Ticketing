<template>
  <div class="min-w-0 space-y-5">
    <!-- KPI Cards -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs flex items-center gap-4">
        <div class="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
          <LayoutGrid class="w-5 h-5" />
        </div>
        <div>
          <p class="text-[10px] font-bold text-muted-foreground uppercase">Total Tiket</p>
          <p class="text-xl font-bold text-foreground">{{ stats.total }}</p>
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs flex items-center gap-4">
        <div class="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 flex items-center justify-center shrink-0">
          <UserCheck class="w-5 h-5" />
        </div>
        <div>
          <p class="text-[10px] font-bold text-muted-foreground uppercase">Berjalan tanpa Pelaksana</p>
          <p class="text-xl font-bold text-foreground">{{ stats.unassigned }}</p>
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs flex items-center gap-4">
        <div :class="['w-10 h-10 rounded-full flex items-center justify-center shrink-0', stats.slaBreached > 0 ? 'bg-red-100 dark:bg-red-900/40 text-red-600 animate-pulse' : 'bg-muted text-muted-foreground']">
          <AlertTriangle class="w-5 h-5" />
        </div>
        <div>
          <p class="text-[10px] font-bold text-muted-foreground uppercase">SLA Breach</p>
          <p :class="['text-xl font-bold', stats.slaBreached > 0 ? 'text-red-600' : 'text-foreground']">{{ stats.slaBreached }}</p>
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs flex items-center gap-4">
        <div class="w-10 h-10 rounded-full bg-info/10 text-info flex items-center justify-center shrink-0">
          <Inbox class="w-5 h-5" />
        </div>
        <div>
          <p class="text-[10px] font-bold text-muted-foreground uppercase">Baru</p>
          <p class="text-xl font-bold text-foreground">{{ stats.incoming }}</p>
        </div>
      </div>
    </div>

    <!-- Header -->

    <div class="bg-surface rounded-lg border border-border p-4 shadow-xs space-y-3">
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="space-y-1">
          <h1 class="text-xl font-bold text-foreground">IT Helpdesk Dashboard</h1>
          <p class="text-xs text-muted-foreground">Monitoring & Distribusi Penanganan Tiket IT</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Activity Toggle -->
          <button
            @click="showActivity = !showActivity"
            :class="[
              'min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 border',
              showActivity
                ? 'bg-primary/10 text-primary border-primary/20'
                : 'bg-surface text-muted-foreground border-border hover:bg-muted'
            ]"
          >
            <Activity class="w-3.5 h-3.5" />
            <span>Antrean IT</span>
            <span v-if="activityCount > 0" class="px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
              {{ activityCount }}
            </span>
          </button>

          <!-- View Switcher -->
          <div class="flex items-center gap-0.5 bg-muted p-0.5 rounded-lg">
            <button
              v-for="mode in viewModes"
              :key="mode.id"
              @click="viewMode = mode.id"
              :class="[
                'min-h-9 px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5',
                viewMode === mode.id
                  ? 'bg-surface shadow-xs text-primary font-bold'
                  : 'text-muted-foreground hover:text-foreground',
              ]"
            >
              <component :is="mode.icon" class="w-3.5 h-3.5" />
              <span>{{ mode.label }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Filters -->
      <div class="pt-3 border-t border-border space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <div class="sm:col-span-2 lg:col-span-1">
            <label for="dashboard-search" class="block text-xs font-semibold text-foreground mb-1.5">Cari</label>
            <div class="relative">
              <Search class="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="dashboard-search"
                v-model="searchQuery"
                type="search"
                placeholder="ID tiket, pelapor, atau judul"
                class="w-full min-h-10 pl-9 pr-3 py-2 rounded-lg border border-border bg-surface text-xs font-medium leading-none text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-colors"
              />
            </div>
          </div>
          <AppSelect v-model="categoryFilter" :options="categoryOptions" label="Divisi Layanan" size="sm" />
          <AppSelect v-model="workOwnershipFilter" :options="workOwnershipOptions" label="Cakupan Pekerjaan" size="sm" />
          <button
            type="button"
            aria-controls="dashboard-more-filters"
            :aria-expanded="showMoreFilters"
            @click="showMoreFilters = !showMoreFilters"
            :class="[
              'min-h-11 md:min-h-10 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors',
              showMoreFilters || activeMoreFilters.length ? 'bg-primary/10 text-primary border-primary/20' : 'bg-surface text-muted-foreground border-border hover:bg-muted',
            ]"
          >
            <SlidersHorizontal class="w-3.5 h-3.5" />
            <span>Filter lain</span>
            <span v-if="activeMoreFilters.length" class="px-1.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">{{ activeMoreFilters.length }}</span>
            <ChevronDown class="w-3.5 h-3.5 transition-transform" :class="showMoreFilters && 'rotate-180'" />
          </button>
        </div>
        <div v-show="showMoreFilters" id="dashboard-more-filters" class="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-lg bg-muted/40 border border-border">
          <AppSelect v-model="statusFilter" :options="statusOptions" label="Status" size="sm" />
          <AppSelect v-model="priorityFilter" :options="priorityOptions" label="Prioritas" size="sm" />
          <AppSelect v-model="urgencyFilter" :options="urgencyOptions" label="Urgensi" size="sm" />
          <AppSelect v-model="impactFilter" :options="impactOptions" label="Dampak" size="sm" />
        </div>
        <div v-if="activeMoreFilters.length" class="flex flex-wrap items-center gap-2">
          <button
            v-for="f in activeMoreFilters"
            :key="f.key"
            type="button"
            @click="f.clear()"
            :aria-label="`Hapus filter ${f.label}: ${f.value}`"
            class="min-h-11 md:min-h-9 inline-flex items-center gap-1 px-3 rounded-full border border-primary/20 bg-primary/10 text-primary text-[11px] font-semibold hover:bg-primary/15"
          >
            {{ f.label }}: {{ f.value }} <X class="w-3 h-3" />
          </button>
          <button type="button" @click="resetMoreFilters" class="min-h-11 md:min-h-9 px-2 text-[11px] font-semibold text-muted-foreground underline hover:text-foreground">Reset semua</button>
        </div>
      </div>

      <!-- Technician Workload Summary -->
      <div class="flex items-center gap-3 overflow-x-auto no-scrollbar pt-2">
        <span class="text-[10px] font-bold text-muted-foreground uppercase shrink-0">Workload:</span>
        <div v-for="w in technicianWorkload" :key="w.id" class="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border bg-muted/30 shrink-0">
          <div class="w-1.5 h-1.5 rounded-full" :class="w.activeCount > 3 ? 'bg-red-500' : w.activeCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'" />
          <span class="text-[10px] font-semibold text-foreground">{{ w.name }}</span>
          <span class="text-[10px] font-bold px-1 rounded bg-surface border border-border text-primary">{{ w.activeCount }}</span>
        </div>
      </div>
    </div>

    <!-- IT Activity Feed -->
    <Transition
      enter-active-class="transition-all duration-200 ease-out"
      enter-from-class="opacity-0 -translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition-all duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div v-if="showActivity">
        <TicketIncomingLog @selectTicket="(id) => onSelectTicket({ id } as Ticket)" />
      </div>
    </Transition>

    <div role="group" aria-label="Status cepat" class="flex flex-wrap gap-1.5">
      <button
        v-for="s in quickStates"
        :key="s.value"
        type="button"
        :aria-pressed="statusFilter === s.value"
        @click="statusFilter = s.value"
        :class="[
          'min-h-11 md:min-h-9 px-3 rounded-full border text-xs font-semibold transition-colors',
          statusFilter === s.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-surface text-muted-foreground border-border hover:bg-muted',
        ]"
      >{{ s.label }}</button>
    </div>

    <!-- Kanban -->
    <div
      v-if="viewMode === 'kanban'"
      class="flex overflow-x-auto gap-4 pb-4 w-full custom-scrollbar items-start snap-x snap-proximity overscroll-x-contain scroll-smooth [-webkit-overflow-scrolling:touch]"
    >
      <div
        v-for="col in kanbanColumns"
        :key="col.id"
        @dragover="handleDragOver($event, col.id)"
        @dragleave="draggedOverCol === col.id && (draggedOverCol = null)"
        @drop="handleDrop($event, col.id)"
        :class="[
          'p-3 rounded-lg border transition-colors space-y-3 min-h-[400px] w-[85vw] sm:w-auto sm:flex-1 sm:min-w-[280px] shrink-0 snap-start',
          draggedOverCol === col.id ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'bg-muted/40 border-border',
          draggedTicketId && !canDrop(col.id) ? 'opacity-60' : '',
        ]"
      >
        <div class="flex items-center justify-between px-1">
          <span class="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <span :class="['w-2 h-2 rounded-full', col.colorClass]" />
            {{ col.title }}
          </span>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-surface border border-border text-muted-foreground">
            {{ getTicketsByStatus(col.id).length }}
          </span>
        </div>
        <p v-if="draggedTicketId" class="text-xs text-muted-foreground" aria-live="polite">
          {{ canDrop(col.id) ? 'Lepas untuk lanjut ke fase ini' : 'Tidak dapat dipindahkan ke fase ini' }}
        </p>

        <div class="space-y-2">
          <div
            v-for="t in getTicketsByStatus(col.id)"
            :key="t.id"
            :draggable="categoryFilter !== 'ALL' && !!nextPhase(t) && !movingTicket"
            @dragstart="handleDragStart($event, t.id)"
            @dragend="handleDragEnd"
            @click="onSelectTicket(t)"
            @keydown.enter="onSelectTicket(t)"
            @keydown.space.prevent="onSelectTicket(t)"
            role="button"
            tabindex="0"
            :class="[
              'bg-surface p-3 rounded-lg border border-border shadow-xs hover:shadow-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-primary space-y-2 group',
              draggedTicketId === t.id ? 'opacity-30 border-dashed border-primary' : '',
            ]"
          >
            <div class="flex items-center justify-between gap-2 text-[10px] font-semibold text-muted-foreground">
              <span class="font-mono text-primary font-bold whitespace-nowrap">{{ t.id }}</span>
              <div v-if="isSlaBreached(t)" class="flex items-center gap-0.5 text-red-600 animate-pulse shrink-0" title="SLA Breached!">
                <AlertTriangle class="w-3 h-3" />
                <span class="font-bold">SLA</span>
              </div>
            </div>
            <PriorityBadge :ticket="t" />

            <h3 class="text-xs font-bold text-foreground group-hover:text-primary transition-colors line-clamp-2">
              {{ t.title }}
            </h3>
            <p class="text-[11px] text-muted-foreground break-words">{{ t.category }} · {{ t.phase?.name || '-' }}</p>

            <div class="pt-2 border-t border-border flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <div class="min-w-0">
                <span class="block truncate text-foreground/80 font-semibold">{{ t.requestedByName }}</span>
                <span class="block truncate" :title="requesterIdentity(t)">{{ orgLabel(t) || t.requestedByDept || '-' }}</span>
              </div>
              <div class="flex items-center gap-1 shrink-0" @click.stop>
                <span v-if="t.assignedTo" class="truncate max-w-[110px] text-[10px] font-semibold text-foreground/80" :title="t.assignedToName">{{ t.assignedToName }}</span>
              </div>
            </div>
          </div>

          <div v-if="getTicketsByStatus(col.id).length === 0" class="h-24 border border-dashed border-border rounded-lg flex items-center justify-center text-[10px] text-muted-foreground">
            Kosong
          </div>
        </div>
      </div>
    </div>

    <!-- Table -->
    <div v-else-if="viewMode === 'table'" class="bg-surface rounded-lg border border-border overflow-hidden shadow-xs">
      <div class="w-full overflow-x-auto custom-scrollbar">
        <table class="w-full min-w-[600px] text-left border-collapse">
          <thead>
            <tr class="bg-muted border-b border-border text-[11px] font-bold uppercase text-muted-foreground tracking-wider">
              <th class="px-4 py-3">ID & Prioritas</th>
              <th class="px-4 py-3">Judul & Divisi Layanan</th>
              <th class="px-4 py-3">Pelapor</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border text-xs">
            <tr
              v-for="t in filteredTickets"
              :key="t.id"
              @click="onSelectTicket(t)"
              class="hover:bg-muted/50 transition-colors cursor-pointer"
            >
              <td class="px-4 py-3">
                <span class="font-mono font-bold text-primary whitespace-nowrap">{{ t.id }}</span>
                <div class="mt-0.5">
                  <PriorityBadge :ticket="t" />
                </div>
              </td>
              <td class="px-4 py-3">
                <div class="font-bold text-foreground">{{ t.title }}</div>
                <div class="text-[10px] text-muted-foreground">{{ t.category }} · {{ t.project_kendala }}<template v-if="t.submodule"> · {{ t.submodule }}</template></div>
              </td>
              <td class="px-4 py-3">
                <div class="font-semibold text-foreground">{{ t.requestedByName }}</div>
                <div class="text-[10px] text-muted-foreground truncate max-w-[220px]" :title="requesterIdentity(t)">{{ requesterIdentity(t) }}</div>
                <div class="text-[10px] text-muted-foreground">{{ t.location || '-' }}</div>
              </td>
              <td class="px-4 py-3">
                <UiStatusBadge :phase="t.phase" :label="t.status_label" size="xs" />
                <div class="text-[10px] text-muted-foreground mt-0.5">
                  <template v-if="t.members && t.members.length > 0">
                    <span v-for="(m, i) in t.members.slice(0, 2)" :key="m.id">{{ m.user_name }}<span v-if="i < Math.min(t.members.length, 2) - 1">, </span></span>
                    <span v-if="t.members.length > 2" class="text-muted-foreground/50">+{{ t.members.length - 2 }}</span>
                  </template>
                  <span v-else>Belum ditugaskan</span>
                </div>
              </td>
              <td class="px-4 py-3 text-right">
                <UiButton variant="secondary" size="xs" @click.stop="onSelectTicket(t)">
                  Detail
                </UiButton>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isITRole } from '~/utils/roles';
import { ref, computed } from 'vue';
import {
  Columns,
  Table as TableIcon,
  Search,
  LayoutGrid,
  Activity,
  AlertTriangle,
  UserCheck,
  Inbox,
  Clock,
  SlidersHorizontal,
  ChevronDown,
  X
} from 'lucide-vue-next';
import type { AppUser, Ticket } from '~/types';
import { useAppStore } from '~/stores/app';
import { apiFetch } from '~/services/api';
import { useModal } from '~/composables/useModal';
import { useToast } from '~/composables/useToast';
import PriorityBadge from '~/components/common/PriorityBadge.vue';
import TicketIncomingLog from '~/components/common/TicketIncomingLog.vue';
import AppSelect from '~/components/common/AppSelect.vue';
import { formatOrgLabel, formatRequesterIdentity } from '~/utils/identity';
import { STATE_FILTERS, matchesStateFilter, ticketState } from '~/utils/ticketSpec';
import { matchesWorkOwnership } from '~/utils/workOwnership';

const isSlaBreached = (t: Ticket) =>
  !!t.sla && (t.sla.response_status === 'BREACHED' || t.sla.resolution_status === 'BREACHED') && !t.phase?.is_final;

const appStore = useAppStore();
const workOwnershipFilter = computed({ get: () => appStore.workOwnershipFilter, set: value => appStore.setWorkOwnershipFilter(value as typeof appStore.workOwnershipFilter) });
const workOwnershipOptions = [
  { value: 'MINE', label: 'Pekerjaan saya' },
  { value: 'ALL', label: 'Semua' },
];

const props = withDefaults(defineProps<{
  tickets: Ticket[];
  allUsers: AppUser[];
  currentUser: AppUser;
  onSelectTicket: (ticket: Ticket) => void;
  onTakeTicket: (ticket: Ticket) => void;
  activityCount?: number;
}>(), {
  activityCount: 0,
});

// Stats

const stats = computed(() => {
  const all = props.tickets;
  return {
    total: all.length,
    unassigned: all.filter(t => !t.assignedTo && matchesStateFilter(t, 'BERJALAN')).length,
    slaBreached: all.filter(isSlaBreached).length,
    incoming: all.filter(t => t.phase?.is_initial).length,
  };
});

const technicianWorkload = computed(() => {
  const itWorkers = props.allUsers?.filter(u => isITRole(u.role)) || [];
  return itWorkers.map(w => {
    const active = props.tickets.filter(t => t.assignedTo === w.id && matchesStateFilter(t, 'BERJALAN')).length;
    return { ...w, activeCount: active };
  }).sort((a, b) => b.activeCount - a.activeCount);
});

// Identitas pelapor pada kartu & tabel dashboard.
function orgLabel(t: Ticket) {
  return formatOrgLabel({
    company: t.requested_by_company,
    division: t.requested_by_division,
    department: t.requestedByDept,
  });
}

function requesterIdentity(t: Ticket) {
  return formatRequesterIdentity({
    name: t.requestedByName,
    company: t.requested_by_company,
    division: t.requested_by_division,
    department: t.requestedByDept,
  }, '-');
}

const viewMode = ref<'kanban' | 'table'>('kanban');
const searchQuery = ref('');
const statusFilter = ref('ALL');
const categoryFilter = ref('ALL');
const categoryOptions = computed(() => [
  { value: 'ALL', label: 'Semua Layanan' },
  ...appStore.categories.filter(category => category.is_active).map(category => ({ value: category.id, label: category.name })),
]);
const priorityFilter = ref('ALL');
const showActivity = ref(false);

const statusOptions = [
  { value: 'ALL', label: 'Semua Status' },
  ...STATE_FILTERS,
];

// Prioritas P1-P4, Urgensi, dan Dampak: opsi dan label dari master (Master Data > Prioritas & Triase).
const urgencyFilter = ref('ALL');
const impactFilter = ref('ALL');
const priorityOptions = computed(() => [
  { value: 'ALL', label: 'Semua Prioritas' },
  ...(appStore.triageMaster?.priorities ?? []).map(p => ({ value: p.id, label: `${p.id} · ${p.label}` })),
]);
const urgencyOptions = computed(() => [
  { value: 'ALL', label: 'Semua Urgensi' },
  ...(appStore.triageMaster?.urgencies ?? []).map(u => ({ value: u.id, label: u.label })),
]);
const impactOptions = computed(() => [
  { value: 'ALL', label: 'Semua Dampak' },
  ...(appStore.triageMaster?.impacts ?? []).map(i => ({ value: i.id, label: i.label })),
]);

const quickStates = [{ value: 'ALL', label: 'Semua' }, ...STATE_FILTERS.slice(0, 3)];
const showMoreFilters = ref(false);
const optionLabel = (options: { value: string; label: string }[], value: string) => options.find(o => o.value === value)?.label ?? value;
const activeMoreFilters = computed(() => [
  { key: 'status', label: 'Status', filter: statusFilter, options: statusOptions },
  { key: 'priority', label: 'Prioritas', filter: priorityFilter, options: priorityOptions.value },
  { key: 'urgency', label: 'Urgensi', filter: urgencyFilter, options: urgencyOptions.value },
  { key: 'impact', label: 'Dampak', filter: impactFilter, options: impactOptions.value },
].filter(f => f.filter.value !== 'ALL').map(f => ({
  key: f.key, label: f.label, value: optionLabel(f.options, f.filter.value), clear: () => { f.filter.value = 'ALL'; },
})));
const resetMoreFilters = () => { statusFilter.value = priorityFilter.value = urgencyFilter.value = impactFilter.value = 'ALL'; };

const viewModes: Array<{ id: 'kanban' | 'table'; label: string; icon: any }> = [
  { id: 'kanban', label: 'Kanban', icon: Columns },
  { id: 'table', label: 'Tabel', icon: TableIcon },
];

const kanbanColumns = computed(() => categoryFilter.value === 'ALL' ? [
  { id: 'AWAL', title: 'Awal', colorClass: 'bg-muted-foreground' },
  { id: 'BERJALAN', title: 'Berjalan', colorClass: 'bg-primary' },
  { id: 'AKHIR', title: 'Akhir', colorClass: 'bg-success' },
] : appStore.phasesOf(categoryFilter.value).map(phase => ({
  id: phase.id,
  title: phase.name,
  colorClass: phase.is_initial ? 'bg-muted-foreground' : phase.is_final ? 'bg-success' : phase.pauses_sla ? 'bg-warning' : 'bg-primary',
})));

const filteredTickets = computed(() => {
  return props.tickets.filter(t => {
    const q = searchQuery.value.toLowerCase();
    const matchSearch = t.id.toLowerCase().includes(q)
      || t.title.toLowerCase().includes(q)
      || t.requestedByName.toLowerCase().includes(q)
      || (t.requested_by_company || '').toLowerCase().includes(q)
      || (t.requested_by_division || '').toLowerCase().includes(q)
      || (t.requestedByDept || '').toLowerCase().includes(q);
    const matchStatus = matchesStateFilter(t, statusFilter.value);
    const matchCategory = categoryFilter.value === 'ALL' || t.category_id === categoryFilter.value;
    const matchPriority = priorityFilter.value === 'ALL' || t.p_level === priorityFilter.value;
    const matchUrgency = urgencyFilter.value === 'ALL' || t.urgency === urgencyFilter.value;
    const matchImpact = impactFilter.value === 'ALL' || t.impact === impactFilter.value;
    return matchesWorkOwnership(t, props.currentUser.id, workOwnershipFilter.value) && matchSearch && matchStatus && matchCategory && matchPriority && matchUrgency && matchImpact;
  });
});

const getTicketsByStatus = (phase: string) => filteredTickets.value.filter(t =>
  (categoryFilter.value === 'ALL' ? ticketState(t) : t.phase?.id) === phase);

const { showError } = useModal();
const { toast } = useToast();
const draggedTicketId = ref<string | null>(null);
const draggedOverCol = ref<string | null>(null);
const draggedFromPhase = ref<string | null>(null);
const movingTicket = ref(false);

const nextPhase = (ticket: Ticket) => {
  const phases = appStore.phasesOf(ticket.category_id);
  const index = phases.findIndex(phase => phase.id === ticket.phase?.id);
  return index < 0 ? undefined : phases[index + 1];
};
const canDrop = (phaseId: string) => {
  const ticket = props.tickets.find(t => t.id === draggedTicketId.value);
  return !movingTicket.value && categoryFilter.value !== 'ALL' && !!ticket
    && ticket.category_id === categoryFilter.value && ticket.phase?.id === draggedFromPhase.value
    && nextPhase(ticket)?.id === phaseId;
};
const handleDragOver = (event: DragEvent, phaseId: string) => {
  if (!canDrop(phaseId)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  draggedOverCol.value = phaseId;
};

const handleDragStart = (e: DragEvent, ticketId: string) => {
  const ticket = props.tickets.find(t => t.id === ticketId);
  if (categoryFilter.value === 'ALL' || movingTicket.value || !ticket?.phase || !nextPhase(ticket)) {
    e.preventDefault();
    return;
  }
  draggedTicketId.value = ticketId;
  draggedFromPhase.value = ticket.phase.id;
  e.dataTransfer?.setData('text/plain', ticketId);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
};
const handleDragEnd = () => {
  draggedTicketId.value = null;
  draggedOverCol.value = null;
  draggedFromPhase.value = null;
};
const handleDrop = async (e: DragEvent, phase: string) => {
  e.preventDefault();
  if (!canDrop(phase)) return;
  const ticketId = draggedTicketId.value;
  const fromPhase = draggedFromPhase.value;
  handleDragEnd();
  const ticket = props.tickets.find(t => t.id === ticketId);
  if (!ticket || !fromPhase) return;
  movingTicket.value = true;
  try {
    await apiFetch(`/api/tickets/${ticket.id}/move-phase`, { method: 'POST', body: { to: phase, from_phase: fromPhase } });
    await appStore.refreshTicket(ticket.id);
    toast(`Tiket dipindahkan ke ${appStore.phasesOf(ticket.category_id).find(p => p.id === phase)?.name || phase}.`, 'success');
  } catch (err: any) {
    showError('Gagal Memindahkan Tiket', err?.data?.statusMessage || err?.message || 'Terjadi kesalahan.');
  } finally {
    movingTicket.value = false;
  }
};
</script>
