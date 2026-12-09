<template>
  <section class="space-y-3">
    <p v-if="ticket.delegation" class="text-xs text-muted-foreground">Delegasi: {{ ticket.delegation.vendor_name || ticket.delegation.technician_name }}</p>
    <button v-if="returnDelegation" :disabled="busy" class="min-h-11 px-4 rounded-lg border border-border text-xs" @click="run('stages/complete', { action: 'RETURN_DELEGATION' })">Kembalikan Delegasi</button>
    <form v-if="delegate" class="p-4 rounded-lg border border-border space-y-3" @submit.prevent="submit">
      <AppSelect v-model="kind" :options="[{value:'DELEGASI_VENDOR',label:'Vendor'},{value:'DELEGASI_TEKNISI',label:'Teknisi'}]" label="Delegasi ke" size="sm" />
      <label class="block text-xs font-semibold">Nama {{ kind === 'DELEGASI_VENDOR' ? 'Vendor' : 'Teknisi' }}
        <input v-model="name" required class="block mt-1 w-full min-h-11 px-3 rounded-lg border border-border bg-surface" />
      </label>
      <label class="block text-xs font-semibold">Nomor Referensi
        <input v-model="reference" maxlength="100" class="block mt-1 w-full min-h-11 px-3 rounded-lg border border-border bg-surface" />
      </label>
      <label class="block text-xs font-semibold">Catatan Delegasi
        <textarea v-model="notes" rows="3" class="block mt-1 w-full p-3 rounded-lg border border-border bg-surface" />
      </label>
      <button :disabled="busy || !name.trim()" class="min-h-11 px-4 rounded-lg border border-border text-xs disabled:opacity-50">Delegasikan</button>
    </form>
  </section>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import type { Ticket } from '~/types';
import AppSelect from '~/components/common/AppSelect.vue';
import { useTicketAction } from './useTicketAction';
const props = defineProps<{ ticket: Ticket; delegate: boolean; returnDelegation: boolean }>();
const { busy, run } = useTicketAction(() => props.ticket.id);
const kind = ref('DELEGASI_VENDOR');
const name = ref('');
const reference = ref('');
const notes = ref('');
const submit = () => run('stages/complete', { action: 'DELEGATE', delegation: { type: kind.value, [kind.value === 'DELEGASI_VENDOR' ? 'vendor_name' : 'technician_name']: name.value.trim(), reference_no: reference.value, notes: notes.value } });
</script>
