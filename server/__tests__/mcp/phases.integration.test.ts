import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categoryPhases, phaseActions, ticketPhaseLog, tickets, userLayanan } from '~/server/database/schema';
import { seedLayanan } from '~/server/services/layanan-seed';
import { seedSlaMaster } from '~/server/services/sla-master';
import {
  allowedActions, assertCan, can, clearPhaseCache, enterPhase, finalPhase, getPhases, initialPhase,
  initialPhaseLog, lastWorkPhase, nextPhase, pausePhase, phaseOf, requiredPending, rolesOf,
} from '~/server/services/phases';
import { LAYANAN_PRESETS } from '~/utils/phaseSpec';
import type { PhaseTicketRef } from '~/types';
import { DUTY, IT_A, IT_B, PM, REQ, OTHER_REQ, closeAll, seedTicket, seedUsers } from './helpers';

let cat: Record<string, string> = {};
const created: string[] = [];

// Tiket fixture di divisi `code`, fase ke-`index` (0-based menurut sort_order).
async function ticketAt(code: string, index: number, over: Partial<typeof tickets.$inferInsert> = {}): Promise<PhaseTicketRef> {
  const id = await seedTicket();
  created.push(id);
  const phase = (await getPhases(cat[code]!))[index]!;
  await db.update(tickets).set({ categoryId: cat[code]!, phaseId: phase.id, ...over }).where(eq(tickets.id, id));
  return { id, categoryId: cat[code]!, phaseId: phase.id, requestedBy: REQ.id, ticketType: over.ticketType ?? null };
}

const openLogs = (id: string) => db.select().from(ticketPhaseLog).where(and(eq(ticketPhaseLog.ticketId, id), isNull(ticketPhaseLog.leftAt)));
const allLogs = (id: string) => db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id)).orderBy(asc(ticketPhaseLog.enteredAt));

beforeAll(async () => {
  await seedUsers();
  cat = await seedLayanan();
  await seedSlaMaster();
  clearPhaseCache();
  await db.insert(userLayanan).values([
    { userId: IT_A.id, categoryId: cat.SW!, isAdmin: 1 },
    { userId: IT_A.id, categoryId: cat.SP!, isAdmin: 0 },
  ]).onDuplicateKeyUpdate({ set: { isAdmin: 1 } });
  await db.update(userLayanan).set({ isAdmin: 0 }).where(and(eq(userLayanan.userId, IT_A.id), eq(userLayanan.categoryId, cat.SP!)));
});

afterAll(async () => {
  await db.delete(ticketPhaseLog).where(inArray(ticketPhaseLog.ticketId, created));
  await db.delete(tickets).where(inArray(tickets.id, created));
  await db.delete(userLayanan).where(eq(userLayanan.userId, IT_A.id));
  await closeAll();
});

describe('susunan fase per divisi', () => {
  it('getPhases urut sort_order, aktif saja, dengan aksi', async () => {
    const sw = await getPhases(cat.SW!);
    expect(sw.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Ditriase', 'Dikerjakan', 'Menunggu Pemohon', 'Selesai']);
    expect(sw[2]!.actions.find(a => a.key === 'TRIAGE_FORM')).toEqual({ key: 'TRIAGE_FORM', roles: ['ADMIN'], required: true });
    const sp = await getPhases(cat.SP!);
    expect(sp.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Dikerjakan', 'Selesai']);
    const off = sw[1]!.id;
    try {
      await db.update(categoryPhases).set({ isActive: 0 }).where(eq(categoryPhases.id, off));
      clearPhaseCache();
      expect((await getPhases(cat.SW!)).map(p => p.name)).not.toContain('Diakui');
      expect((await nextPhase(sw[0]!.id))!.name).toBe('Ditriase');
    } finally {
      await db.update(categoryPhases).set({ isActive: 1 }).where(eq(categoryPhases.id, off));
      clearPhaseCache();
    }
    expect((await getPhases(cat.SW!)).map(p => p.name)).toContain('Diakui');
  });

  it('initial, final, nextPhase, pausePhase, lastWorkPhase per divisi', async () => {
    for (const p of LAYANAN_PRESETS) {
      const list = await getPhases(cat[p.code]!);
      expect((await initialPhase(cat[p.code]!)).id).toBe(list[0]!.id);
      expect((await finalPhase(cat[p.code]!)).id).toBe(list.at(-1)!.id);
      expect(await nextPhase(list[0]!.id)).toMatchObject({ id: list[1]!.id });
      expect(await nextPhase(list.at(-1)!.id)).toBeNull();
    }
    expect((await pausePhase(cat.SW!))!.name).toBe('Menunggu Pemohon');
    expect(await pausePhase(cat.SP!)).toBeNull();
    expect(await pausePhase(cat.PD!)).toBeNull();
    expect((await lastWorkPhase(cat.SW!)).name).toBe('Menunggu Pemohon');
    expect((await lastWorkPhase(cat.SP!)).name).toBe('Dikerjakan');
    expect((await lastWorkPhase(cat.PD!)).name).toBe('Dikerjakan');
  });

  it('phaseOf membaca tickets.phase_id; null bila kosong', async () => {
    const t = await ticketAt('SW', 3);
    expect((await phaseOf(t))!.name).toBe('Dikerjakan');
    expect(await phaseOf({ categoryId: null, phaseId: null })).toBeNull();
  });
});

describe('rolesOf', () => {
  it('PM = ADMIN + MEMBER di semua divisi', async () => {
    for (const code of ['SW', 'SP', 'PD']) {
      const t = await ticketAt(code, 0);
      expect(await rolesOf(PM, t)).toEqual(['ADMIN', 'MEMBER']);
    }
  });

  it('admin Software bukan admin Support; anggota biasa hanya MEMBER', async () => {
    const sw = await ticketAt('SW', 0);
    const sp = await ticketAt('SP', 0);
    expect(await rolesOf(IT_A, sw)).toEqual(['ADMIN', 'MEMBER']);
    expect(await rolesOf(IT_A, sp)).toEqual(['MEMBER']);
    expect(await rolesOf(IT_B, sw)).toEqual(['MEMBER']);
    expect(await rolesOf(DUTY, sw)).toEqual(['MEMBER']);
  });

  it('pemohon = REQUESTER saja; pemohon lain tanpa peran', async () => {
    const t = await ticketAt('SW', 4);
    expect(await rolesOf(REQ, t)).toEqual(['REQUESTER']);
    expect(await rolesOf(OTHER_REQ, t)).toEqual([]);
  });
});

describe('can / assertCan / allowedActions', () => {
  it('Baru: hanya ADMIN yang boleh ACKNOWLEDGE', async () => {
    const t = await ticketAt('SW', 0);
    expect(await can(PM, t, 'ACKNOWLEDGE')).toBe(true);
    expect(await can(IT_A, t, 'ACKNOWLEDGE')).toBe(true);
    expect(await can(IT_B, t, 'ACKNOWLEDGE')).toBe(false);
    expect(await can(REQ, t, 'ACKNOWLEDGE')).toBe(false);
    expect((await allowedActions(IT_B, t)).sort()).toEqual([].sort());
    expect((await allowedActions(PM, t)).sort()).toEqual(['ACKNOWLEDGE'].sort());
  });

  it('Dikerjakan Software: peran per aksi', async () => {
    const t = await ticketAt('SW', 3);
    expect((await allowedActions(IT_B, t)).sort()).toEqual(['CLAIM', 'ACCEPT', 'EXECUTION_FORM', 'DELEGATE', 'SEND_TO_REQUESTER'].sort());
    expect((await allowedActions(IT_A, t)).sort()).toEqual(['CLAIM', 'ASSIGN', 'ACCEPT', 'EXECUTION_FORM', 'DELEGATE', 'SEND_TO_REQUESTER', 'TRANSFER'].sort());
    expect((await allowedActions(REQ, t)).sort()).toEqual([].sort());
  });

  it('Menunggu Pemohon: REQUESTER_REVIEW hanya pemohon', async () => {
    const t = await ticketAt('SW', 4);
    expect((await allowedActions(REQ, t)).sort()).toEqual(['REQUESTER_REVIEW'].sort());
    expect(await can(PM, t, 'REQUESTER_REVIEW')).toBe(false);
    expect(await can(PM, t, 'FINISH')).toBe(true);
    expect(await can(IT_B, t, 'FINISH')).toBe(false);
  });

  it('assertCan: 403 bila peran tidak cocok, 409 bila aksi tidak aktif di fase, pesan menyebut aksi dan fase', async () => {
    const t = await ticketAt('SP', 1);
    await expect(assertCan(IT_B, t, 'ASSIGN')).rejects.toMatchObject({ statusCode: 403, statusMessage: expect.stringMatching(/ASSIGN.*Diakui/) });
    await expect(assertCan(PM, t, 'CLAIM')).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringMatching(/CLAIM.*Diakui/) });
    await expect(assertCan(PM, { ...t, phaseId: null }, 'ASSIGN')).rejects.toMatchObject({ statusCode: 409 });
    expect((await assertCan(PM, t, 'ASSIGN')).name).toBe('Diakui');
  });

  it('TRANSFER hanya ADMIN, di fase sesuai preset', async () => {
    const sw = await getPhases(cat.SW!);
    const withTransfer = sw.filter(p => p.actions.some(a => a.key === 'TRANSFER')).map(p => p.name);
    expect(withTransfer).toEqual(['Diakui', 'Ditriase', 'Dikerjakan', 'Menunggu Pemohon']);
    const t = await ticketAt('PD', 2);
    expect(await can(PM, t, 'TRANSFER')).toBe(true);
    expect(await can(IT_B, t, 'TRANSFER')).toBe(false);
  });
});

describe('enterPhase', () => {
  it('satu log terbuka, waktu monoton, tickets.phase_id ikut, outcome hanya bila diberikan', async () => {
    const id = await seedTicket();
    created.push(id);
    const list = await getPhases(cat.SW!);
    await db.delete(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
    await db.transaction(async (tx) => {
      const p = await initialPhaseLog(tx as any, id, cat.SW!, PM.id);
      await tx.update(tickets).set({ categoryId: cat.SW!, phaseId: p.id, ticketType: 'PERTANYAAN' }).where(eq(tickets.id, id));
    });
    expect(await openLogs(id)).toHaveLength(1);

    for (const p of list.slice(1)) {
      await db.transaction(async (tx) => { await enterPhase(tx as any, { id }, p.id, PM.id); });
      expect(await openLogs(id)).toHaveLength(1);
    }
    const logs = await allLogs(id);
    expect(logs.map(l => l.phaseId)).toEqual(list.map(p => p.id));
    logs.forEach((l, i) => {
      if (i > 0) expect(l.enteredAt).toBe(logs[i - 1]!.leftAt);
      if (l.leftAt) expect(l.leftAt >= l.enteredAt).toBe(true);
    });
    expect(logs.at(-1)!.leftAt).toBeNull();
    const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
    expect(t).toMatchObject({ phaseId: list.at(-1)!.id, outcome: null });

    await db.transaction(async (tx) => { await enterPhase(tx as any, { id }, list.at(-1)!.id, PM.id, { outcome: 'Ditutup' }); });
    expect((await db.select().from(tickets).where(eq(tickets.id, id)))[0]!.outcome).toBe('Ditutup');
    await db.transaction(async (tx) => { await enterPhase(tx as any, { id }, list.at(-2)!.id, PM.id); });
    expect((await db.select().from(tickets).where(eq(tickets.id, id)))[0]!.outcome).toBe('Ditutup');
    await db.transaction(async (tx) => { await enterPhase(tx as any, { id }, list.at(-2)!.id, PM.id, { outcome: null }); });
    expect((await db.select().from(tickets).where(eq(tickets.id, id)))[0]!.outcome).toBeNull();
    expect(await openLogs(id)).toHaveLength(1);
  });

  it('waktu masuk tidak mundur dari log terbuka yang bertanggal di masa depan', async () => {
    const id = await seedTicket();
    created.push(id);
    const [a, b] = await getPhases(cat.SP!);
    await db.delete(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
    await db.update(tickets).set({ categoryId: cat.SP!, phaseId: a!.id }).where(eq(tickets.id, id));
    await db.insert(ticketPhaseLog).values({ id: `TPL-FUT-${id}`, ticketId: id, phaseId: a!.id, enteredAt: '2037-01-01 00:00:00', leftAt: null, by: null });
    await db.transaction(async (tx) => { await enterPhase(tx as any, { id }, b!.id, null); });
    const logs = await allLogs(id);
    expect(logs.map(l => l.enteredAt)).toEqual(['2037-01-01 00:00:00', '2037-01-01 00:00:00']);
    expect(logs.find(l => l.id === `TPL-FUT-${id}`)!.leftAt).toBe('2037-01-01 00:00:00');
    expect(await openLogs(id)).toHaveLength(1);
  });
});

describe('requiredPending', () => {
  it('TRIAGE_FORM required di Ditriase Software: terpenuhi bila ticketType terisi', async () => {
    const ditriase = (await getPhases(cat.SW!))[2]!;
    const base: PhaseTicketRef = { id: 'x', categoryId: cat.SW!, phaseId: ditriase.id, requestedBy: REQ.id, ticketType: null };
    expect(requiredPending(base, ditriase)).toEqual(['TRIAGE_FORM']);
    expect(requiredPending({ ...base, ticketType: 'INSIDEN' }, ditriase)).toEqual([]);
    const diakui = (await getPhases(cat.SW!))[1]!;
    expect(requiredPending(base, diakui)).toEqual([]);
  });

  it('aksi required tanpa bukti yang dikenal dianggap belum terpenuhi', async () => {
    const [phase] = await getPhases(cat.SP!);
    const fake = { ...phase!, actions: [{ key: 'EXECUTION_FORM' as const, roles: ['MEMBER' as const], required: true }] };
    expect(requiredPending({ id: 'x', categoryId: cat.SP!, phaseId: phase!.id, requestedBy: REQ.id }, fake)).toEqual(['EXECUTION_FORM']);
  });
});

describe('seed fase tanpa kolom legacy', () => {
  it.each(['IT Programmer', 'Support IT', 'Pengadaan'])('%s memiliki fase dan log konsisten sejak insert', async category => {
    for (const name of ['Baru', 'Dikerjakan', 'Selesai']) {
      const id = await seedTicket({ category, phase: name });
      created.push(id);
      const [row] = await db.select().from(tickets).where(eq(tickets.id, id));
      expect((await phaseOf(row!))?.name).toBe(name);
      expect(row!.outcome).toBe(name === 'Selesai' ? 'Selesai' : null);
      expect(await openLogs(id)).toHaveLength(1);
      expect((await openLogs(id))[0]!.phaseId).toBe(row!.phaseId);
      const before = await allLogs(id);
      await seedLayanan();
      expect(await allLogs(id)).toEqual(before);
    }
  });
});

describe('seed TRANSFER ke DB lama', () => {
  const phaseIdsOf = async (categoryId: string) => (await db.select({ id: categoryPhases.id }).from(categoryPhases).where(eq(categoryPhases.categoryId, categoryId))).map(r => r.id);
  const transferRows = async (categoryId: string) =>
    db.select().from(phaseActions).where(and(inArray(phaseActions.phaseId, await phaseIdsOf(categoryId)), eq(phaseActions.actionKey, 'TRANSFER')));

  it('semua baris TRANSFER satu divisi dihapus: seed mengembalikannya sesuai preset; divisi lain tak berubah', async () => {
    const swBefore = await transferRows(cat.SW!);
    const sp = await transferRows(cat.SP!);
    expect(sp).toHaveLength(2);
    await db.delete(phaseActions).where(and(inArray(phaseActions.phaseId, await phaseIdsOf(cat.SP!)), eq(phaseActions.actionKey, 'TRANSFER')));
    expect(await transferRows(cat.SP!)).toHaveLength(0);
    await seedLayanan();
    const back = await transferRows(cat.SP!);
    expect(back.map(r => [r.phaseId, r.allowedRoles, r.required]).sort()).toEqual(sp.map(r => [r.phaseId, r.allowedRoles, r.required]).sort());
    expect(await transferRows(cat.SW!)).toEqual(swBefore);
  });

  it('hanya satu baris TRANSFER dihapus: tetap terhapus (pilihan admin)', async () => {
    const sw = await transferRows(cat.SW!);
    expect(sw).toHaveLength(4);
    const victim = sw[0]!;
    try {
      await db.delete(phaseActions).where(and(eq(phaseActions.phaseId, victim.phaseId), eq(phaseActions.actionKey, 'TRANSFER')));
      await seedLayanan();
      expect(await transferRows(cat.SW!)).toHaveLength(3);
    } finally {
      await db.insert(phaseActions).values(victim).onDuplicateKeyUpdate({ set: { required: victim.required } });
    }
    expect(await transferRows(cat.SW!)).toHaveLength(4);
  });
});
