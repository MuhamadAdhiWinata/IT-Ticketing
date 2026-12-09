import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const vueRequire = createRequire(require.resolve('@tiptap/vue-3'));
const vue = vueRequire('vue');
const { parse, compileScript } = vueRequire('vue/compiler-sfc');
const { transformSync } = require('esbuild');
const source = readFileSync(new URL('../components/views/CreateTicketView.vue', import.meta.url), 'utf8');
const { descriptor } = parse(source);
const compiled = compileScript(descriptor, { id: 'ticket-form-check' });
const code = transformSync(compiled.content, { loader: 'ts', format: 'cjs' }).code;
const option = value => ({ value, label: value, is_active: true, is_locked: false });
const store = vue.reactive({
  activeView: 'main', categories: [
    { id: 'sw', name: 'Nama Software Baru', code: 'SW', is_active: true, sort_order: 1, item_label: 'Produk' },
    { id: 'sp', name: 'Nama Support Baru', code: 'SP', is_active: true, sort_order: 2, require_location: true },
    { id: 'pd', name: 'Pengadaan', code: 'PD', is_active: true, sort_order: 3 },
    { id: 'off', name: 'Nonaktif', code: 'SW', is_active: false },
  ],
  projectKendala: [{ id: 'app-sw', category_id: 'sw', name: 'Sama' }, { id: 'app-sp', category_id: 'sp', name: 'Sama' }],
  submodules: [{ id: 'm-sw', project_kendala_id: 'app-sw', name: 'Modul SW' }, { id: 'm-sp', project_kendala_id: 'app-sp', name: 'Modul SP' }],
  currentUser: { id: 'u', name: 'Pelapor', unit: 'UNIT' }, allUsers: [], ticketFormOptions: {},
  ticketAwaitingAttachments: null, ticketAttachmentQueue: [],
  loadTicketFormOptions(id) {
    this.ticketFormOptionsCategoryId = id;
    this.ticketFormOptions = Object.fromEntries(['UNIT', 'CHANNEL', 'AFFECTED_SCOPE', 'WORK_STATUS', 'REQUEST_KIND', 'REQUEST_NATURE'].map(g => [g, [option(g)]]));
  },
  async refreshTicket() {},
});
let created = 0;
let uploads = 0;
let uploadedFile;
let payload;
const errors = [];
const auth = vue.reactive({ isIntake: true });
store.addTicket = async body => { created++; payload = body; return { id: 'TIKPD-1' }; };
const apiFetch = async (_, options) => { uploads++; uploadedFile = options.body.get('files'); if (uploads === 1) throw new Error('Upload gagal'); return {}; };
const profileCode = transformSync(readFileSync(new URL('../utils/formProfile.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code;
const profileModule = { exports: {} };
vm.runInNewContext(profileCode, { module: profileModule, exports: profileModule.exports });
const module = { exports: {} };
vm.runInNewContext(code, {
  module, exports: module.exports, console, FormData,
  require(id) {
    if (id === 'vue') return vue;
    if (id === '~/stores/app') return { useAppStore: () => store };
    if (id === '~/stores/auth') return { useAuthStore: () => auth };
    if (id === '~/services/api') return { apiFetch };
    if (id === '~/utils/formProfile') return profileModule.exports;
    if (id === '~/composables/useModal') return { useModal: () => ({ showError: (...args) => errors.push(args) }) };
    if (id === '~/utils/identity') return { formatOrgLabel: () => '', formatRequesterIdentity: () => '' };
    if (id === '~/utils/richText') return { isRichTextEmpty: value => !value.replace(/<[^>]*>/g, '').trim() };
    return {};
  },
});
const scope = vue.effectScope();
const form = scope.run(() => module.exports.default.setup({}, { expose() {} }));
assert.equal(form.activeCategories.value.length, 3);
form.categoryId.value = 'sp';
await vue.nextTick();
form.projectKendala.value = 'Sama';
await vue.nextTick();
assert.deepEqual([...form.currentSubmodules.value], ['Modul SP']);
assert.equal(form.profile.value.requiresExpectedBehavior, false);
form.categoryId.value = 'pd';
await vue.nextTick();
assert.equal(form.projectKendala.value, '');
assert.equal(form.profile.value.requiresIncidentFields, false);
form.title.value = 'Perangkat';
form.description.value = '<p>Spesifikasi dan jumlah</p>';
form.contact.value = '+62 812 1234 5678';
form.channel.value = 'CHANNEL';
form.requestKind.value = 'REQUEST_KIND';
form.requestNature.value = 'REQUEST_NATURE';
await form.handleSubmit();
assert.equal(created, 0, 'PD wajib lampiran');
form.pendingFiles.value = [{ file: { size: 50 * 1024 * 1024 + 1, name: 'besar.txt' } }];
await form.handleSubmit();
assert.equal(created, 0, 'Berkas terlalu besar ditolak sebelum tiket dibuat');
form.pendingFiles.value = [{ file: new Blob(['lampiran']) }];
await form.handleSubmit();
assert.equal(created, 1);
assert.equal(store.ticketAwaitingAttachments.id, 'TIKPD-1');
assert.equal(form.pendingFiles.value.length, 1, 'Upload gagal harus mempertahankan lampiran');
assert.equal(payload.category_id, 'pd');
assert.equal(payload.request_kind, 'REQUEST_KIND');
assert.equal('since_at' in payload, false);
assert.equal('expected_behavior' in payload, false);
form.replaceFailedAttachments({ target: { files: [new Blob(['pengganti'])], value: 'file' } });
await form.handleSubmit();
assert.equal(created, 1, 'Retry tidak membuat tiket kedua');
assert.equal(uploads, 2);
assert.equal(await uploadedFile.text(), 'pengganti', 'Retry memakai berkas pengganti');
assert.equal(form.createdTicketSuccess.value.id, 'TIKPD-1');
auth.isIntake = false;
store.ticketFormOptions = {};
store.ticketFormOptionsCategoryId = '';
await vue.nextTick();
store.ticketFormOptions = { ...Object.fromEntries(['UNIT', 'REQUEST_KIND', 'REQUEST_NATURE'].map(g => [g, [option(g)]])), CHANNEL: [{ ...option('FORM'), label: 'Formulir Master' }, option('DM')] };
store.ticketFormOptionsCategoryId = 'pd';
await vue.nextTick();
assert.equal(form.channel.value, 'FORM', 'Requester normal kembali ke FORM setelah opsi dimuat');
assert.equal(form.formReady.value, true);
store.ticketFormOptions = { ...store.ticketFormOptions, CHANNEL: [{ ...option('FORM'), is_active: false }, option('DM')] };
await vue.nextTick();
assert.equal(form.requesterChannelUnavailable.value, true);
assert.equal(form.formReady.value, false, 'FORM nonaktif memblokir submit requester normal');
store.ticketFormOptions = { ...store.ticketFormOptions, CHANNEL: [option('FORM'), option('DM')] };
await vue.nextTick();
assert.equal(form.channel.value, 'FORM');
auth.isIntake = true;
await vue.nextTick();
form.channel.value = 'DM';
assert.equal(form.formReady.value, true, 'Intake tetap boleh memilih kanal aktif');
store.categories.find(c => c.id === 'pd').is_active = false;
await vue.nextTick();
assert.equal(form.categoryId.value, '', 'Pilihan layanan nonaktif direset');
scope.stop();
const requests = [];
const storeModule = { exports: {} };
const storeCode = transformSync(readFileSync(new URL('../stores/app.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code;
vm.runInNewContext(storeCode, {
  module: storeModule, exports: storeModule.exports, console,
  require(id) {
    if (id === 'pinia') return { defineStore: (_, definition) => () => {
      const state = definition.state();
      for (const [name, action] of Object.entries(definition.actions)) state[name] = action.bind(state);
      return state;
    } };
    if (id === '~/services/api') return { apiFetch: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) };
    return {};
  },
});
const optionsStore = storeModule.exports.useAppStore();
const oldRequest = optionsStore.loadTicketFormOptions('sw');
const newRequest = optionsStore.loadTicketFormOptions('pd');
requests[1].resolve({ data: { CHANNEL: [option('PD')] } });
await newRequest;
requests[0].resolve({ data: { CHANNEL: [option('SW')] } });
await oldRequest;
assert.equal(optionsStore.ticketFormOptionsCategoryId, 'pd');
assert.equal(optionsStore.ticketFormOptions.CHANNEL[0].value, 'PD', 'Respons lama tidak menimpa layanan baru');
const failedRequest = optionsStore.loadTicketFormOptions('sp');
requests[2].reject(new Error('Offline'));
await failedRequest;
assert.equal(optionsStore.ticketFormOptionsLoading, false);
assert.ok(optionsStore.ticketFormOptionsError);
assert.equal(optionsStore.ticketFormOptionsCategoryId, '');
console.log('PASS: kategori aktif/rename, scope modul, profil SP/PD, lampiran wajib, payload, retry tanpa tiket duplikat, reset nonaktif, race opsi, error opsi, kanal requester FORM dan blokir FORM nonaktif.');
