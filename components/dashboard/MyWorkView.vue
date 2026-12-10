<template>
  <div class="min-w-0 space-y-5">
    <!-- Header -->
    <div class="bg-surface rounded-lg border border-border p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="space-y-1">
        <div class="inline-flex items-center gap-1.5 text-xs font-semibold text-primary bg-primary/5 px-2 py-0.5 rounded-md border border-primary/15">
          <Briefcase class="w-3.5 h-3.5" />
          <span>Pekerjaan Pribadi IT Worker</span>
        </div>
        <h2 class="text-lg font-bold text-foreground">
          {{ workOwnershipFilter === 'MINE' ? 'Pekerjaan Saya' : 'Semua Pekerjaan' }}
        </h2>
        <p class="text-xs text-muted-foreground">
          Pantau langsung seluruh tiket yang menjadi tanggung jawab primer Anda maupun tim pendukung.
        </p>
      </div>

      <!-- KPI -->
      <div class="flex flex-wrap items-center gap-2">
        <div class="px-3 py-2 bg-primary/5 border border-primary/15 rounded-lg text-center">
          <span class="text-[10px] text-primary font-bold block">Berjalan</span>
          <span class="text-base font-bold text-primary font-mono">{{ activeCount }}</span>
        </div>
        <div class="px-3 py-2 bg-warning/5 border border-warning/15 rounded-lg text-center">
          <span class="text-[10px] text-warning font-bold block">Menunggu Pemohon</span>
          <span class="text-base font-bold text-warning font-mono">{{ delegatedCount }}</span>
        </div>
        <div class="px-3 py-2 bg-success/5 border border-success/15 rounded-lg text-center">
          <span class="text-[10px] text-success font-bold block">Akhir</span>
          <span class="text-base font-bold text-success font-mono">{{ completedCount }}</span>
        </div>
        <div class="px-3 py-2 bg-muted border border-border rounded-lg text-center">
          <span class="text-[10px] text-muted-foreground font-bold block">Awal</span>
          <span class="text-base font-bold text-muted-foreground font-mono">{{ draftCount }}</span>
        </div>
      </div>
    </div>

    <!-- Filters -->
    <div class="bg-surface rounded-lg border border-border p-3 shadow-xs">
      <label class="mb-3 block text-xs text-foreground">Cakupan pekerjaan
        <select v-model="workOwnershipFilter" class="min-h-11 w-full rounded-lg border border-border bg-surface px-3 focus-visible:outline-2 focus-visible:outline-primary">
          <option value="MINE">Pekerjaan saya</option>
          <option value="ALL">Semua</option>
        </select>
      </label>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="st in [{ value: 'ALL', label: 'Semua Status' }, ...STATE_FILTERS]"
          :key="st.value"
          type="button"
          @click="statusFilter = st.value"
          :aria-pressed="statusFilter === st.value"
          :class="[
            'px-3 py-1.5 min-h-11 rounded-lg text-xs font-semibold transition-all shrink-0',
            statusFilter === st.value
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'bg-muted text-muted-foreground hover:bg-border/50'
          ]"
        >
          {{ st.label }}
        </button>
      </div>
    </div>

    <!-- Grid -->
    <div v-if="filteredTickets.length > 0" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
      <button
        v-for="t in filteredTickets"
        :key="t.id"
        type="button"
        @click="onSelectTicket(t)"
        class="w-full text-left bg-surface rounded-lg border border-border p-4 shadow-xs hover:shadow-sm transition-all cursor-pointer space-y-2.5 group focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
      >
        <div class="flex items-center justify-between text-xs">
          <span class="font-mono font-bold text-primary bg-primary/5 px-2 py-0.5 rounded border border-primary/15">
            {{ t.id }}
          </span>
          <PriorityBadge :ticket="t" />
        </div>

        <h3 class="text-sm font-bold text-foreground group-hover:text-primary transition-colors line-clamp-2">
          {{ t.title }}
        </h3>

        <div class="pt-2 border-t border-border flex items-end justify-between gap-2 text-xs text-muted-foreground">
          <div class="min-w-0">
            <span class="block truncate text-foreground/80 font-semibold">{{ t.requestedByName }}</span>
            <span class="block truncate text-[10px]">{{ orgLabel(t) || '-' }}</span>
          </div>
          <UiStatusBadge :phase="t.phase" :label="t.status_label" size="xs" />
        </div>
      </button>
    </div>

    <UiEmptyState v-else title="Tidak ada tiket" description="Tidak ada tiket yang sesuai dengan filter pekerjaan dan status ini." />
  </div>
</template>

<script setup lang="ts">
import PriorityBadge from '~/components/common/PriorityBadge.vue';
import { ref, computed } from 'vue';
import { Briefcase } from 'lucide-vue-next';
import type { AppUser, Ticket } from '~/types';
import { formatOrgLabel } from '~/utils/identity';
import { STATE_FILTERS, matchesStateFilter } from '~/utils/ticketSpec';
import { useAppStore } from '~/stores/app';
import { matchesWorkOwnership } from '~/utils/workOwnership';

const store = useAppStore();
const workOwnershipFilter = computed({ get: () => store.workOwnershipFilter, set: value => store.setWorkOwnershipFilter(value) });

function orgLabel(t: Ticket) {
  return formatOrgLabel({
    company: t.requested_by_company,
    division: t.requested_by_division,
    department: t.requestedByDept,
  });
}

const props = defineProps<{
  tickets: Ticket[];
  currentUser: AppUser;
  onSelectTicket: (ticket: Ticket) => void;
}>();

const statusFilter = ref('ALL');

const myAssignedTickets = computed(() => props.tickets.filter(t => matchesWorkOwnership(t, props.currentUser.id, workOwnershipFilter.value)));

const filteredTickets = computed(() => {
  return myAssignedTickets.value.filter(t => matchesStateFilter(t, statusFilter.value));
});

const activeCount = computed(() => myAssignedTickets.value.filter(t => matchesStateFilter(t, 'BERJALAN')).length);
const delegatedCount = computed(() => myAssignedTickets.value.filter(t => t.phase?.pauses_sla).length);
const completedCount = computed(() => myAssignedTickets.value.filter(t => t.phase?.is_final).length);
const draftCount = computed(() => myAssignedTickets.value.filter(t => t.phase?.is_initial).length);
</script>
