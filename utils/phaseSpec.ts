// Katalog aksi fase + preset Divisi Layanan (nilai awal seed). Sumber kebenaran saat berjalan: tabel
// categories, category_phases, phase_actions. Kunci aksi dirujuk kode, jadi hanya bertambah lewat rilis.
import type { ActionKey, ActionRole, LayananPreset, PhaseActionSpec } from '~/types';

export const ACTION_KEYS = [
  'ACKNOWLEDGE', 'TRIAGE_FORM', 'DUTY_CONFIRM', 'CLAIM', 'ASSIGN', 'ACCEPT',
  'EXECUTION_FORM', 'DELEGATE', 'SEND_TO_REQUESTER', 'REQUESTER_REVIEW', 'FINISH', 'REOPEN', 'TRANSFER',
] as const satisfies readonly ActionKey[];
export const ACTION_ROLES = ['ADMIN', 'MEMBER', 'REQUESTER'] as const satisfies readonly ActionRole[];

// Susunan sah: tepat 1 initial (pertama), tepat 1 final (terakhir), minimal 1 fase di antaranya.
export function validatePhaseLayout(phases: { isInitial?: boolean; isFinal?: boolean }[]): string | null {
  if (phases.some(p => p.isInitial && p.isFinal)) return 'Satu fase tidak boleh sekaligus awal dan akhir';
  if (phases.length < 3) return 'Minimal 3 fase: awal, satu fase kerja, akhir';
  if (phases.filter(p => p.isInitial).length !== 1 || !phases[0]!.isInitial) return 'Tepat satu fase awal dan harus yang pertama';
  if (phases.filter(p => p.isFinal).length !== 1 || !phases[phases.length - 1]!.isFinal) return 'Tepat satu fase akhir dan harus yang terakhir';
  return null;
}

// ID tetap per fase preset (urutan 1..n) agar seed ulang menghasilkan data identik.
export const presetPhaseId = (p: Pick<LayananPreset, 'code'>, index: number) => `PH-${p.code}-${index + 1}`;

const A = (key: ActionKey, roles: ActionRole[], required = false): PhaseActionSpec => ({ key, roles, required });
const AM: ActionRole[] = ['ADMIN', 'MEMBER'];

export const LAYANAN_PRESETS: LayananPreset[] = [
  {
    id: 'CAT-02', name: 'IT Programmer', code: 'SW', prefix: 'TIKSW', itemLabel: 'Aplikasi', requireLocation: true, allowGuest: false, sortOrder: 1,
    phases: [
      { name: 'Baru', isInitial: true, actions: [A('ACKNOWLEDGE', ['ADMIN'])] },
      { name: 'Diakui', actions: [A('TRIAGE_FORM', ['ADMIN']), A('TRANSFER', ['ADMIN'])] },
      { name: 'Ditriase', actions: [A('TRIAGE_FORM', ['ADMIN'], true), A('DUTY_CONFIRM', AM), A('TRANSFER', ['ADMIN'])] },
      {
        name: 'Dikerjakan',
        actions: [A('CLAIM', ['MEMBER']), A('ASSIGN', ['ADMIN']), A('ACCEPT', ['MEMBER']), A('EXECUTION_FORM', AM), A('DELEGATE', AM), A('SEND_TO_REQUESTER', AM), A('TRANSFER', ['ADMIN'])],
      },
      { name: 'Menunggu Pemohon', pausesSla: true, actions: [A('REQUESTER_REVIEW', ['REQUESTER']), A('FINISH', ['ADMIN']), A('TRANSFER', ['ADMIN'])] },
      { name: 'Selesai', isFinal: true, actions: [A('FINISH', ['ADMIN']), A('REOPEN', AM)] },
    ],
  },
  {
    id: 'CAT-01', name: 'Support IT', code: 'SP', prefix: 'TIKSP', itemLabel: 'Kendala', requireLocation: true, allowGuest: false, sortOrder: 2,
    phases: [
      { name: 'Baru', isInitial: true, actions: [A('ACKNOWLEDGE', ['ADMIN'])] },
      { name: 'Diakui', actions: [A('ASSIGN', ['ADMIN']), A('TRANSFER', ['ADMIN'])] },
      { name: 'Dikerjakan', actions: [A('CLAIM', ['MEMBER']), A('ASSIGN', ['ADMIN']), A('EXECUTION_FORM', AM), A('DELEGATE', AM), A('FINISH', AM), A('TRANSFER', ['ADMIN'])] },
      { name: 'Selesai', isFinal: true, actions: [A('FINISH', ['ADMIN']), A('REOPEN', AM)] },
    ],
  },
  {
    id: 'CAT-03', name: 'Pengadaan', code: 'PD', prefix: 'TIKPD', itemLabel: 'Barang', requireLocation: false, allowGuest: false, sortOrder: 3,
    phases: [
      { name: 'Baru', isInitial: true, actions: [A('ACKNOWLEDGE', ['ADMIN'])] },
      { name: 'Diakui', actions: [A('ASSIGN', ['ADMIN']), A('TRANSFER', ['ADMIN'])] },
      { name: 'Dikerjakan', actions: [A('CLAIM', ['MEMBER']), A('ASSIGN', ['ADMIN']), A('EXECUTION_FORM', AM), A('FINISH', AM), A('TRANSFER', ['ADMIN'])] },
      { name: 'Selesai', isFinal: true, actions: [A('FINISH', ['ADMIN']), A('REOPEN', AM)] },
    ],
  },
];
