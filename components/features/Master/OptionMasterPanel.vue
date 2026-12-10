<template>
  <section class="option-master min-w-0 space-y-4 p-4 sm:p-6 text-sm text-foreground">
    <h2 class="font-bold">Master Opsi</h2>
    <p class="text-muted-foreground">Atur label, urutan, dan opsi aktif. Nilai terkunci dipakai kode; label dan status aktif tetap dapat diubah.</p>
    <div class="grid min-w-0 gap-4 sm:grid-cols-2">
      <label class="min-w-0 space-y-1">Grup opsi
        <select :value="group" :disabled="busy" class="control w-full" @change="changeSelection($event, 'group')">
          <option v-for="(label, key) in groups" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label class="min-w-0 space-y-1">Cakupan
        <select :value="categoryId" :disabled="busy" class="control w-full" @change="changeSelection($event, 'category')">
          <option value="">Global</option>
          <option v-for="category in store.categories" :key="category.id" :value="category.id">{{ category.name }}</option>
        </select>
      </label>
    </div>
    <p v-if="categoryId && !loading">{{ overrides.includes(group) ? 'Opsi khusus layanan ini.' : 'Mewarisi opsi global. Simpan untuk membuat opsi khusus layanan ini.' }}</p>
    <p v-if="categoryId && rows.some(row => row.is_locked)" class="text-muted-foreground">Grup ini memuat nilai terkunci. Nonaktifkan opsi untuk menyembunyikannya dari form baru.</p>
    <p v-if="error" role="alert" class="break-words text-red-700 dark:text-red-300">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="loading" role="status">Memuat master opsi...</p>
    <button v-if="!loaded && !loading" type="button" class="control" @click="load">Muat ulang opsi</button>
    <form v-if="loaded" class="space-y-4" @submit.prevent="save()">
      <fieldset :disabled="busy" class="min-w-0 space-y-4">
        <p v-if="!rows.length">Belum ada opsi dalam cakupan ini. Tambahkan opsi atau pakai global.</p>
        <div v-for="(row, index) in rows" :key="index" class="grid min-w-0 gap-3 border-b border-border pb-4 lg:grid-cols-2">
          <label class="min-w-0 space-y-1">Nilai {{ row.is_locked ? '(terkunci)' : '' }}
            <input v-model="row.value" :readonly="row.is_locked" required maxlength="50" class="control w-full" />
          </label>
          <label class="min-w-0 space-y-1">Label
            <input v-model="row.label" required maxlength="100" class="control w-full" />
          </label>
          <div class="flex flex-wrap items-center gap-2 lg:col-span-2">
            <label class="flex min-h-11 min-w-11 items-center gap-2 pr-3"><input v-model="row.is_active" type="checkbox" />Aktif</label>
            <button type="button" class="control" :disabled="index === 0" :aria-label="`Naikkan opsi ${row.label || index + 1}`" @click="move(index, -1)">Naik</button>
            <button type="button" class="control" :disabled="index === rows.length - 1" :aria-label="`Turunkan opsi ${row.label || index + 1}`" @click="move(index, 1)">Turun</button>
            <button type="button" class="control" :disabled="row.is_locked" :aria-label="`Hapus opsi ${row.label || index + 1}`" @click="rows.splice(index, 1)">Hapus</button>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="control" :disabled="rows.length >= 200" @click="rows.push({ value: '', label: '', is_active: true, is_locked: false })">Tambah opsi</button>
          <button type="submit" :disabled="!rows.length" class="control bg-primary text-primary-foreground">{{ saving ? 'Menyimpan...' : 'Simpan opsi' }}</button>
          <button v-if="categoryId" type="button" class="control" @click="save('global')">Pakai global</button>
          <button v-if="categoryId" type="button" class="control" :disabled="rows.some(row => row.is_locked)" @click="save('empty')">Kosongkan untuk layanan ini</button>
        </div>
      </fieldset>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { OptionEditorData, OptionGroupKey, OptionItem } from '~/types';
import { apiFetch } from '~/services/api';
import { useAppStore } from '~/stores/app';

const store = useAppStore();
const groups: Record<OptionGroupKey, string> = {
  UNIT: 'Unit', CHANNEL: 'Kanal Asal', AFFECTED_SCOPE: 'Cakupan Terdampak', WORK_STATUS: 'Status Pekerjaan Pemohon',
  TICKET_TYPE: 'Jenis Tiket', CATALOG_ITEM: 'Katalog Layanan', TRANSFER_TARGET: 'Tujuan Pengalihan',
  BLOCKED_BY: 'Penghambat Pekerjaan', SOLUTION_TYPE: 'Jenis Solusi', REQUEST_KIND: 'Jenis Permintaan Pengadaan', REQUEST_NATURE: 'Sifat Pengadaan',
};
const group = ref<OptionGroupKey>('UNIT');
const categoryId = ref('');
const rows = ref<OptionItem[]>([]);
const overrides = ref<OptionGroupKey[]>([]);
const loading = ref(false);
const saving = ref(false);
const loaded = ref(false);
const busy = computed(() => loading.value || saving.value);
const error = ref('');
const message = ref('');
const snapshot = ref('');
let request = 0;

function changeSelection(event: Event, field: 'group' | 'category') {
  const select = event.target as HTMLSelectElement;
  if (loaded.value && JSON.stringify(rows.value) !== snapshot.value && !window.confirm('Perubahan belum disimpan. Buang perubahan dan pindah pilihan?')) {
    select.value = field === 'group' ? group.value : categoryId.value;
    return;
  }
  if (field === 'group') group.value = select.value as OptionGroupKey;
  else categoryId.value = select.value;
}

async function load() {
  const id = ++request;
  loading.value = true;
  loaded.value = false;
  error.value = '';
  try {
    const result = await apiFetch<{ data: OptionEditorData }>(`/api/options?editor=1&category_id=${encodeURIComponent(categoryId.value)}`);
    if (id !== request) return;
    rows.value = (result.data.options[group.value] ?? []).map(row => ({ ...row }));
    snapshot.value = JSON.stringify(rows.value);
    overrides.value = result.data.overrides;
    loaded.value = true;
  } catch (e: any) {
    if (id === request) error.value = e?.data?.statusMessage || e?.message || 'Master opsi gagal dimuat.';
  } finally {
    if (id === request) loading.value = false;
  }
}

function move(index: number, delta: number) {
  const [row] = rows.value.splice(index, 1);
  if (row) rows.value.splice(index + delta, 0, row);
}

async function save(mode?: 'global' | 'empty') {
  saving.value = true;
  error.value = '';
  message.value = '';
  try {
    await apiFetch('/api/options', { method: 'PUT', body: {
      group: group.value, category_id: categoryId.value || null,
      options: mode ? [] : rows.value, empty_override: mode === 'empty',
    } });
    await store.loadTicketFormOptions(store.ticketFormOptionsCategoryId);
    await load();
    message.value = 'Opsi tersimpan.';
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || 'Opsi gagal disimpan.';
  } finally {
    saving.value = false;
  }
}

watch([group, categoryId], () => { message.value = ''; void load(); }, { immediate: true });
</script>

<style scoped>
.control { min-height: 44px; min-width: 44px; max-width: 100%; padding: 0.5rem 0.75rem; border: 1px solid var(--color-muted-foreground); border-radius: 0.5rem; }
input.control, select.control { background: var(--color-surface); color: var(--color-foreground); }
.control:focus-visible, input:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
.control:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
