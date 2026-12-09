<template>
  <ol aria-label="Fase tiket" class="flex gap-3 overflow-x-auto py-2 max-w-full">
    <li v-for="(phase, index) in phases" :key="phase.id" class="shrink-0">
      <component :is="selectable ? 'button' : 'div'" :type="selectable ? 'button' : undefined"
        :aria-current="phase.id === current ? 'step' : undefined"
        :class="['min-h-11 min-w-36 max-w-60 p-3 rounded-lg border text-left focus-visible:outline-2 focus-visible:outline-primary', phase.id === current ? 'border-primary bg-primary/10' : 'border-border bg-surface']"
        @click="selectable && emit('select', phase.id)">
        <span class="block text-xs text-muted-foreground">Fase {{ index + 1 }} · {{ phase.id === current ? 'Sekarang' : visited.has(phase.id) ? 'Sudah dikunjungi' : 'Belum' }}</span>
        <span class="block text-sm font-semibold break-words">{{ phase.name }}</span>
        <span v-if="phase.is_final && outcome" class="block text-xs font-semibold">Hasil: {{ outcome }}</span>
      </component>
    </li>
  </ol>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import type { CategoryPhase, Ticket } from '~/types';
const props = defineProps<{ phases: CategoryPhase[]; log: Ticket['phase_log']; current: string | null; outcome?: string | null; selectable?: boolean }>();
const emit = defineEmits<{ select: [id: string] }>();
const visited = computed(() => new Set(props.log.map(entry => entry.phase_id)));
</script>
