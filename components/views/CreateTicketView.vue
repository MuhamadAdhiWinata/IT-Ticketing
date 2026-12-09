<template>
  <div v-if="isOpen" class="mx-auto space-y-6 pb-12">
    <!-- Header -->
    <div class="flex items-center justify-between bg-surface p-6 rounded-lg border border-border shadow-xs">
      <div class="flex items-center gap-3">
        <button @click="store.backToMainView()" aria-label="Kembali" class="p-2 rounded-lg bg-muted hover:bg-muted text-muted-foreground">
          <ArrowLeft class="w-5 h-5" />
        </button>
        <div>
          <h1 class="text-xl font-bold text-foreground">Buat Tiket Baru</h1>
          <p class="text-xs text-muted-foreground">Isi formulir berikut untuk melaporkan kendala IT</p>
        </div>
      </div>
    </div>

    <!-- Form Content -->
    <div class="bg-surface rounded-lg border border-border p-6 space-y-6 shadow-xs">
      <!-- Service View Selector -->
      <div>
        <label class="block text-xs font-semibold text-foreground mb-2">Pilih Divisi Layanan</label>
        <p v-if="store.ticketFormMasterLoading" role="status" class="text-xs text-foreground">Memuat master layanan...</p>
        <p v-else-if="store.ticketFormMasterError" role="alert" class="text-xs text-foreground">{{ store.ticketFormMasterError }}</p>
        <p v-else-if="!activeCategories.length" role="status" class="text-xs text-foreground">Belum ada layanan aktif. Hubungi admin master layanan.</p>
        <button v-if="store.ticketFormMasterError" type="button" @click="reloadMaster" class="min-h-11 text-sm text-primary underline">Muat ulang master</button>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            v-for="category in activeCategories"
            :key="category.id"
            type="button"
            @click="categoryId = category.id"
            :aria-pressed="categoryId === category.id"
            :disabled="isSaving || !!store.ticketAwaitingAttachments || store.ticketFormMasterLoading"
            :class="[
              'p-4 rounded-lg border text-left transition-all flex items-center gap-3 focus-visible:ring-2 focus-visible:ring-primary',
              categoryId === category.id
                ? 'bg-primary/5 border-primary ring-2 ring-primary/20 text-primary font-bold'
                : 'bg-surface border-border text-foreground'
            ]"
          >
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted" aria-hidden="true">
              <CodeXml v-if="category.code === 'SW'" class="h-5 w-5" />
              <Wrench v-else-if="category.code === 'SP'" class="h-5 w-5" />
              <ShoppingCart v-else-if="category.code === 'PD'" class="h-5 w-5" />
              <Layers v-else class="h-5 w-5" />
            </span>
            <div class="min-w-0 break-words">
              <p class="text-sm font-bold">{{ category.name }}</p>
              <p class="text-xs text-muted-foreground">{{ category.item_label }}</p>
            </div>
          </button>
        </div>
      </div>

      <!-- Auto ID Info -->
      <div class="p-3.5 bg-muted/50 rounded-lg border border-border flex flex-wrap items-center justify-between gap-3 text-xs">
        <div class="min-w-0">
          <span class="text-muted-foreground">Pelapor:</span>
          <strong class="text-foreground ml-1">{{ displayPelaporName }}</strong>
          <template v-if="displayPelaporOrg">
            <span class="text-muted-foreground mx-1.5">•</span>
            <span class="text-foreground">{{ displayPelaporOrg }}</span>
          </template>
        </div>
        <span class="px-2.5 py-1 bg-blue-100 dark:bg-blue-900/40 text-primary rounded-lg font-mono font-bold text-xs">
          {{ selectedCategory ? `Prefix ${selectedCategory.prefix}. Nomor dibuat saat disimpan.` : 'Pilih layanan untuk nomor tiket.' }}
        </span>
      </div>

      <p v-if="store.ticketFormOptionsLoading" role="status" class="text-xs text-foreground">Memuat opsi layanan...</p>
      <p v-else-if="store.ticketFormOptionsError" role="alert" class="text-xs text-foreground">{{ store.ticketFormOptionsError }}</p>
      <button v-if="store.ticketFormOptionsError" type="button" @click="store.loadTicketFormOptions(categoryId)" class="min-h-11 text-sm text-primary underline">Muat ulang opsi</button>
      <p v-if="emptyOptionGroups.length" role="status" class="text-xs text-foreground">Opsi aktif belum tersedia: {{ emptyOptionGroups.join(', ') }}. Hubungi admin master opsi.</p>
      <p v-if="requesterChannelUnavailable" role="alert" class="text-xs text-foreground">Kanal Formulir (FORM) tidak aktif atau belum tersedia untuk layanan ini. Hubungi admin master opsi sebelum membuat tiket.</p>
      <p v-if="store.ticketAwaitingAttachments" role="alert" class="text-xs text-foreground">Tiket {{ store.ticketAwaitingAttachments.id }} sudah dibuat. Lampiran belum selesai diunggah. Klik Coba unggah lampiran untuk melanjutkan tiket yang sama.</p>
      <fieldset :disabled="isSaving || !!store.ticketAwaitingAttachments || !formReady" class="space-y-6 min-w-0">
      <AppSelect v-if="isIntake" v-model="channel" :options="options('CHANNEL')" label="Kanal Asal *" placeholder="-- Pilih Kanal --" />
      <div v-else>
        <label for="ticket-channel" class="block text-xs font-semibold text-foreground mb-1.5">Kanal Asal</label>
        <input id="ticket-channel" :value="options('CHANNEL').find(o => o.value === 'FORM')?.label || ''" readonly class="w-full px-3 py-2.5 rounded-lg border border-border bg-muted/50 text-xs font-bold text-foreground" />
      </div>
      <div v-if="isIntake" class="p-3.5 bg-amber-50/60 dark:bg-amber-950/20 rounded-lg border border-amber-200 dark:border-amber-800/40 space-y-2">
        <div class="flex items-center gap-2">
          <Shield class="w-4 h-4 text-warning" />
          <span class="text-xs font-bold text-amber-700 dark:text-amber-300">Kanal Asal dan Buat Atas Nama</span>
        </div>
        <p class="text-[11px] text-warning">Pilih user lain sebagai pelapor tiket. Jika tidak dipilih, tiket dibuat atas nama Anda sendiri.</p>
        <AppSelect
          :modelValue="behalfUserId ?? ''"
          @update:modelValue="val => behalfUserId = val || null"
          :options="behalfUserOptions"
          label="Pilih Pelapor Tiket"
          placeholder="-- Buat untuk diri sendiri --"
          size="sm"
          searchable
          search-placeholder="Cari user..."
        />
      </div>

      <!-- Unit -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div v-if="pelaporIdentity?.unit">
          <label class="block text-xs font-semibold text-foreground mb-1.5">Unit</label>
          <div class="px-3 py-2.5 rounded-lg border border-border bg-muted/50 text-xs font-bold text-foreground">{{ pelaporIdentity.unit }}</div>
        </div>
        <AppSelect v-else v-model="unit" :options="options('UNIT')" label="Unit *" placeholder="-- Pilih Unit --" />
      </div>

      <!-- Kontak -->
      <div>
        <label for="ticket-contact" class="block text-xs font-semibold text-foreground mb-1.5">Nomor Telepon <span class="text-red-500">*</span></label>
        <input
          id="ticket-contact"
          v-model="contact"
          maxlength="40"
          type="tel"
          autocomplete="tel"
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary transition-all font-medium"
        />
      </div>
      <div>
        <label for="ticket-email" class="block text-xs font-semibold text-foreground mb-1.5">Email (opsional)</label>
        <input id="ticket-email" v-model="contactEmail" type="email" autocomplete="email" maxlength="255" class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
      </div>

      <!-- Title -->
      <div>
        <label for="ticket-title" class="flex justify-between text-xs font-semibold text-foreground mb-1.5">
          <span>Judul Kendala / Permintaan <span class="text-red-500">*</span></span>
          <span :class="title.length >= 120 ? 'text-red-500' : 'text-muted-foreground font-normal'">{{ title.length }}/120</span>
        </label>
        <input 
          id="ticket-title"
          v-model="title"
          maxlength="120"
          type="text" 
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary transition-all font-medium"
        />
      </div>

      <!-- Aplikasi/Kendala & Modul Row -->
      <div v-if="!profile.isProcurement || currentProjectKendala.length" :class="[currentSubmodules.length ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1', 'grid gap-4']">
        <AppSelect
          v-model="projectKendala"
          :options="currentProjectKendala"
          :label="`${selectedCategory?.item_label || 'Aplikasi/Kendala'} *`"
          :placeholder="`-- Pilih ${selectedCategory?.item_label || 'Aplikasi/Kendala'} --`"
        />
        <p v-if="!currentProjectKendala.length" role="status" class="text-xs text-foreground">Master {{ selectedCategory?.item_label || 'Aplikasi/Kendala' }} belum tersedia. Hubungi admin layanan.</p>
        <AppSelect
          v-if="currentSubmodules.length"
          v-model="submodule"
          :options="currentSubmodules"
          label="Modul (opsional)"
          placeholder="-- Pilih Modul --"
        />
      </div>

      <!-- Lokasi / Cabang atau bagian -->
      <div v-if="!profile.isProcurement || selectedCategory?.require_location">
        <label for="ticket-location" class="block text-xs font-semibold text-foreground mb-1.5">
          {{ selectedCategory?.require_location ? 'Lokasi / Ruangan Anda' : 'Cabang atau Bagian (opsional)' }}
          <span v-if="selectedCategory?.require_location" class="text-red-500">*</span>
        </label>
        <input 
          id="ticket-location"
          v-model="location"
          type="text" 
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary transition-all font-medium"
        />
      </div>

      <!-- Yang terjadi / seharusnya -->
      <div v-if="profile.isProcurement" class="space-y-6">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <AppSelect v-model="requestKind" :options="options('REQUEST_KIND')" label="Jenis Permintaan *" />
          <AppSelect v-model="requestNature" :options="options('REQUEST_NATURE')" label="Sifat Permintaan *" />
        </div>
        <div ref="uploadSection" role="group" aria-label="Catatan dan lampiran pengadaan">
          <p class="text-xs font-semibold text-foreground mb-1.5">Catatan * (perangkat, spesifikasi, jumlah kebutuhan)</p>
          <p class="text-xs text-muted-foreground mb-1.5">Lampirkan minimal satu berkas melalui tombol Lampirkan Berkas.</p>
          <RichTextEditor v-model="description" v-model:files="pendingFiles" :readonly="isSaving || !!store.ticketAwaitingAttachments || !formReady" placeholder="Tulis perangkat, spesifikasi, dan jumlah kebutuhan" />
        </div>
      </div>
      <div v-else>
        <label for="ticket-description" class="block text-xs font-semibold text-foreground mb-1.5">
          Yang Terjadi <span class="text-red-500">*</span>
        </label>
        <textarea
          id="ticket-description"
          v-model="description"
          rows="4"
          placeholder="Jelaskan apa yang terjadi..."
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary transition-all font-medium resize-none"
        ></textarea>
      </div>
      <div v-if="!profile.isProcurement">
        <label for="ticket-expected" class="block text-xs font-semibold text-foreground mb-1.5">
          Yang Seharusnya Terjadi <span v-if="profile.requiresExpectedBehavior" class="text-red-500">*</span><span v-else> (opsional)</span>
        </label>
        <textarea
          id="ticket-expected"
          v-model="expectedBehavior"
          rows="3"
          placeholder="Jelaskan hasil yang diharapkan..."
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary transition-all font-medium resize-none"
        ></textarea>
      </div>

      <!-- Sejak kapan, terdampak, status pekerjaan -->
      <div v-if="profile.requiresIncidentFields" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label for="ticket-since" class="block text-xs font-semibold text-foreground mb-1.5">Sejak Kapan <span class="text-red-500">*</span></label>
          <input
            id="ticket-since"
            v-model="sinceAt"
            type="datetime-local"
            :max="nowLocal"
            class="w-full px-3 py-2.5 rounded-lg border border-border bg-surface text-foreground text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
        <AppSelect v-model="affectedScope" :options="options('AFFECTED_SCOPE')" label="Jumlah Terdampak *" placeholder="-- Pilih --" />
      </div>
      <div v-if="profile.requiresIncidentFields" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <AppSelect v-model="workStatus" :options="options('WORK_STATUS')" label="Pekerjaan Masih Bisa Berjalan? *" placeholder="-- Pilih --" />
        <label class="flex items-center gap-2 text-xs font-semibold text-foreground sm:pt-6">
          <input v-model="isEvent" type="checkbox" class="rounded border-border" />
          Event (Sedang Digunakan)
        </label>
      </div>
      <div v-if="profile.requiresIncidentFields && workStatus === 'TERGANGGU'">
        <label for="ticket-workaround" class="block text-xs font-semibold text-foreground mb-1.5">Cara Lain yang Dipakai <span class="text-red-500">*</span></label>
        <input
          id="ticket-workaround"
          v-model="workaround"
          type="text"
          class="w-full px-4 py-3 rounded-lg border border-border bg-surface text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary font-medium"
        />
      </div>

      <!-- Bukti -->
      <div v-if="profile.requiresIncidentFields" ref="uploadSection" class="space-y-1.5" role="group" aria-label="Bukti kendala">
        <label class="block text-[11px] font-bold text-foreground">
          Bukti <span class="text-red-500">*</span>
          <span class="text-muted-foreground font-normal">(tulis langkah, sisipkan gambar, atau lampirkan berkas; minimal salah satu)</span>
        </label>
        <RichTextEditor
          v-model="evidenceSteps"
          v-model:files="pendingFiles"
          :readonly="isSaving || !!store.ticketAwaitingAttachments || !formReady"
          placeholder="Langkah untuk mengulang kendala..."
          :upload="uploadInlineImage"
        />
      </div>
      </fieldset>

      <div v-if="store.ticketAwaitingAttachments && store.ticketAttachmentQueue.length" class="space-y-2">
        <label for="retry-attachments" class="block text-xs font-semibold text-foreground">Ganti lampiran yang gagal (maksimal total 50 MB)</label>
        <input id="retry-attachments" type="file" multiple :disabled="isSaving" @change="replaceFailedAttachments" class="block min-h-11 max-w-full text-sm text-foreground" />
        <p class="text-xs text-muted-foreground">{{ store.ticketAttachmentQueue.map(p => p.file.name).join(', ') }}</p>
      </div>

      <!-- Submit Buttons -->
      <div class="pt-4 border-t border-border flex items-center justify-end gap-3">
        <button
          type="button"
          @click="handleSubmit()"
          :disabled="isSaving || (!store.ticketAwaitingAttachments && !formReady)"
          class="px-6 py-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold transition-colors shadow-md disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary"
        >
          {{ isSaving ? 'Menyimpan...' : store.ticketAwaitingAttachments ? 'Coba unggah lampiran' : 'Simpan' }}
        </button>
      </div>
    </div>

    <!-- Modal Dialog Sukses Buat Tiket (Android / Mobile Responsive - Teleport to Body) -->
    <Teleport to="body">
      <div v-if="createdTicketSuccess" class="fixed inset-0 bg-foreground/40 backdrop-blur-sm z-modal flex items-center justify-center p-4">
        <div class="bg-surface rounded-lg border border-border p-6 max-w-sm w-full shadow-lg space-y-4 text-center relative">
          <button
            @click="closeSuccessModalAndGoMain"
            class="absolute top-4 right-4 p-1 text-muted-foreground hover:text-muted-foreground dark:hover:text-foreground transition-colors"
            title="Tutup"
          >
            <X class="w-5 h-5" />
          </button>

          <!-- Success Icon -->
          <div class="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto pt-0.5">
            <CheckCircle2 class="w-7 h-7" />
          </div>

          <div class="space-y-1.5">
            <h3 class="text-base font-bold text-foreground">Tiket Berhasil Dibuat!</h3>
            <p class="text-xs text-muted-foreground leading-relaxed">
              Tiket dengan kode <span class="font-mono font-bold text-primary bg-blue-50 dark:bg-blue-950/60 px-2.5 py-0.5 rounded border border-primary/15 inline-block my-0.5">{{ createdTicketSuccess.id }}</span> telah berhasil dibuat.
            </p>
          </div>

          <!-- Action Buttons (Stacked on Mobile) -->
          <div class="pt-2 flex flex-col gap-2">
            <button
              type="button"
              @click="goToTicketDetail"
              class="w-full py-3 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold rounded-lg shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Eye class="w-4 h-4" />
              <span>Klik untuk Melihat Detail</span>
            </button>

            <button
              type="button"
              @click="closeSuccessModalAndGoMain"
              class="w-full py-2.5 bg-muted hover:bg-muted text-foreground text-xs font-bold rounded-lg transition-all cursor-pointer"
            >
              Kembali ke Beranda
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue';
import { ArrowLeft, CheckCircle2, Eye, X, Shield, CodeXml, Wrench, ShoppingCart, Layers } from 'lucide-vue-next';
import { useAppStore } from '~/stores/app';
import { apiFetch } from '~/services/api';
import { useModal } from '~/composables/useModal';
import type { Ticket, PendingAttachment, OptionGroupKey } from '~/types';
import { getFormProfile } from '~/utils/formProfile';
import { formatOrgLabel, formatRequesterIdentity } from '~/utils/identity';
import AppSelect from '~/components/common/AppSelect.vue';
import RichTextEditor from '~/components/common/RichTextEditor.vue';
import { isRichTextEmpty } from '~/utils/richText';

import { useAuthStore } from '~/stores/auth';

const store = useAppStore();
const { showError } = useModal();
const isIntake = computed(() => useAuthStore().isIntake);
const isOpen = computed(() => store.activeView === 'create-ticket');

const categoryId = ref('');
const activeCategories = computed(() => store.categories.filter(c => c.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)));
const selectedCategory = computed(() => activeCategories.value.find(c => c.id === categoryId.value));
const profile = computed(() => getFormProfile(selectedCategory.value?.code));
const options = (group: OptionGroupKey) => (store.ticketFormOptions[group] || []).filter(o => o.is_active);
const requesterChannelUnavailable = computed(() => !isIntake.value && !!categoryId.value
  && store.ticketFormOptionsCategoryId === categoryId.value && !options('CHANNEL').some(o => o.value === 'FORM'));
const requiredOptionGroups = computed<OptionGroupKey[]>(() => [
  'UNIT', 'CHANNEL', ...(profile.value.isProcurement ? ['REQUEST_KIND', 'REQUEST_NATURE'] as const : ['AFFECTED_SCOPE', 'WORK_STATUS'] as const),
]);
const emptyOptionGroups = computed(() => store.ticketFormOptionsCategoryId === categoryId.value && categoryId.value
  ? requiredOptionGroups.value.filter(group => !options(group).length) : []);
const formReady = computed(() => !!selectedCategory.value && !store.ticketFormMasterLoading && !store.ticketFormMasterError
  && !store.ticketFormOptionsLoading && !store.ticketFormOptionsError && store.ticketFormOptionsCategoryId === categoryId.value
  && !requesterChannelUnavailable.value && !emptyOptionGroups.value.length && (profile.value.isProcurement || !!currentProjectKendala.value.length));
const behalfUserId = ref<string | null>(null);
const isSaving = ref(false);

const behalfUserOptions = computed(() => [
  { value: '', label: '-- Buat untuk diri sendiri --' },
  ...store.allUsers
    .filter(u => u.id !== store.currentUser?.id)
    .map(u => ({ value: u.id, label: formatRequesterIdentity(u, u.name) + (u.isPic ? ' [PIC]' : '') }))
]);

const pelaporIdentity = computed(() => {
  if (behalfUserId.value) {
    const user = store.allUsers.find(u => u.id === behalfUserId.value);
    if (user) return user;
  }
  return store.currentUser;
});

const displayPelaporName = computed(() => pelaporIdentity.value?.name || 'User');
const displayPelaporOrg = computed(() => formatOrgLabel(pelaporIdentity.value ?? {}));

const title = ref('');
const projectKendala = ref('');
const submodule = ref('');
const location = ref('');
const description = ref('');
const expectedBehavior = ref('');
const unit = ref('');
const channel = ref('FORM');
const contact = ref('');
const contactEmail = ref('');
const requestKind = ref('');
const requestNature = ref('');
const sinceAt = ref('');
const affectedScope = ref('');
const workStatus = ref('');
const workaround = ref('');
const isEvent = ref(false);
const evidenceSteps = ref('');
const nowLocal = computed(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16));
const pendingFiles = ref<PendingAttachment[]>([]);
const createdTicketSuccess = ref<Ticket | null>(null);
const uploadSection = ref<HTMLElement | null>(null);

const currentProjectKendala = computed(() => store.projectKendala.filter(s => s.category_id === categoryId.value).map(s => s.name));

const currentSubmodules = computed(() => {
  const parent = store.projectKendala.find(s => s.category_id === categoryId.value && s.name === projectKendala.value);
  if (!parent) return [];
  return store.submodules
    .filter(m => m.project_kendala_id === parent.id)
    .map(m => m.name);
});

watch(categoryId, (id) => {
  projectKendala.value = '';
  submodule.value = '';
  location.value = '';
  expectedBehavior.value = '';
  sinceAt.value = '';
  affectedScope.value = '';
  workStatus.value = '';
  workaround.value = '';
  isEvent.value = false;
  requestKind.value = '';
  requestNature.value = '';
  void store.loadTicketFormOptions(id);
});

watch(activeCategories, categories => {
  if (categoryId.value && !categories.some(c => c.id === categoryId.value)) categoryId.value = '';
});

watch([() => store.ticketFormOptions, isIntake], () => {
  for (const [group, field] of [
    ['UNIT', unit], ['CHANNEL', channel], ['AFFECTED_SCOPE', affectedScope], ['WORK_STATUS', workStatus],
    ['REQUEST_KIND', requestKind], ['REQUEST_NATURE', requestNature],
  ] as const) {
    if (!options(group).some(o => o.value === field.value)) field.value = '';
  }
  if (!isIntake.value && store.ticketFormOptionsCategoryId === categoryId.value) {
    channel.value = options('CHANNEL').some(o => o.value === 'FORM') ? 'FORM' : '';
  }
});

const reloadMaster = async () => {
  await store.loadTicketFormMaster();
  if (categoryId.value) await store.loadTicketFormOptions(categoryId.value);
};
watch(isOpen, open => { if (open) void reloadMaster(); }, { immediate: true });

watch(projectKendala, () => {
  submodule.value = '';
});

const validAttachments = (files: PendingAttachment[]) => {
  if (files.reduce((total, p) => total + p.file.size, 0) > 50 * 1024 * 1024) {
    showError('Lampiran Terlalu Besar', 'Pilih berkas dengan ukuran total maksimal 50 MB.');
    return false;
  }
  return true;
};
const replaceFailedAttachments = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []).map(file => ({ file }));
  input.value = '';
  if (!files.length || !validAttachments(files)) return;
  store.ticketAttachmentQueue = files;
  pendingFiles.value = files;
};

const handleSubmit = async () => {
  if (isSaving.value || createdTicketSuccess.value) return;
  if (!validAttachments(store.ticketAwaitingAttachments ? store.ticketAttachmentQueue : pendingFiles.value)) return;
  if (store.ticketAwaitingAttachments) return void await createTicket();
  const missing = (msg: string) => { showError('Formulir Tidak Lengkap', msg); return true; };
  if (!formReady.value) return void missing('Pilih layanan aktif dan tunggu master selesai dimuat.');
  if (!options('UNIT').some(o => o.value === (pelaporIdentity.value?.unit || unit.value))) return void missing('Unit pelapor tidak tersedia pada layanan ini. Pilih unit aktif atau hubungi admin untuk memperbarui unit akun.');
  if (!options('CHANNEL').some(o => o.value === channel.value)) return void missing('Mohon pilih Kanal Asal.');
  if ((!profile.value.isProcurement || currentProjectKendala.value.length) && !currentProjectKendala.value.includes(projectKendala.value)) {
    return void missing(`Mohon pilih ${selectedCategory.value?.item_label || 'Aplikasi/Kendala'} yang tersedia.`);
  }
  if (submodule.value && !currentSubmodules.value.includes(submodule.value)) return void missing('Modul tidak tersedia. Pilih ulang modul.');
  const phone = contact.value.trim();
  if (!/^[+\d\s-]+$/.test(phone) || phone.replace(/\D/g, '').length < 8 || phone.replace(/\D/g, '').length > 20) return void missing('Nomor telepon wajib berisi 8–20 digit; hanya angka, +, spasi, dan - diperbolehkan.');
  if (contactEmail.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.value.trim())) return void missing('Format email tidak valid.');
  if (!title.value.trim()) return void missing('Mohon isi Judul (maksimal 120 karakter).');
  if (selectedCategory.value?.require_location && !location.value.trim()) return void missing('Mohon isi Lokasi / Ruangan Anda.');
  if (isRichTextEmpty(description.value)) return void missing(profile.value.isProcurement ? 'Mohon isi Catatan perangkat, spesifikasi, dan jumlah kebutuhan.' : 'Mohon isi "Yang Terjadi".');
  if (profile.value.requiresExpectedBehavior && !expectedBehavior.value.trim()) return void missing('Mohon isi "Yang Seharusnya Terjadi".');
  if (profile.value.isProcurement) {
    if (!options('REQUEST_KIND').some(o => o.value === requestKind.value)) return void missing('Mohon pilih Jenis Permintaan.');
    if (!options('REQUEST_NATURE').some(o => o.value === requestNature.value)) return void missing('Mohon pilih Sifat Permintaan.');
    if (!pendingFiles.value.length) return void missing('Pengadaan wajib memiliki minimal satu lampiran berkas.');
  }
  if (profile.value.requiresIncidentFields) {
    if (!sinceAt.value || !Number.isFinite(new Date(sinceAt.value).getTime()) || new Date(sinceAt.value).getTime() > Date.now()) return void missing('Isi "Sejak Kapan" dengan waktu yang tidak melebihi sekarang.');
    if (!options('AFFECTED_SCOPE').some(o => o.value === affectedScope.value)) return void missing('Mohon pilih "Jumlah Terdampak".');
    if (!options('WORK_STATUS').some(o => o.value === workStatus.value)) return void missing('Mohon pilih status pekerjaan.');
    if (workStatus.value === 'TERGANGGU' && !workaround.value.trim()) return void missing('Mohon isi "Cara Lain yang Dipakai".');
  }
  if (profile.value.requiresIncidentFields && isRichTextEmpty(evidenceSteps.value) && pendingFiles.value.length === 0) {
    showError('Bukti Wajib', 'Unggah berkas atau tulis langkah sebagai bukti (minimal salah satu).');
    nextTick(() => uploadSection.value?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    return;
  }
  await createTicket();
};

// Tiket belum ada: server menyimpan gambar ke folder draft dan hanya mengembalikan URL.
const uploadInlineImage = async (file: File): Promise<string> => {
  const fd = new FormData();
  fd.append('file', file);
  try {
    const res = await apiFetch<{ success: boolean; data: { file_url: string }[] }>('/api/upload', { method: 'POST', body: fd });
    const url = res.data?.[0]?.file_url;
    if (!url) throw new Error('URL gambar tidak ditemukan');
    return url;
  } catch (e: any) {
    showError('Gagal Upload Gambar', e?.data?.statusMessage || e?.message || 'Terjadi kesalahan.');
    throw e;
  }
};

const createTicket = async () => {
  isSaving.value = true;
  try {
    const ticketPayload = {
      title: title.value.trim(),
      contact: contact.value.trim(),
      contact_email: contactEmail.value.trim() || undefined,
      category_id: categoryId.value,
      project_kendala: projectKendala.value || undefined,
      submodule: submodule.value || undefined,
      location: !profile.value.isProcurement || selectedCategory.value?.require_location ? location.value.trim() : undefined,
      description: description.value.trim(),
      unit: pelaporIdentity.value?.unit || unit.value || undefined,
      channel: channel.value,
      ...(profile.value.isProcurement ? {
        request_kind: requestKind.value,
        request_nature: requestNature.value,
      } : { expected_behavior: expectedBehavior.value.trim() || undefined }),
      ...(profile.value.requiresIncidentFields ? {
        since_at: sinceAt.value,
        affected_scope: affectedScope.value,
        work_status: workStatus.value,
        workaround: workStatus.value === 'TERGANGGU' ? workaround.value.trim() : null,
        is_event: isEvent.value,
        evidence_steps: isRichTextEmpty(evidenceSteps.value) ? null : evidenceSteps.value,
      } : {}),
    };
    const newTicket = store.ticketAwaitingAttachments || await store.addTicket(ticketPayload, false, behalfUserId.value || null, pendingFiles.value.length);
    if (newTicket) {
      if (!store.ticketAwaitingAttachments) {
        store.ticketAwaitingAttachments = newTicket;
        store.ticketAttachmentQueue = [...pendingFiles.value];
      }
      if (store.ticketAttachmentQueue.length > 0) {
        const fd = new FormData();
        fd.append('ticketId', newTicket.id);
        fd.append('stage', 'Baru');
        fd.append('visibility', 'USER_VISIBLE');
        for (const pf of store.ticketAttachmentQueue) {
          fd.append('files', pf.file);
        }
        await apiFetch('/api/upload', {
          method: 'POST',
          body: fd,
        });
        store.ticketAttachmentQueue = [];
        await store.refreshTicket(newTicket.id);
      }
      createdTicketSuccess.value = newTicket;
      store.ticketAwaitingAttachments = null;
    } else {
      showError('Gagal Membuat Tiket', 'Terjadi kesalahan saat membuat tiket.');
    }
  } catch (e: any) {
    showError(store.ticketAwaitingAttachments ? 'Lampiran Belum Terunggah' : 'Gagal', e?.data?.statusMessage || e?.message || 'Terjadi kesalahan.');
  } finally {
    isSaving.value = false;
  }
};

const goToTicketDetail = () => {
  if (createdTicketSuccess.value) {
    const id = createdTicketSuccess.value.id;
    createdTicketSuccess.value = null;
    resetForm();
    store.openTicketDetail(id);
  }
};

const closeSuccessModalAndGoMain = () => {
  createdTicketSuccess.value = null;
  resetForm();
  store.backToMainView();
};

const resetForm = () => {
  title.value = '';
  contact.value = '';
  contactEmail.value = '';
  requestKind.value = '';
  requestNature.value = '';
  projectKendala.value = '';
  submodule.value = '';
  location.value = '';
  unit.value = '';
  description.value = '';
  expectedBehavior.value = '';
  sinceAt.value = '';
  affectedScope.value = '';
  workStatus.value = '';
  workaround.value = '';
  isEvent.value = false;
  evidenceSteps.value = '';
  channel.value = options('CHANNEL').some(o => o.value === 'FORM') ? 'FORM' : '';
  pendingFiles.value = [];
  behalfUserId.value = null;
};
</script>
