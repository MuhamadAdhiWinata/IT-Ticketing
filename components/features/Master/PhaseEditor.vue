<template>
  <section class="space-y-4 border-t border-border pt-5 min-w-0">
    <h4 class="font-bold">Fase dan aksi</h4>
    <p class="text-muted-foreground">Fase aktif: satu awal di urutan pertama, minimal satu fase kerja, satu akhir di urutan terakhir. Fase dalam riwayat tiket hanya dapat dinonaktifkan.</p>
    <p v-if="loading" role="status">Memuat fase...</p>
    <p v-if="error" role="alert" class="text-red-700 dark:text-red-300 break-words">{{ error }}</p>
    <form v-if="loaded" class="space-y-4" @submit.prevent="save">
      <fieldset :disabled="saving" class="space-y-4 min-w-0">
        <div v-for="(phase, index) in phases" :key="phase.id || `new-${index}`" class="rounded-lg border border-border p-3 sm:p-4 space-y-3 min-w-0">
          <div class="flex flex-wrap gap-2 items-end">
            <label class="flex-1 min-w-0 basis-48">Fase {{ index + 1 }}<input v-model="phase.name" required maxlength="100" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
            <button type="button" :disabled="index === 0" :aria-label="`Naikkan fase ${phase.name}`" class="rounded border border-border px-3" @click="move(index, -1)">Naik</button>
            <button type="button" :disabled="index === phases.length - 1" :aria-label="`Turunkan fase ${phase.name}`" class="rounded border border-border px-3" @click="move(index, 1)">Turun</button>
            <button type="button" :aria-label="`Hapus fase ${phase.name}`" class="rounded border border-border px-3" @click="phases.splice(index, 1)">Hapus</button>
          </div>
          <div class="flex flex-wrap gap-x-5 gap-y-1">
            <label class="flex min-h-11 items-center gap-2"><input v-model="phase.is_initial" type="checkbox" /> Awal</label>
            <label class="flex min-h-11 items-center gap-2"><input v-model="phase.is_final" type="checkbox" /> Akhir</label>
            <label class="flex min-h-11 items-center gap-2"><input v-model="phase.pauses_sla" type="checkbox" /> Jeda SLA</label>
            <label class="flex min-h-11 items-center gap-2"><input v-model="phase.is_active" type="checkbox" /> Aktif</label>
          </div>
          <details>
            <summary class="min-h-11 flex items-center cursor-pointer font-semibold">Atur aksi ({{ phase.actions.length }})</summary>
            <p class="text-muted-foreground mb-2">Aksi wajib menahan perpindahan maju sampai bukti tersedia. Saat ini bukti otomatis hanya tersedia untuk TRIAGE_FORM.</p>
            <div v-for="key in ACTION_KEYS" :key="key" class="border-t border-border py-2 min-w-0">
              <label class="flex min-h-11 items-center gap-2"><input type="checkbox" :checked="!!action(phase, key)" @change="toggle(phase, key)" /><span class="break-all">{{ key }}</span></label>
              <div v-if="action(phase, key)" class="flex flex-wrap gap-x-5 gap-y-1 pl-5">
                <label class="flex min-h-11 items-center gap-2"><input v-model="action(phase, key)!.required" type="checkbox" /> Wajib</label>
                <label v-for="role in ACTION_ROLES" :key="role" class="flex min-h-11 items-center gap-2"><input v-model="action(phase, key)!.roles" type="checkbox" :value="role" /> {{ role }}</label>
              </div>
            </div>
          </details>
        </div>
        <div class="flex flex-wrap gap-3">
          <button type="button" class="rounded-lg border border-border px-4" @click="phases.push({ name: '', is_initial: false, is_final: false, pauses_sla: false, is_active: true, actions: [] })">Tambah Fase</button>
          <button class="rounded-lg bg-primary text-primary-foreground px-4">{{ saving ? 'Menyimpan...' : 'Simpan Fase dan Aksi' }}</button>
        </div>
      </fieldset>
    </form>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { ActionKey, CategoryPhaseDraft } from '~/types';
import { ACTION_KEYS, ACTION_ROLES } from '~/utils/phaseSpec';
import { apiFetch } from '~/services/api';
import { useAppStore } from '~/stores/app';
import { useToast } from '~/composables/useToast';
const props = defineProps<{ categoryId: string }>();
const store = useAppStore();
const { toast } = useToast();
const phases = ref<CategoryPhaseDraft[]>([]);
const loading = ref(true);
const loaded = ref(false);
const saving = ref(false);
const error = ref('');
const action = (phase: CategoryPhaseDraft, key: ActionKey) => phase.actions.find(a => a.key === key);
function toggle(phase: CategoryPhaseDraft, key: ActionKey) {
  const index = phase.actions.findIndex(a => a.key === key);
  if (index >= 0) phase.actions.splice(index, 1);
  else phase.actions.push({ key, required: false, roles: ['ADMIN'] });
}
function move(index: number, delta: number) {
  const [phase] = phases.value.splice(index, 1);
  if (phase) phases.value.splice(index + delta, 0, phase);
}
async function load() { phases.value = (await apiFetch<{ data: CategoryPhaseDraft[] }>(`/api/categories/${props.categoryId}/phases`)).data; }
async function save() {
  saving.value = true; error.value = '';
  try { await store.saveLayananPhases(props.categoryId, phases.value); await load(); toast('Fase dan aksi tersimpan.', 'success'); }
  catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal menyimpan fase.'; }
  finally { saving.value = false; }
}
onMounted(async () => {
  try { await load(); loaded.value = true; }
  catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal memuat fase.'; }
  finally { loading.value = false; }
});
</script>
