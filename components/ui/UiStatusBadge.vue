<template>
  <UiBadge :variant="badgeVariant" :dot="dot">
    {{ label }}
  </UiBadge>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { TicketPhase, TicketPriority } from '~/types';

const props = defineProps<{
  phase?: TicketPhase | null;
  label?: string;
  priority?: TicketPriority;
  dot?: boolean;
}>();

const label = computed(() => {
  if (props.label) return props.label;
  if (props.phase) return props.phase.name;
  if (props.priority) {
    const labels: Record<TicketPriority, string> = {
      LOW: 'Low',
      MEDIUM: 'Medium',
      HIGH: 'High',
      CRITICAL: 'Critical',
    };
    return labels[props.priority];
  }
  return '';
});

const badgeVariant = computed(() => {
  if (label.value === 'Ditutup' || label.value === 'Dialihkan') return 'default';
  if (props.phase) return props.phase.is_final ? 'success' : props.phase.is_initial ? 'default' : 'primary';
  if (props.priority) {
    const variants: Record<TicketPriority, 'default' | 'primary' | 'warning' | 'danger'> = {
      LOW: 'default',
      MEDIUM: 'primary',
      HIGH: 'warning',
      CRITICAL: 'danger',
    };
    return variants[props.priority];
  }
  return 'default';
});
</script>
