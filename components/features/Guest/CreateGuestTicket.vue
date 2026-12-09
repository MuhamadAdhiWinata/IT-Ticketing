<template>
  <GuestShell>
    <h1>Buat tiket tanpa login</h1>
    <p>Pilih Divisi Layanan, isi laporan, lalu simpan kartu tiket untuk melacak statusnya.</p>
    <p v-if="loading" role="status" class="mt-4">Memuat form layanan...</p>
    <div v-else-if="loadError" role="alert"><p>{{ loadError }}</p><button @click="load">Muat ulang form</button></div>
    <p v-else-if="!master?.categories.length" role="status" class="mt-4">Belum ada Divisi Layanan yang menerima tiket tamu. Hubungi admin layanan.</p>
    <TicketCard v-if="created" :ticket="created" />
    <form v-else-if="master?.categories.length" class="guest-panel" @submit.prevent="submit">
      <p class="mb-4">Field bertanda * wajib diisi.</p>
      <fieldset :disabled="saving">
        <div><label for="guest-category">Divisi Layanan *</label><select id="guest-category" v-model="form.category_id" required><option value="" disabled>Pilih Divisi Layanan</option><option v-for="c in master.categories" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
        <template v-if="category">
          <div><label for="guest-name">Nama *</label><input id="guest-name" v-model="form.guest_name" required maxlength="255" autocomplete="name" /></div>
          <div><label for="guest-phone">Telepon *</label><input id="guest-phone" v-model="form.contact" type="tel" required maxlength="40" autocomplete="tel" aria-describedby="phone-help" /><p id="phone-help" class="mt-1 text-sm">8–20 digit. Boleh memakai +, spasi, dan tanda -.</p></div>
          <div><label for="guest-email">Email (opsional)</label><input id="guest-email" v-model="form.contact_email" type="email" maxlength="255" autocomplete="email" /></div>
          <div><label for="guest-division">Divisi Pemohon *</label><select id="guest-division" v-model="form.division_id" required><option value="" disabled>Pilih Divisi Pemohon</option><option v-for="d in master.divisions" :key="d.id" :value="d.id">{{ d.name }}</option></select></div>
          <div><label for="guest-unit">Unit *</label><select id="guest-unit" v-model="form.unit" required><option value="" disabled>Pilih Unit</option><option v-for="o in options('UNIT')" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
          <div><label for="guest-channel">Kanal Asal</label><input id="guest-channel" :value="options('CHANNEL').find(o => o.value === 'FORM')?.label || ''" readonly /></div>
          <div><label for="guest-title">Judul Kendala / Permintaan *</label><input id="guest-title" v-model="form.title" required maxlength="120" /></div>
          <div v-if="category.applications.length"><label for="guest-app">{{ category.item_label || 'Aplikasi/Kendala' }} *</label><select id="guest-app" v-model="form.project_kendala" required><option value="" disabled>Pilih {{ category.item_label || 'Aplikasi/Kendala' }}</option><option v-for="a in category.applications" :key="a.name" :value="a.name">{{ a.name }}</option></select></div>
          <div v-if="modules.length"><label for="guest-module">Modul (opsional)</label><select id="guest-module" v-model="form.submodule"><option value="">Tanpa modul</option><option v-for="m in modules" :key="m" :value="m">{{ m }}</option></select></div>
          <div v-if="!profile.isProcurement || category.require_location"><label for="guest-location">Lokasi {{ category.require_location ? '*' : '(opsional)' }}</label><input id="guest-location" v-model="form.location" :required="category.require_location" maxlength="500" /></div>
          <template v-if="profile.isProcurement">
            <div><label for="guest-kind">Jenis Permintaan *</label><select id="guest-kind" v-model="form.request_kind" required><option value="" disabled>Pilih jenis permintaan</option><option v-for="o in options('REQUEST_KIND')" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
            <div><label for="guest-nature">Sifat Permintaan *</label><select id="guest-nature" v-model="form.request_nature" required><option value="" disabled>Pilih sifat permintaan</option><option v-for="o in options('REQUEST_NATURE')" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
            <div class="guest-editor" role="group" aria-labelledby="guest-description-label"><p id="guest-description-label" class="font-semibold mb-2">Catatan * (perangkat, spesifikasi, jumlah kebutuhan)</p><RichTextEditor v-model="form.description" placeholder="" /></div>
          </template>
          <template v-else>
            <div><label for="guest-description">Yang terjadi *</label><textarea id="guest-description" v-model="form.description" required rows="4" /></div>
            <div><label for="guest-expected">Yang seharusnya terjadi {{ profile.requiresExpectedBehavior ? '*' : '(opsional)' }}</label><textarea id="guest-expected" v-model="form.expected_behavior" :required="profile.requiresExpectedBehavior" rows="3" /></div>
          </template>
          <template v-if="profile.requiresIncidentFields">
            <div><label for="guest-since">Sejak kapan *</label><input id="guest-since" v-model="form.since_at" type="datetime-local" required /></div>
            <div><label for="guest-scope">Yang terdampak *</label><select id="guest-scope" v-model="form.affected_scope" required><option value="" disabled>Pilih yang terdampak</option><option v-for="o in options('AFFECTED_SCOPE')" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
            <div><label for="guest-work">Status kerja *</label><select id="guest-work" v-model="form.work_status" required><option value="" disabled>Pilih status kerja</option><option v-for="o in options('WORK_STATUS')" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
            <div v-if="form.work_status === 'TERGANGGU'"><label for="guest-workaround">Cara lain yang dipakai *</label><textarea id="guest-workaround" v-model="form.workaround" required maxlength="2000" /></div>
            <label class="flex items-center gap-3 min-h-11"><input v-model="form.is_event" type="checkbox" />Terkait acara yang sedang berlangsung</label>
            <div><label for="guest-evidence">Langkah untuk melihat kendala {{ files.length ? '(opsional)' : '*' }}</label><textarea id="guest-evidence" v-model="form.evidence_steps" :required="!files.length" maxlength="20000" rows="3" /></div>
          </template>
          <div><label for="guest-files">Lampiran {{ profile.isProcurement ? '*' : '(opsional)' }}</label><input id="guest-files" type="file" multiple :required="profile.isProcurement" aria-describedby="files-help" @change="selectFiles" /><p id="files-help" class="mt-1 text-sm">Maksimal 3 berkas, masing-masing 50 MB.</p></div>
          <div hidden aria-hidden="true"><label for="guest-website">Website</label><input id="guest-website" v-model="form.website" tabindex="-1" autocomplete="off" /></div>
          <p v-if="unavailable" role="status">Opsi wajib belum tersedia. Hubungi admin layanan.</p>
          <p v-if="error" role="alert">{{ error }}</p>
          <button type="submit" class="guest-primary" :disabled="saving || unavailable">{{ saving ? 'Mengirim tiket...' : 'Kirim tiket' }}</button>
        </template>
      </fieldset>
    </form>
    <section class="mt-8" aria-labelledby="device-tickets"><h2 id="device-tickets">Tiket di perangkat ini</h2>
      <p v-if="store.storageError" role="alert">{{ store.storageError }}</p>
      <ul v-if="store.tickets.length"><li v-for="t in store.tickets" :key="t.number" class="border-b border-slate-500 py-2"><NuxtLink :to="t.track_url">{{ t.number }}: {{ t.title }}</NuxtLink></li></ul>
      <p v-else>Belum ada tiket tersimpan di perangkat ini.</p>
    </section>
  </GuestShell>
</template>

<script setup lang="ts">
import GuestShell from './GuestShell.vue';
import TicketCard from './TicketCard.vue';
import RichTextEditor from '~/components/common/RichTextEditor.vue';
import { guestTicketsApi } from '~/services/guestTickets';
import { useGuestTicketsStore } from '~/stores/guestTickets';
import { getFormProfile } from '~/utils/formProfile';
import type { GuestFormMaster, GuestTicketCard } from '~/types';
const store = useGuestTicketsStore();
const master = ref<GuestFormMaster>();
const loading = ref(true); const saving = ref(false); const loadError = ref(''); const error = ref('');
const created = ref<GuestTicketCard>(); const files = ref<File[]>([]);
const form = reactive({ category_id: '', guest_name: '', contact: '', contact_email: '', division_id: '', unit: '', title: '', project_kendala: '', submodule: '', location: '', description: '', expected_behavior: '', since_at: '', affected_scope: '', work_status: '', workaround: '', is_event: false, evidence_steps: '', request_kind: '', request_nature: '', website: '' });
const category = computed(() => master.value?.categories.find(c => c.id === form.category_id));
const profile = computed(() => getFormProfile(category.value?.code));
const options = (group: string) => category.value?.options[group] ?? [];
const modules = computed(() => category.value?.applications.find(a => a.name === form.project_kendala)?.modules ?? []);
const unavailable = computed(() => !master.value?.divisions.length || !options('CHANNEL').some(o => o.value === 'FORM') || !options('UNIT').length || (profile.value.isProcurement ? !options('REQUEST_KIND').length || !options('REQUEST_NATURE').length : !options('AFFECTED_SCOPE').length || !options('WORK_STATUS').length));
watch(() => form.category_id, () => {
  for (const key of ['unit', 'project_kendala', 'submodule', 'request_kind', 'request_nature', 'affected_scope', 'work_status'] as const) form[key] = '';
  error.value = '';
});
watch(() => form.project_kendala, () => { form.submodule = ''; });
async function load() {
  loading.value = true; loadError.value = '';
  try { master.value = await guestTicketsApi.form(); }
  catch { loadError.value = 'Form layanan belum dapat dimuat. Coba muat ulang.'; }
  finally { loading.value = false; }
}
onMounted(() => { store.load(); load(); });
function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  files.value = Array.from(input.files ?? []);
  error.value = '';
  if (files.value.length > 3 || files.value.some(f => !f.size || f.size > 50 * 1024 * 1024)) {
    error.value = 'Pilih maksimal 3 berkas berisi data, masing-masing tidak lebih dari 50 MB.';
    files.value = []; input.value = '';
  }
}
async function submit() {
  saving.value = true; error.value = '';
  try {
    const digits = form.contact.replace(/\D/g, '').length;
    if (!/^[0-9+ -]+$/.test(form.contact) || digits < 8 || digits > 20) throw new Error('Telepon wajib 8-20 digit; hanya angka, +, spasi, atau -.');
    const body = new FormData();
    for (const [key, value] of Object.entries(form)) if (value !== '') body.append(key, String(value));
    for (const file of files.value) body.append('files', file);
    const result = await guestTicketsApi.create(body);
    created.value = { number: result.number, title: form.title, created_at: new Date().toISOString(), track_url: result.track_url };
    store.add(created.value);
    window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (e: any) { error.value = e.data?.statusMessage || e.message || 'Tiket belum terkirim. Periksa isian lalu coba lagi.'; }
  finally { saving.value = false; }
}
</script>
