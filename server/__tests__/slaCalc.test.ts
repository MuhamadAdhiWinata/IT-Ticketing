import { describe, it, expect } from 'vitest';
import { computeSla, serviceHours, percentile, DEFAULT_SLA_SETTINGS, DEFAULT_SLA_TARGETS, tsToMs } from '../../utils/slaCalc';

// Serial tanggal Excel/Sheets (WIB) -> epoch ms. Kasus dan ekspektasi dari tab "Uji" di ISSUE/Copy of SLA Tiket HO.xlsx.
const serial = (n: number) => Math.round((n - 25569) * 86_400_000) - 7 * 3_600_000;
const master = { targets: DEFAULT_SLA_TARGETS, settings: DEFAULT_SLA_SETTINGS };
// WIB -> string DB (UTC)
const db = (n: number) => new Date(serial(n)).toISOString().replace('T', ' ').slice(0, 19);

describe('jam layanan (tab Uji)', () => {
  it.each([
    ['satu hari', 46332.375, 46332.4583333333, 2],
    ['Jumat malam ke Sabtu', 46332.75, 46333.4166666667, 2],
    ['Sabtu ke Senin lewati Minggu', 46333.6666666667, 46335.4166666667, 3],
    ['Minggu saja', 46334.375, 46334.6666666667, 0],
    ['sebelum jam buka', 46332.25, 46332.2916666667, 0],
    ['dua hari penuh', 46332.3333333333, 46333.7083333333, 18],
  ])('%s', (_n, a, b, want) => {
    expect(serviceHours(serial(a), serial(b), 'BUSINESS')).toBeCloseTo(want, 3);
  });

  it('24/7 menghitung semua jam termasuk Minggu', () => {
    expect(serviceHours(serial(46334.375), serial(46334.6666666667), 'ALWAYS')).toBeCloseTo(7, 3);
  });
});

describe('computeSla', () => {
  const base = { createdAt: db(46332.375), priority: 'MEDIUM', ticketType: 'INSIDEN', phaseLog: [] as { enteredAt: string; leftAt: string | null; isInitial: boolean; isFinal: boolean; pausesSla: boolean }[] };
  const visit = (entered: number, left: number | null, flags: Partial<typeof base.phaseLog[number]> = {}) => ({
    enteredAt: db(entered), leftAt: left === null ? null : db(left), isInitial: false, isFinal: false, pausesSla: false, ...flags,
  });

  it('Insiden P3 memakai target P3, belum diakui lewat target = Lewat SLA', () => {
    const r = computeSla({ ...base }, master, serial(46333.7));
    expect(r.key).toBe('P3');
    expect(r.response_done).toBe(false);
    expect(r.response_status).toBe('BREACHED');
  });

  it('tiket non-Insiden memakai DEFAULT', () => {
    expect(computeSla({ ...base, ticketType: 'PERTANYAAN' }, master, serial(46332.4)).key).toBe('DEFAULT');
    expect(computeSla({ ...base, ticketType: null }, master, serial(46332.4)).key).toBe('DEFAULT');
  });

  it('diakui dalam target = MET; jeda pemohon dikurangi dari resolusi neto', () => {
    const r = computeSla({
      ...base, phaseLog: [
        visit(46332.375, 46332.4166666667, { isInitial: true }),
        visit(46332.5, 46333.375, { pausesSla: true }),
        visit(46333.4166666667, null, { isFinal: true }),
      ],
    }, master, serial(46340));
    expect(r.response_status).toBe('MET');
    expect(r.elapsed_response_hours).toBe(1);
    expect(r.elapsed_resolution_hours).toBe(4);
    expect(r.resolution_status).toBe('MET');
  });

  it('mendekati 80% target = AT_RISK', () => {
    // P3 respon 4 jam: 3.5 jam berlalu tanpa pengakuan -> 87%
    const r = computeSla({ ...base, createdAt: db(46332.375) }, master, serial(46332.375 + 3.5 / 24));
    expect(r.response_status).toBe('AT_RISK');
  });

  it('selesai pertama tidak ditimpa saat dibuka ulang', () => {
    const r = computeSla({ ...base, phaseLog: [
      visit(46332.375, 46332.4, { isInitial: true }),
      visit(46332.4583333333, 46333, { isFinal: true }),
      visit(46333, 46334),
      visit(46334, null, { isFinal: true }),
    ] }, master, serial(46340));
    expect(r.resolution_done).toBe(true);
    expect(r.elapsed_resolution_hours).toBe(2);
  });

  it('kunjungan final mengakhiri resolusi termasuk Dialihkan tanpa membaca outcome', () => {
    const r = computeSla({ ...base, phaseLog: [visit(46332.4583333333, null, { isFinal: true })] }, master, serial(46332.5));
    expect(r.resolution_done).toBe(true);
    expect(r.elapsed_resolution_hours).toBe(2);
  });

  it('semua jeda dijumlahkan dan dijepit ke waktu dibuat sampai final pertama', () => {
    const r = computeSla({ ...base, priority: 'CRITICAL', phaseLog: [
      visit(46332.25, 46332.4166666667, { pausesSla: true }),
      visit(46332.4583333333, 46332.5, { pausesSla: true }),
      visit(46332.5416666667, 46333, { pausesSla: true }),
      visit(46332.5833333333, null, { isFinal: true }),
    ] }, master);
    expect(r.elapsed_resolution_hours).toBe(2);
  });

  it('respon memakai left_at kunjungan awal pertama walaupun log tidak terurut', () => {
    const r = computeSla({ ...base, phaseLog: [
      visit(46333, 46333.5, { isInitial: true }),
      visit(46332.375, 46332.4166666667, { isInitial: true }),
    ] }, master);
    expect(r.elapsed_response_hours).toBe(1);
    expect(r.response_done).toBe(true);
  });

  it('tsToMs membaca string DB sebagai UTC', () => {
    expect(tsToMs('2026-11-06 01:00:00')).toBe(Date.UTC(2026, 10, 6, 1));
  });
});

describe('percentile', () => {
  it('median dan P90 interpolasi linear', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9.1);
    expect(percentile([], 0.5)).toBeNull();
  });
});
