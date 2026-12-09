<template>
  <TicketExecutionForm :ticket="ticket" :send="send" :finish="finish" :editable="editable" />
</template>
<script setup lang="ts">
import type { Ticket } from '~/types';
import TicketExecutionForm from '../TicketExecutionForm.vue';
defineProps<{ ticket: Ticket; send: boolean; finish: boolean; editable: boolean }>();
</script>
