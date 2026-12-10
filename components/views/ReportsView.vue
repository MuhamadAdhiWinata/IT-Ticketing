<template>
  <div class="min-w-0 space-y-6">
    <!-- Header Banner -->
    <div class="bg-surface rounded-lg border border-border p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="space-y-1">
        <div class="inline-flex items-center gap-1.5 text-xs font-semibold text-success bg-success/5 px-2.5 py-1 rounded-md border border-success/20">
          <FileSpreadsheet class="w-3.5 h-3.5" />
          <span>Pusat Laporan, Audit & Rekapitulasi Kerja IT</span>
        </div>
        <h1 class="text-xl font-bold text-foreground">
          Laporan & Ekspor Data IT
        </h1>
        <p class="text-xs text-muted-foreground">
          Unduh laporan rekapitulasi penanganan insiden, durasi kerja per teknisi, dan kontribusi tim ke Excel dan PDF.
        </p>
      </div>

      <!-- Quick Export Buttons -->
      <div class="flex flex-wrap items-center gap-2.5">
        <button
          v-if="activeReportTab !== 'WORKERS'"
          @click="handleExportActiveTab"
          class="px-3.5 py-2 bg-success hover:bg-success-hover text-success-foreground text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
        >
          <Download class="w-4 h-4" />
          <span>Download Excel</span>
        </button>

        <button
          @click="handlePrintPDF"
          class="px-3.5 py-2 border border-border bg-surface text-foreground hover:bg-muted text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer"
        >
          <Printer class="w-4 h-4" />
          <span>Cetak PDF</span>
        </button>
      </div>
    </div>

    <!-- Filter Panel -->
    <div class="bg-surface rounded-lg border border-border p-5 shadow-xs space-y-4">
      <div class="flex items-center justify-between border-b border-border pb-3">
        <div class="flex items-center gap-2">
          <Filter class="w-4 h-4 text-primary" />
          <h3 class="text-xs font-bold text-foreground uppercase tracking-wider">
            Parameter Filter Laporan
          </h3>
        </div>
        <button
          @click="resetFilters"
          class="min-h-10 px-2 text-xs font-bold text-muted-foreground hover:text-foreground dark:hover:text-foreground underline cursor-pointer"
        >
          Reset Filter
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <!-- Time Range Preset -->
        <div>
          <AppSelect
            v-model="timePreset"
            :options="timePresetOptions"
            label="Rentang Waktu"
            size="sm"
          />
        </div>

        <!-- Worker Filter -->
        <div>
          <AppSelect
            v-model="filterWorker"
            :options="workerOptions"
            label="Teknisi / Worker"
            size="sm"
            searchable
            search-placeholder="Cari teknisi..."
          />
        </div>

        <!-- Status Filter -->
        <div>
          <AppSelect
            v-model="filterStatus"
            :options="statusOptions"
            label="Status Tiket"
            size="sm"
          />
        </div>

        <!-- Category Filter -->
        <div>
          <AppSelect
            v-model="filterCategory"
            :options="categoryOptions"
            label="Divisi Layanan"
            size="sm"
          />
        </div>

        <!-- Priority Filter -->
        <div>
          <AppSelect
            v-model="filterPriority"
            :options="priorityOptions"
            label="Prioritas"
            size="sm"
          />
        </div>
      </div>

      <!-- Custom Date Pickers when CUSTOM is chosen -->
      <div v-if="timePreset === 'CUSTOM'" class="grid grid-cols-2 gap-3 pt-2 max-w-md">
        <div class="min-w-0">
          <label class="block font-bold text-foreground mb-1 text-[11px]">Tanggal Mulai</label>
          <input
            v-model="customStartDate"
            type="date"
            class="min-w-0 w-full px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-foreground font-bold"
          />
        </div>
        <div class="min-w-0">
          <label class="block font-bold text-foreground mb-1 text-[11px]">Tanggal Akhir</label>
          <input
            v-model="customEndDate"
            type="date"
            class="min-w-0 w-full px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-foreground font-bold"
          />
        </div>
      </div>
    </div>

    <!-- Filtered Results Summary Cards -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs">
        <span class="text-[10px] font-bold text-muted-foreground uppercase">Tiket Tersaring</span>
        <div class="text-2xl font-bold text-foreground font-mono mt-1">
          {{ filteredTickets.length }}
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs">
        <span class="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase">Fase Akhir</span>
        <div class="text-2xl font-bold text-emerald-700 dark:text-emerald-400 font-mono mt-1">
          {{ countFilteredState('AKHIR') }}
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs">
        <span class="text-[10px] font-bold text-primary uppercase">Berjalan</span>
        <div class="text-2xl font-bold text-primary font-mono mt-1">
          {{ countFilteredState('BERJALAN') }}
        </div>
      </div>

      <div class="bg-surface rounded-lg border border-border p-4 shadow-xs">
        <span class="text-[10px] font-bold text-info uppercase">Total Jam Kerja</span>
        <div class="text-2xl font-bold text-info font-mono mt-1">
          {{ totalFilteredHours }} <span class="text-xs font-normal text-muted-foreground">Jam</span>
        </div>
      </div>
    </div>

    <!-- Report Sub-Tabs -->
    <div class="bg-surface rounded-lg border border-border overflow-hidden shadow-xs">
      <div class="flex flex-wrap border-b border-border bg-muted p-2 gap-2">
        <button
          @click="activeReportTab = 'TICKETS'"
          class="px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
          :class="activeReportTab === 'TICKETS' ? 'bg-surface text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground dark:hover:text-foreground'"
        >
          <TicketIcon class="w-4 h-4" />
          <span>Rekapitulasi Tiket ({{ filteredTickets.length }})</span>
        </button>

        <button
          @click="activeReportTab = 'WORKLOGS'"
          class="px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
          :class="activeReportTab === 'WORKLOGS' ? 'bg-surface text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground dark:hover:text-foreground'"
        >
          <Clock class="w-4 h-4" />
          <span>Log Pekerjaan Rinci ({{ filteredWorklogs.length }})</span>
        </button>

        <button
          @click="activeReportTab = 'WORKERS'"
          class="px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
          :class="activeReportTab === 'WORKERS' ? 'bg-surface text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground dark:hover:text-foreground'"
        >
          <Users class="w-4 h-4" />
          <span>Ringkasan Per Worker</span>
        </button>
      </div>

      <!-- TAB 1: TICKETS TABLE -->
      <div v-if="activeReportTab === 'TICKETS'" class="p-4 sm:p-6 space-y-4">
        <div class="overflow-x-auto custom-scrollbar">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="bg-muted border-b border-border text-[11px] font-bold uppercase text-muted-foreground">
                <th class="p-3">No. Tiket</th>
                <th class="p-3">Judul Masalah</th>
                <th class="p-3">Divisi Layanan</th>
                <th class="p-3">Pelapor</th>
                <th class="p-3">Teknisi & Kontributor</th>
                <th class="p-3">Prioritas</th>
                <th class="p-3">Status</th>
                <th class="p-3">Tgl Selesai</th>
                <th class="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="t in filteredTickets"
                :key="t.id"
                class="hover:bg-muted/50 transition-colors"
              >
                <td class="p-3 font-mono font-bold text-primary whitespace-nowrap">
                  {{ t.id }}
                </td>
                <td class="p-3 font-semibold text-foreground max-w-xs truncate">
                  {{ t.title }}
                </td>
                <td class="p-3 text-muted-foreground whitespace-nowrap">
                  {{ t.category }}
                </td>
                <td class="p-3 min-w-[220px]">
                  <span class="font-medium text-foreground block">{{ t.requestedByName }}</span>
                  <span class="text-[10px] text-muted-foreground block">{{ formatOrgLabel({ company: t.requested_by_company, division: t.requested_by_division, department: t.requestedByDept || t.created_by_dept }) || '-' }}</span>
                </td>
                <td class="p-3 text-[11px] text-foreground font-medium">
                  {{ getTicketContributors(t) }}
                </td>
                <td class="p-3 min-w-[200px]">
                  <PriorityBadge :ticket="t" show-impact />
                </td>
                <td class="p-3">
                  <UiStatusBadge :phase="t.phase" :label="t.status_label" size="xs" />
                </td>
                <td class="p-3 text-[11px] text-muted-foreground font-mono whitespace-nowrap">
                  {{ t.completed_at ? t.completed_at.split('T')[0] : '-' }}
                </td>
                <td class="p-3 text-right">
                  <button
                    @click="store.openTicketDetail(t.id)"
                    class="min-h-10 px-2 text-primary hover:underline font-bold text-xs cursor-pointer"
                  >
                    Detail
                  </button>
                </td>
              </tr>
              <tr v-if="filteredTickets.length === 0">
                <td colspan="9" class="p-8 text-center text-muted-foreground text-xs">
                  Tidak ada data tiket sesuai filter parameter ini.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- TAB 2: WORKLOGS TABLE -->
      <div v-if="activeReportTab === 'WORKLOGS'" class="p-4 sm:p-6 space-y-4">
        <div class="overflow-x-auto custom-scrollbar">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="bg-muted border-b border-border text-[11px] font-bold uppercase text-muted-foreground">
                <th class="p-3">Tanggal</th>
                <th class="p-3">Teknisi</th>
                <th class="p-3">No. Tiket</th>
                <th class="p-3">Judul Tiket</th>
                <th class="p-3">Jam Kerja</th>
                <th class="p-3 text-center">Durasi (Mnt)</th>
                <th class="p-3">Deskripsi Aktivitas</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="item in filteredWorklogs"
                :key="item.wl.id"
                class="hover:bg-muted/50 transition-colors"
              >
                <td class="p-3 font-mono text-[11px] text-muted-foreground">
                  {{ item.wl.date || (item.wl.created_at ? item.wl.created_at.split('T')[0] : '-') }}
                </td>
                <td class="p-3 font-bold text-foreground">
                  {{ item.wl.worker_name }}
                </td>
                <td class="p-3 font-mono font-bold text-primary">
                  {{ item.ticket.id }}
                </td>
                <td class="p-3 font-semibold text-foreground max-w-xs truncate">
                  {{ item.ticket.title }}
                </td>
                <td class="p-3 font-mono text-[11px] text-muted-foreground">
                  {{ item.wl.start_at }} - {{ item.wl.finish_at }}
                </td>
                <td class="p-3 text-center font-mono font-bold text-info">
                  {{ item.wl.duration_minutes }} mnt
                </td>
                <td class="p-3 text-foreground leading-relaxed max-w-sm">
                  <div class="rich-text" v-html="toSafeHtml(item.wl.description)"></div>
                </td>
              </tr>
              <tr v-if="filteredWorklogs.length === 0">
                <td colspan="7" class="p-8 text-center text-muted-foreground text-xs">
                  Tidak ada data catatan kerja sesuai filter parameter ini.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- TAB 3: WORKER RECAP TABLE -->
      <div v-if="activeReportTab === 'WORKERS'" class="p-4 sm:p-6 space-y-4">
        <div class="overflow-x-auto custom-scrollbar">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="bg-muted border-b border-border text-[11px] font-bold uppercase text-muted-foreground">
                <th class="p-3">Nama Teknisi</th>
                <th class="p-3">Departemen</th>
                <th class="p-3 text-center">Tiket Dikontribusikan</th>
                <th class="p-3 text-center">Selesai</th>
                <th class="p-3 text-center">On-Progress</th>
                <th class="p-3 text-center">Total Jam Kerja</th>
                <th class="p-3 text-center">Rata-rata Durasi / Aktivitas</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              <tr
                v-for="w in workerRecapData"
                :key="w.user.id"
                class="hover:bg-muted/50 transition-colors"
              >
                <td class="p-3 font-bold text-foreground">
                  {{ w.user.name }}
                </td>
                <td class="p-3 text-muted-foreground">
                  {{ w.user.department }}
                </td>
                <td class="p-3 text-center font-mono font-bold">
                  {{ w.totalContributed }}
                </td>
                <td class="p-3 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {{ w.completedCount }}
                </td>
                <td class="p-3 text-center font-mono font-bold text-primary">
                  {{ w.inProgressCount }}
                </td>
                <td class="p-3 text-center font-mono font-bold text-info">
                  {{ w.totalHours }} Jam
                </td>
                <td class="p-3 text-center font-mono text-muted-foreground">
                  {{ w.avgDuration }} mnt
                </td>
              </tr>
              <tr v-if="workerRecapData.length === 0">
                <td colspan="7" class="p-8 text-center text-muted-foreground text-xs">
                  Tidak ada data teknisi IT terdaftar.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isITRole } from '~/utils/roles';
import { ref, computed } from 'vue';
import { useAppStore } from '~/stores/app';
import {
  FileSpreadsheet,
  Download,
  Printer,
  Filter,
  Ticket as TicketIcon,
  Clock,
  Users,
} from 'lucide-vue-next';
import { exportTicketsToExcel, exportWorklogsToExcel, triggerPrintPDF } from '~/utils/export';
import PriorityBadge from '~/components/common/PriorityBadge.vue';
import { formatOrgLabel } from '~/utils/identity';
import AppSelect from '~/components/common/AppSelect.vue';
import { toSafeHtml } from '~/utils/richText';
import type { Ticket } from '~/types';
import { STATE_FILTERS, matchesStateFilter } from '~/utils/ticketSpec';

const props = defineProps<{ tickets: Ticket[] }>();
const store = useAppStore();

const activeReportTab = ref<'TICKETS' | 'WORKLOGS' | 'WORKERS'>('TICKETS');

// Filter States
const timePreset = ref('ALL');
const customStartDate = ref('');
const customEndDate = ref('');
const filterWorker = ref('ALL');
const filterStatus = ref('ALL');
const filterCategory = ref('ALL');
const filterPriority = ref('ALL');

const timePresetOptions = [
  { value: 'ALL', label: 'Semua Waktu' },
  { value: 'TODAY', label: 'Hari Ini' },
  { value: '7_DAYS', label: '7 Hari Terakhir' },
  { value: 'THIS_MONTH', label: 'Bulan Ini' },
  { value: 'CUSTOM', label: 'Rentang Tanggal Kustom' },
];

const itWorkers = computed(() => {
  return store.allUsers.filter(u => isITRole(u.role));
});

const workerOptions = computed(() => [
  { value: 'ALL', label: 'Semua Teknisi' },
  ...itWorkers.value.map(u => ({ value: u.id, label: u.name }))
]);

const statusOptions = [
  { value: 'ALL', label: 'Semua Status' },
  ...STATE_FILTERS,
];

const categoryOptions = computed(() => [
  { value: 'ALL', label: 'Semua Layanan' },
   ...store.categories.map(cat => ({ value: cat.id, label: cat.name }))
]);

const priorityOptions = [
  { value: 'ALL', label: 'Semua Prioritas' },
  { value: 'CRITICAL', label: 'CRITICAL' },
  { value: 'HIGH', label: 'HIGH' },
  { value: 'MEDIUM', label: 'MEDIUM' },
  { value: 'LOW', label: 'LOW' },
];

const resetFilters = () => {
  timePreset.value = 'ALL';
  customStartDate.value = '';
  customEndDate.value = '';
  filterWorker.value = 'ALL';
  filterStatus.value = 'ALL';
  filterCategory.value = 'ALL';
  filterPriority.value = 'ALL';
};

const getTicketContributors = (t: Ticket): string => {
  const list = new Set<string>();
  (t.members || []).forEach(m => list.add(m.user_name));
  (t.worklogs || []).forEach(wl => {
    if (wl.worker_name) list.add(wl.worker_name);
  });
  return list.size > 0 ? Array.from(list).join(', ') : '-';
};

// Filtered Tickets
const matchingTickets = computed(() => {
  return props.tickets.filter(t => {
    // Status Filter
    if (!matchesStateFilter(t, filterStatus.value)) return false;

    // Category Filter
    if (filterCategory.value !== 'ALL' && t.category_id !== filterCategory.value) return false;

    // Priority Filter
    if (filterPriority.value !== 'ALL' && t.priority !== filterPriority.value) return false;

      // Worker Filter (check assignedTo, members, or worklog worker)
    if (filterWorker.value !== 'ALL') {
      const isAssigned = t.assignedTo === filterWorker.value;
      const isSupporting = (t.members || []).some(m => m.user_id === filterWorker.value);
      const hasWorklog = (t.worklogs || []).some(wl => wl.worker_id === filterWorker.value);

      if (!isAssigned && !isSupporting && !hasWorklog) return false;
    }

    return true;
  });
});

// Tanggal kalender lokal pengguna (WIB), bukan UTC: awal bulan pukul 00-07 WIB masih bulan baru.
const localYmd = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dateRange = computed(() => {
  const today = new Date();
  const end = localYmd(today);
  if (timePreset.value === 'TODAY') return { start: end, end };
  if (timePreset.value === '7_DAYS') {
    today.setDate(today.getDate() - 6);
    return { start: localYmd(today), end };
  }
  if (timePreset.value === 'THIS_MONTH') return { start: `${end.slice(0, 7)}-01`, end };
  if (timePreset.value === 'CUSTOM') return { start: customStartDate.value, end: customEndDate.value };
  return { start: '', end: '' };
});
const matchesDate = (value: string) => {
  const date = value.slice(0, 10);
  return (!dateRange.value.start || date >= dateRange.value.start) && (!dateRange.value.end || date <= dateRange.value.end);
};
const filteredTickets = computed(() => matchingTickets.value.filter(t => matchesDate(t.created_at || '')));

// Filtered Worklogs
const filteredWorklogs = computed(() => {
  const list: { ticket: Ticket; wl: any }[] = [];
  matchingTickets.value.forEach(ticket => {
    (ticket.worklogs || []).forEach(wl => {
      if ((filterWorker.value === 'ALL' || wl.worker_id === filterWorker.value) && matchesDate(wl.date || wl.created_at || '')) {
        list.push({ ticket, wl });
      }
    });
  });
  return list;
});

const countFilteredState = (state: string) => filteredTickets.value.filter(t => matchesStateFilter(t, state)).length;

const totalFilteredHours = computed(() => {
  const totalMin = filteredWorklogs.value.reduce((sum, item) => sum + (item.wl.duration_minutes || 0), 0);
  return (totalMin / 60).toFixed(1);
});

// Worker recap calculations (contributor-centric)
const workerRecapData = computed(() => {
  return itWorkers.value.filter(user => filterWorker.value === 'ALL' || user.id === filterWorker.value).map(user => {
    // Tickets where this user contributed (assigned, member, or wrote worklog)
    const contributedTickets = filteredTickets.value.filter(t => {
      const isAssigned = t.assignedTo === user.id;
      const isSupporting = (t.members || []).some(m => m.user_id === user.id);
      const hasWorklog = (t.worklogs || []).some(wl => wl.worker_id === user.id);
      return isAssigned || isSupporting || hasWorklog;
    });

    const completedCount = contributedTickets.filter(t => t.phase?.is_final).length;
    const inProgressCount = contributedTickets.filter(t => matchesStateFilter(t, 'BERJALAN')).length;

    // Jam kerja dari tanggal worklog, termasuk log periode ini pada tiket lama.
    const userLogs = filteredWorklogs.value.filter(item => item.wl.worker_id === user.id);
    const userMinutes = userLogs.reduce((sum, item) => sum + (item.wl.duration_minutes || 0), 0);
    const worklogCount = userLogs.length;

    const avgDuration = worklogCount > 0 ? Math.round(userMinutes / worklogCount) : 0;

    return {
      user,
      totalContributed: contributedTickets.length,
      completedCount,
      inProgressCount,
      totalHours: (userMinutes / 60).toFixed(1),
      avgDuration,
    };
  });
});

const handleExportActiveTab = () => {
  if (activeReportTab.value === 'WORKLOGS') {
    exportWorklogsToExcel(matchingTickets.value.map(ticket => ({ ...ticket, worklogs: ticket.worklogs.filter(wl => matchesDate(wl.date || wl.created_at || '')) })), filterWorker.value !== 'ALL' ? filterWorker.value : undefined);
  } else if (activeReportTab.value === 'TICKETS') {
    exportTicketsToExcel(filteredTickets.value);
  }
};

const handlePrintPDF = () => {
  triggerPrintPDF(`Laporan_Rekapitulasi_IT_${new Date().toISOString().slice(0, 10)}`);
};
</script>
