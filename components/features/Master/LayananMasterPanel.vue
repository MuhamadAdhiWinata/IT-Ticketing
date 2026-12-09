<template>
  <section class="layanan-master space-y-5 min-w-0 text-sm text-foreground">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="font-bold">Divisi Layanan</h3>
      <button type="button" class="rounded-lg border border-border px-3" @click="edit()">Tambah Divisi Layanan</button>
    </div>
    <p v-if="loading" role="status">Memuat Divisi Layanan...</p>
    <p v-if="error" role="alert" class="text-red-700 dark:text-red-300 break-words">{{ error }}</p>
    <p v-if="!loading && !store.categories.length">Belum ada Divisi Layanan. Tambahkan layanan untuk menerima tiket.</p>
    <div class="flex flex-wrap gap-2">
      <button v-for="cat in store.categories" :key="cat.id" type="button" :aria-pressed="draft?.id === cat.id" class="max-w-full break-words rounded-lg border px-3 text-left" :class="draft?.id === cat.id ? 'border-primary text-primary' : 'border-border'" @click="edit(cat)">
        {{ cat.name }}{{ cat.is_active === false ? ' (nonaktif)' : '' }}
      </button>
    </div>
    <form v-if="draft" class="space-y-4" @submit.prevent="save">
      <h4 class="font-semibold">{{ creating ? 'Layanan baru' : `Pengaturan ${draft.name}` }}</h4>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <label class="min-w-0">Nama<input v-model="draft.name" required maxlength="255" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
        <label class="min-w-0">Kode (2–10 huruf besar)<input v-model="draft.code" required pattern="[A-Z]{2,10}" maxlength="10" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
        <label class="min-w-0">Prefix nomor tiket<input v-model="draft.prefix" required pattern="[A-Z0-9]{1,10}" maxlength="10" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
        <label class="min-w-0">Label item<input v-model="draft.item_label" required maxlength="50" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
        <label class="min-w-0">Urutan<input v-model.number="draft.sort_order" required type="number" min="0" step="1" class="mt-1 w-full rounded border border-border bg-surface px-3" /></label>
      </div>
      <div class="flex flex-wrap gap-x-6 gap-y-2">
        <label class="flex min-h-11 items-center gap-2"><input v-model="draft.require_location" type="checkbox" /> Lokasi wajib</label>
        <label class="flex min-h-11 items-center gap-2"><input v-model="draft.allow_guest" type="checkbox" /> Izinkan tamu</label>
        <label class="flex min-h-11 items-center gap-2"><input v-model="draft.is_active" type="checkbox" /> Aktif</label>
      </div>
      <p v-if="creating" class="text-muted-foreground">Layanan baru mendapat fase Baru, Diakui, Dikerjakan, Selesai dan target SLA bawaan.</p>
      <div class="flex flex-wrap gap-3">
        <button :disabled="saving" class="rounded-lg bg-primary text-primary-foreground px-4">{{ saving ? 'Menyimpan...' : 'Simpan Divisi Layanan' }}</button>
        <button v-if="!creating" type="button" :disabled="saving" class="rounded-lg border border-border px-4" @click="remove">Hapus Divisi Layanan</button>
      </div>
    </form>
    <template v-if="draft && !creating">
      <PhaseEditor :key="`phases-${draft.id}`" :category-id="draft.id" />
      <LayananMembersPanel :key="`members-${draft.id}`" :category-id="draft.id" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { CategoryItem } from '~/types';
import { useAppStore } from '~/stores/app';
import { apiFetch } from '~/services/api';
import { useConfirmModal } from '~/composables/useConfirmModal';
import { useToast } from '~/composables/useToast';
import PhaseEditor from './PhaseEditor.vue';
import LayananMembersPanel from './LayananMembersPanel.vue';

const store = useAppStore();
const { confirm } = useConfirmModal();
const { toast } = useToast();
const draft = ref<CategoryItem | null>(null);
const creating = ref(false);
const loading = ref(true);
const saving = ref(false);
const error = ref('');
function edit(cat?: CategoryItem) {
  error.value = '';
  creating.value = !cat;
  draft.value = cat ? { ...cat } : { id: '', name: '', code: '', prefix: '', item_label: '', require_location: true, allow_guest: false, is_active: true, sort_order: 0 };
}
async function save() {
  if (!draft.value) return;
  saving.value = true; error.value = '';
  try { edit(await store.saveLayanan(draft.value, creating.value)); toast('Divisi Layanan tersimpan.', 'success'); }
  catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal menyimpan Divisi Layanan.'; }
  finally { saving.value = false; }
}
async function remove() {
  if (!draft.value || !await confirm('Hapus Divisi Layanan', `Hapus "${draft.value.name}" beserta fase, anggota, dan target SLA?`, 'Hapus')) return;
  saving.value = true; error.value = '';
  try {
    const id = draft.value.id;
    await apiFetch(`/api/categories/${id}`, { method: 'DELETE' });
    await store.reloadCategories();
    const removed = new Set(store.projectKendala.filter(s => s.category_id === id).map(s => s.id));
    store.projectKendala = store.projectKendala.filter(s => !removed.has(s.id));
    store.submodules = store.submodules.filter(m => !removed.has(m.project_kendala_id));
    draft.value = null;
    toast('Divisi Layanan dihapus.', 'success');
  } catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal menghapus Divisi Layanan.'; }
  finally { saving.value = false; }
}
onMounted(async () => {
  try { await store.reloadCategories(); if (store.categories[0]) edit(store.categories[0]); }
  catch (e: any) { error.value = e?.data?.statusMessage || e.message || 'Gagal memuat Divisi Layanan.'; }
  finally { loading.value = false; }
});
</script>

<style scoped>
.layanan-master :deep(button), .layanan-master :deep(select), .layanan-master :deep(input:not([type=checkbox])) { min-height: 44px; min-width: 0; }
.layanan-master :deep(button:disabled) { opacity: .5; }
.layanan-master :deep(:focus-visible) { outline: 2px solid currentColor; outline-offset: 3px; }
</style>
