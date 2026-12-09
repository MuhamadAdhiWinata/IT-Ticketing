import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, count, eq, inArray } from 'drizzle-orm';
import * as h3 from 'h3';
import { db } from '~/server/database/client';
import { categories, categoryPhases, phaseActions, slaTargets, ticketPhaseLog, tickets } from '~/server/database/schema';
import { seedPhaseHistory, seedLayanan } from '~/server/services/layanan-seed';
import { seedSlaMaster } from '~/server/services/sla-master';
import { ACTION_KEYS, ACTION_ROLES, LAYANAN_PRESETS, presetPhaseId, validatePhaseLayout } from '~/utils/phaseSpec';
import { DEFAULT_SLA_TARGETS } from '~/utils/slaCalc';
import type { ActionKey } from '~/types';
import { ADMIN, closeAll, seedTicket, seedUsers } from './mcp/helpers';

const preset = (code: string) => LAYANAN_PRESETS.find(p => p.code === code)!;
const actionsOf = (code: string, phase: string) => preset(code).phases.find(p => p.name === phase)!.actions.map(a => a.key);
const CODES = LAYANAN_PRESETS.map(p => p.code);
const flag = (v?: boolean) => (v ? 1 : 0);

describe('preset Divisi Layanan', () => {
  it('nama dan urutan fase preset', () => {
    expect(preset('SW').phases.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Ditriase', 'Dikerjakan', 'Menunggu Pemohon', 'Selesai']);
    expect(preset('SP').phases.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Dikerjakan', 'Selesai']);
    expect(preset('PD').phases.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Dikerjakan', 'Selesai']);
  });

  it('susunan sah, aksi dari katalog tanpa duplikat, peran dari katalog', () => {
    for (const p of LAYANAN_PRESETS) {
      expect(validatePhaseLayout(p.phases)).toBeNull();
      for (const ph of p.phases) {
        const keys = ph.actions.map(a => a.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const a of ph.actions) {
          expect(ACTION_KEYS).toContain(a.key);
          expect(a.roles.length).toBeGreaterThan(0);
          for (const r of a.roles) expect(ACTION_ROLES).toContain(r);
        }
      }
    }
  });

  it('aksi per fase sesuai tabel rencana', () => {
    expect(actionsOf('SW', 'Baru')).toEqual(['ACKNOWLEDGE']);
    expect(actionsOf('SW', 'Diakui')).toEqual(['TRIAGE_FORM', 'TRANSFER']);
    expect(actionsOf('SW', 'Ditriase')).toEqual(['TRIAGE_FORM', 'DUTY_CONFIRM', 'TRANSFER']);
    expect(actionsOf('SW', 'Dikerjakan')).toEqual(['CLAIM', 'ASSIGN', 'ACCEPT', 'EXECUTION_FORM', 'DELEGATE', 'SEND_TO_REQUESTER', 'TRANSFER']);
    expect(actionsOf('SW', 'Menunggu Pemohon')).toEqual(['REQUESTER_REVIEW', 'FINISH', 'TRANSFER']);
    expect(actionsOf('SW', 'Selesai')).toEqual(['FINISH', 'REOPEN']);
    for (const code of ['SP', 'PD']) {
      expect(actionsOf(code, 'Baru')).toEqual(['ACKNOWLEDGE']);
      expect(actionsOf(code, 'Diakui')).toEqual(['ASSIGN', 'TRANSFER']);
      expect(actionsOf(code, 'Selesai')).toEqual(['FINISH', 'REOPEN']);
    }
    expect(actionsOf('SP', 'Dikerjakan')).toEqual(['CLAIM', 'ASSIGN', 'EXECUTION_FORM', 'DELEGATE', 'FINISH', 'TRANSFER']);
    expect(actionsOf('PD', 'Dikerjakan')).toEqual(['CLAIM', 'ASSIGN', 'EXECUTION_FORM', 'FINISH', 'TRANSFER']);
  });

  it('REQUESTER_REVIEW hanya untuk pemohon; hanya TRIAGE_FORM di Ditriase Software yang required', () => {
    const review = preset('SW').phases.find(p => p.name === 'Menunggu Pemohon')!.actions.find(a => a.key === 'REQUESTER_REVIEW')!;
    expect(review.roles).toEqual(['REQUESTER']);
    const required = LAYANAN_PRESETS.flatMap(p => p.phases.flatMap(ph => ph.actions.filter(a => a.required).map(a => `${p.code}/${ph.name}/${a.key}`)));
    expect(required).toEqual(['SW/Ditriase/TRIAGE_FORM']);
  });

  it('hanya Software memiliki fase yang menjeda SLA; prefix sesuai rencana', () => {
    expect(LAYANAN_PRESETS.map(p => p.phases.filter(x => x.pausesSla).map(x => x.name))).toEqual([['Menunggu Pemohon'], [], []]);
    expect(LAYANAN_PRESETS.map(p => p.prefix)).toEqual(['TIKSW', 'TIKSP', 'TIKPD']);
  });
});

describe('katalog aksi', () => {
  // Record<ActionKey, true> gagal kompilasi bila union punya anggota yang belum tercantum atau berlebih.
  const union: Record<ActionKey, true> = {
    ACKNOWLEDGE: true, TRIAGE_FORM: true, DUTY_CONFIRM: true, CLAIM: true, ASSIGN: true, ACCEPT: true,
    EXECUTION_FORM: true, DELEGATE: true, SEND_TO_REQUESTER: true, REQUESTER_REVIEW: true, FINISH: true, REOPEN: true, TRANSFER: true,
  };

  it('13 kunci, sama dengan union, dan semuanya terpakai di preset', () => {
    expect(ACTION_KEYS).toHaveLength(13);
    expect([...ACTION_KEYS].sort()).toEqual(Object.keys(union).sort());
    const used = new Set(LAYANAN_PRESETS.flatMap(p => p.phases.flatMap(ph => ph.actions.map(a => a.key))));
    expect([...used].sort()).toEqual([...ACTION_KEYS].sort());
  });
});

describe('validatePhaseLayout', () => {
  const I = { isInitial: true }, F = { isFinal: true };
  it('valid', () => expect(validatePhaseLayout([I, {}, F])).toBeNull());
  it('kosong', () => expect(validatePhaseLayout([])).not.toBeNull());
  it('dua final', () => expect(validatePhaseLayout([I, F, F])).not.toBeNull());
  it('satu fase awal sekaligus akhir', () => expect(validatePhaseLayout([{ isInitial: true, isFinal: true }, {}, F])).not.toBeNull());
  it('initial bukan pertama', () => expect(validatePhaseLayout([{}, I, F])).not.toBeNull());
  it('tanpa fase di antara', () => expect(validatePhaseLayout([I, F])).not.toBeNull());
});

describe('pembangun log fase', () => {
  const T = (h: number) => `2026-11-01 ${String(8 + h).padStart(2, '0')}:00:00`;
  it.each(LAYANAN_PRESETS)('$code: setiap fase akhir seed punya satu log terbuka dan interval berurutan', p => {
    for (let end = 0; end < p.phases.length; end++) {
      const visits: [string, string][] = p.phases.slice(0, end + 1).map((ph, i) => [ph.name, T(i)]);
      const h = seedPhaseHistory(`${p.code}-${end}`, p.name, visits);
      expect(h.categoryId).toBe(p.id);
      expect(h.phaseId).toBe(presetPhaseId(p, end));
      expect(h.logs.filter(l => !l.leftAt)).toHaveLength(1);
      h.logs.forEach((l, i) => expect(l.leftAt).toBe(h.logs[i + 1]?.enteredAt ?? null));
      expect(new Set(h.logs.map(l => l.id)).size).toBe(h.logs.length);
    }
  });
  it('kunjungan ulang dan waktu mundur dipertahankan tanpa durasi negatif', () => {
    const h = seedPhaseHistory('ulang', preset('SW').name, [['Baru', T(0)], ['Diakui', T(2)], ['Dikerjakan', T(1)], ['Menunggu Pemohon', T(4)], ['Dikerjakan', T(5)], ['Selesai', T(6)]]);
    expect(h.logs.map(l => l.enteredAt)).toEqual([T(0), T(2), T(2), T(4), T(5), T(6)]);
    expect(h.logs[2]!.phaseId).toBe(h.logs[4]!.phaseId);
    expect(h.logs.at(-1)!.leftAt).toBeNull();
  });
  it('menolak kategori atau fase tidak dikenal dan riwayat kosong', () => {
    expect(() => seedPhaseHistory('x', 'asing', [['Baru', T(0)]])).toThrow();
    expect(() => seedPhaseHistory('x', preset('SP').name, [['Ditriase', T(0)]])).toThrow();
    expect(() => seedPhaseHistory('x', preset('SW').name, [])).toThrow();
  });
});

describe('seed Divisi Layanan (DB test)', () => {
  let savedLogs: (typeof ticketPhaseLog.$inferSelect)[] = [];
  let savedTickets: (typeof tickets.$inferSelect)[] = [];
  beforeAll(async () => {
    const phaseIds = db.select({ id: categoryPhases.id }).from(categoryPhases).where(eq(categoryPhases.categoryId, preset('PD').id));
    savedLogs = await db.select().from(ticketPhaseLog).where(inArray(ticketPhaseLog.phaseId, phaseIds));
    savedTickets = await db.select().from(tickets).where(eq(tickets.categoryId, preset('PD').id));
    await db.delete(ticketPhaseLog).where(inArray(ticketPhaseLog.phaseId, phaseIds));
    await db.update(tickets).set({ categoryId: null, phaseId: null }).where(eq(tickets.categoryId, preset('PD').id));
  });
  const totalPhases = LAYANAN_PRESETS.reduce((n, p) => n + p.phases.length, 0);
  const totalActions = LAYANAN_PRESETS.reduce((n, p) => n + p.phases.reduce((m, ph) => m + ph.actions.length, 0), 0);
  const row = async (code: string) => (await db.select().from(categories).where(eq(categories.code, code)))[0]!;
  const counts = async () => {
    const ids = (await db.select({ id: categories.id }).from(categories).where(inArray(categories.code, CODES))).map(r => r.id);
    const phaseIds = (await db.select({ id: categoryPhases.id }).from(categoryPhases).where(inArray(categoryPhases.categoryId, ids))).map(r => r.id);
    return {
      cats: ids.length,
      phases: phaseIds.length,
      actions: (await db.select({ n: count() }).from(phaseActions).where(inArray(phaseActions.phaseId, phaseIds)))[0]!.n,
      sla: (await db.select({ n: count() }).from(slaTargets).where(inArray(slaTargets.categoryId, ids)))[0]!.n,
    };
  };
  const cleanFixtures = async () => {
    await db.delete(categories).where(inArray(categories.id, ['FX-PD', 'FX-OTHER']));
    await seedLayanan();
    await seedSlaMaster();
  };

  afterAll(async () => {
    await cleanFixtures();
    for (const t of savedTickets) await db.update(tickets).set({ categoryId: t.categoryId, phaseId: t.phaseId }).where(eq(tickets.id, t.id));
    if (savedLogs.length) await db.insert(ticketPhaseLog).values(savedLogs);
    await closeAll();
  });

  it('idempoten: dua kali (juga bersamaan) tidak menambah baris; jumlah sama dengan preset', async () => {
    await seedLayanan();
    await seedSlaMaster();
    const first = await counts();
    expect(first).toEqual({ cats: LAYANAN_PRESETS.length, phases: totalPhases, actions: totalActions, sla: DEFAULT_SLA_TARGETS.length * LAYANAN_PRESETS.length });
    await seedLayanan();
    await seedSlaMaster();
    await Promise.all([seedLayanan(), seedLayanan()]);
    expect(await counts()).toEqual(first);
  });

  it('isi tabel sama dengan preset: kategori, fase, aksi (peran dan required)', async () => {
    await seedLayanan();
    for (const p of LAYANAN_PRESETS) {
      const c = await row(p.code);
      expect(c).toMatchObject({
        code: p.code, prefix: p.prefix, itemLabel: p.itemLabel, sortOrder: p.sortOrder,
        requireLocation: flag(p.requireLocation), allowGuest: flag(p.allowGuest),
      });
      const phases = await db.select().from(categoryPhases).where(eq(categoryPhases.categoryId, c.id)).orderBy(categoryPhases.sortOrder);
      expect(phases.map(x => ({ name: x.name, sortOrder: x.sortOrder, isInitial: x.isInitial, isFinal: x.isFinal, pausesSla: x.pausesSla }))).toEqual(
        p.phases.map((ph, i) => ({ name: ph.name, sortOrder: i + 1, isInitial: flag(ph.isInitial), isFinal: flag(ph.isFinal), pausesSla: flag(ph.pausesSla) })),
      );
      for (const [i, ph] of p.phases.entries()) {
        const phase = phases[i]!;
        const actions = await db.select().from(phaseActions).where(eq(phaseActions.phaseId, phase.id));
        const norm = (xs: { key: string; roles: string[]; required: number }[]) => xs.sort((a, b) => a.key.localeCompare(b.key));
        expect(norm(actions.map(a => ({ key: a.actionKey, roles: a.allowedRoles, required: a.required })))).toEqual(
          norm(ph.actions.map(a => ({ key: a.key, roles: a.roles, required: flag(a.required) }))),
        );
      }
    }
  });

  it('tidak menimpa perubahan admin saat dijalankan ulang', async () => {
    await seedLayanan();
    const sp = await row('SP');
    const sw = await row('SW');
    const phaseId = presetPhaseId(preset('SW'), 1);
    const [orig] = await db.select().from(slaTargets).where(and(eq(slaTargets.categoryId, sw.id), eq(slaTargets.priorityId, 'P1')));
    const before = await counts();
    try {
      await db.update(categories).set({ name: 'Support Kustom', prefix: 'ZZ' }).where(eq(categories.id, sp.id));
      await db.update(slaTargets).set({ responseHours: 77, resolutionHours: 88 }).where(and(eq(slaTargets.categoryId, sw.id), eq(slaTargets.priorityId, 'P1')));
      await db.update(categoryPhases).set({ name: 'Diakui Kustom' }).where(eq(categoryPhases.id, phaseId));
      await db.delete(phaseActions).where(and(eq(phaseActions.phaseId, presetPhaseId(preset('SP'), 1)), eq(phaseActions.actionKey, 'ASSIGN')));

      await seedLayanan();
      await seedSlaMaster();

      expect(await row('SP')).toMatchObject({ id: sp.id, name: 'Support Kustom', prefix: 'ZZ' });
      const [sla] = await db.select().from(slaTargets).where(and(eq(slaTargets.categoryId, sw.id), eq(slaTargets.priorityId, 'P1')));
      expect(sla).toMatchObject({ responseHours: 77, resolutionHours: 88 });
      expect((await db.select().from(categoryPhases).where(eq(categoryPhases.id, phaseId)))[0]!.name).toBe('Diakui Kustom');
      expect(await db.select().from(phaseActions).where(and(eq(phaseActions.phaseId, presetPhaseId(preset('SP'), 1)), eq(phaseActions.actionKey, 'ASSIGN')))).toHaveLength(0);
      expect((await counts()).phases).toBe(before.phases);
    } finally {
      await db.update(categories).set({ name: sp.name, prefix: sp.prefix }).where(eq(categories.id, sp.id));
      await db.update(slaTargets).set({ responseHours: orig!.responseHours, resolutionHours: orig!.resolutionHours }).where(and(eq(slaTargets.categoryId, sw.id), eq(slaTargets.priorityId, 'P1')));
      await db.update(categoryPhases).set({ name: 'Diakui' }).where(eq(categoryPhases.id, phaseId));
      await db.insert(phaseActions).values({ phaseId: presetPhaseId(preset('SP'), 1), actionKey: 'ASSIGN', required: 0, allowedRoles: ['ADMIN'] }).onDuplicateKeyUpdate({ set: { required: 0 } });
    }
  });

  it('baris lama dengan nama preset (code kosong) dipakai dengan id aslinya', async () => {
    await db.delete(categories).where(inArray(categories.id, [preset('PD').id, 'FX-PD']));
    await db.insert(categories).values({ id: 'FX-PD', name: 'Pengadaan' });
    const ids = await seedLayanan();
    expect(ids.PD).toBe('FX-PD');
    expect(await db.select().from(categories).where(eq(categories.id, preset('PD').id))).toHaveLength(0);
    expect((await db.select().from(categories).where(eq(categories.id, 'FX-PD')))[0]).toMatchObject({ code: 'PD', name: 'Pengadaan' });
    expect(await db.select().from(categoryPhases).where(eq(categoryPhases.categoryId, 'FX-PD'))).toHaveLength(preset('PD').phases.length);
    await cleanFixtures();
  });

  it('id atau nama preset dipegang divisi ber-code lain: dilewati dengan log, tanpa menimpa atau melempar', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await db.delete(categories).where(eq(categories.id, preset('PD').id));
      await db.insert(categories).values({ id: preset('PD').id, name: 'Divisi Lain', code: 'ZZ' });
      let ids = await seedLayanan();
      expect(ids.PD).toBeUndefined();
      expect(ids.SW).toBeDefined();
      expect(warn).toHaveBeenCalled();
      expect((await db.select().from(categories).where(eq(categories.id, preset('PD').id)))[0]).toMatchObject({ name: 'Divisi Lain', code: 'ZZ' });
      expect(await db.select().from(categoryPhases).where(eq(categoryPhases.categoryId, preset('PD').id))).toHaveLength(0);

      await db.delete(categories).where(eq(categories.id, preset('PD').id));
      await db.insert(categories).values({ id: 'FX-OTHER', name: 'Pengadaan', code: 'ZZ' });
      ids = await seedLayanan();
      expect(ids.PD).toBeUndefined();
      expect((await db.select().from(categories).where(eq(categories.id, 'FX-OTHER')))[0]).toMatchObject({ name: 'Pengadaan', code: 'ZZ' });
    } finally {
      warn.mockRestore();
      await db.delete(categories).where(inArray(categories.id, [preset('PD').id, 'FX-OTHER']));
      await cleanFixtures();
    }
  });
});

describe('hapus tiket dengan ticket_phase_log (jalur DELETE /api/tickets/:id)', () => {
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (f: unknown) => f);
    vi.stubGlobal('getRouterParam', h3.getRouterParam);
    vi.stubGlobal('createError', h3.createError);
    vi.stubGlobal('readBody', h3.readBody);
    await seedUsers();
    await seedLayanan();
  });
  afterAll(async () => { vi.unstubAllGlobals(); await closeAll(); });

  it('menghapus baris log fase lebih dulu sehingga FK tidak menolak', async () => {
    const id = await seedTicket();
    const phaseId = presetPhaseId(preset('SP'), 0);
    await db.insert(ticketPhaseLog).values({ id: `TPL-DEL-${id}`, ticketId: id, phaseId, enteredAt: '2026-10-01 08:00:00', leftAt: null, by: null });
    const handler = (await import('~/server/api/tickets/[id]/index')).default as unknown as (e: unknown) => Promise<{ data: { deleted: boolean } }>;
    const res = await handler({ method: 'DELETE', context: { params: { id }, user: { id: ADMIN.id, role: ADMIN.role } } });
    expect(res.data.deleted).toBe(true);
    expect(await db.select().from(tickets).where(eq(tickets.id, id))).toHaveLength(0);
    expect(await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id))).toHaveLength(0);
  });
});
