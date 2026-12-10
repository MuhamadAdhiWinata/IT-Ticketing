import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computed, ref } from 'vue';
import ts from 'typescript';
import { exportWorklogsToExcel } from '../utils/export';

const source = readFileSync(new URL('../components/views/ReportsView.vue', import.meta.url), 'utf8');
const start = source.indexOf('const matchingTickets =');
const end = source.indexOf('const handlePrintPDF =', start);
const code = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const log = (id: string, worker: string, date: string) => ({ id, worker_id: worker, worker_name: 'Nama sama', date, duration_minutes: 60, description: 'Aktivitas', start_at: '09:00', finish_at: '10:00' });
const tickets = [
  { id: 'OLD', category_id: 'A', priority: 'HIGH', created_at: '2025-01-01', assignedTo: 'u1', worklogs: [log('1', 'u1', '2026-12-01')], phase: { is_final: false } },
  { id: 'NEW', category_id: 'A', priority: 'HIGH', created_at: '2026-12-01', assignedTo: 'u1', worklogs: [log('2', 'u1', '2026-12-02'), log('3', 'u2', '2026-12-02'), log('4', 'u1', '2026-11-01')], phase: { is_final: true } },
  { id: 'OTHER', category_id: 'B', priority: 'HIGH', created_at: '2026-12-01', assignedTo: 'u1', worklogs: [log('5', 'u1', '2026-12-02')], phase: { is_final: false } },
];
const filters = { timePreset: ref('CUSTOM'), customStartDate: ref('2026-12-01'), customEndDate: ref('2026-12-31'), filterWorker: ref('u1'), filterStatus: ref('ALL'), filterCategory: ref('A'), filterPriority: ref('ALL'), activeReportTab: ref('WORKLOGS') };
let exported: any[] = [];
const context = { computed, props: { tickets }, ...filters, itWorkers: ref([{ id: 'u1' }, { id: 'u2' }]), matchesStateFilter: () => true, exportWorklogsToExcel: (...args: any[]) => { exported = args; }, exportTicketsToExcel: () => assert.fail('Tab worklog mengekspor tiket') };
const report = new Function(...Object.keys(context), `${code}; return { filteredTickets, filteredWorklogs, totalFilteredHours, workerRecapData, handleExportActiveTab };`)(...Object.values(context));
assert.deepEqual(report.filteredTickets.value.map((t: any) => t.id), ['NEW']);
assert.deepEqual(report.filteredWorklogs.value.map((x: any) => x.wl.id), ['1', '2']);
assert.equal(report.totalFilteredHours.value, '2.0');
assert.equal(report.workerRecapData.value.length, 1);
assert.equal(report.workerRecapData.value[0].totalContributed, 1);
assert.equal(report.workerRecapData.value[0].totalHours, '2.0');
report.handleExportActiveTab();
assert.equal(exported[1], 'u1');
assert.deepEqual(exported[0].flatMap((t: any) => t.worklogs.map((wl: any) => wl.id)), ['1', '2', '3']);

let blob: Blob | undefined;
const originalDocument = globalThis.document;
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
try {
  globalThis.document = { createElement: () => ({ setAttribute() {}, click() {} }), body: { appendChild() {}, removeChild() {} } } as unknown as Document;
  URL.createObjectURL = value => { blob = value as Blob; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  exportWorklogsToExcel(exported[0], exported[1]);
  const csv = await blob!.text();
  assert.equal(csv.trim().split('\r\n').length, 3);
  assert.ok(csv.includes('OLD'));
  assert.ok(csv.includes('NEW'));
} finally {
  globalThis.document = originalDocument;
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
}
console.log('PASS: filter tanggal worklog, rekap worker, dan ekspor worker_id.');
