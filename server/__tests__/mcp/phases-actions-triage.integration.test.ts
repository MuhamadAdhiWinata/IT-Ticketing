import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { auditLogs, notifications, phaseActions, ticketPhaseLog, tickets, userLayanan } from '~/server/database/schema';
import { loadRbac, seedRbac } from '~/server/services/rbac';
import { seedLayanan } from '~/server/services/layanan-seed';
import { clearPhaseCache, getPhases } from '~/server/services/phases';
import { newId } from '~/server/services/ticketing/common';
import { acknowledgeTicket, closeTicket, reviewTicket, startTriage, triageTicket, updateExecution } from '~/server/services/ticketing/triage';
import { moveTicketPhase, reopenTicket, runTicketAction } from '~/server/services/ticketing/workflow';
import { DUTY, IT_A, IT_B, PM, REQ, closeAll, seedTicket, seedUsers, detail } from './helpers';

// IT_B = admin divisi Software (bukan PM); IT_A = admin divisi Support; DUTY = anggota IT tanpa admin divisi.
let cat: Record<string, string> = {};
const created: string[] = [];

// Tiket di fase bernama `phaseName` divisi `code`, dengan satu log terbuka di fase itu.
async function at(code: string, phaseName: string, over: Partial<typeof tickets.$inferInsert> = {}) {
  const id = await seedTicket();
  created.push(id);
  const phase = (await getPhases(cat[code]!)).find(p => p.name === phaseName)!;
  await db.delete(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
  await db.update(tickets).set({ categoryId: cat[code]!, phaseId: phase.id, outcome: phase.isFinal ? 'Selesai' : null, ...over }).where(eq(tickets.id, id));
  await db.insert(ticketPhaseLog).values({ id: newId('TPL'), ticketId: id, phaseId: phase.id, enteredAt: '2026-10-01 08:00:00', leftAt: null, by: null });
  return id;
}

// Fase sekarang: nama fase dari phase_id, outcome, dan jumlah log terbuka (harus 1, di fase yang sama).
async function where(id: string) {
  const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
  const open = await db.select().from(ticketPhaseLog).where(and(eq(ticketPhaseLog.ticketId, id), isNull(ticketPhaseLog.leftAt)));
  expect(open.map(l => l.phaseId)).toEqual([t!.phaseId]);
  const phase = (await getPhases(t!.categoryId!)).find(p => p.id === t!.phaseId)!;
  return { phase: phase.name, outcome: t!.outcome, t: t! };
}

beforeAll(async () => {
  await seedUsers();
  await seedRbac();
  await loadRbac();
  cat = await seedLayanan();
  clearPhaseCache();
  await db.delete(userLayanan).where(inArray(userLayanan.userId, [IT_A.id, IT_B.id, DUTY.id]));
  await db.insert(userLayanan).values([
    { userId: IT_B.id, categoryId: cat.SW!, isAdmin: 1 },
    { userId: IT_A.id, categoryId: cat.SP!, isAdmin: 1 },
    { userId: DUTY.id, categoryId: cat.SW!, isAdmin: 0 },
  ]);
});

afterAll(async () => {
  await db.delete(userLayanan).where(inArray(userLayanan.userId, [IT_A.id, IT_B.id, DUTY.id]));
  await closeAll();
});

describe('Akui per divisi (ACKNOWLEDGE)', () => {
  it('admin divisi Software (bukan PM) berhasil; tiket maju ke Diakui', async () => {
    const id = await at('SW', 'Baru');
    await acknowledgeTicket(IT_B, { ticketId: id });
    const w = await where(id);
    expect(w.phase).toBe('Diakui');
    expect((await detail(id)).acknowledged_at).toBeTruthy();
    // Sudah keluar fase Baru: Akui lagi tidak tersedia.
    await expect(acknowledgeTicket(IT_B, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('admin Support pada tiket Software 403; anggota biasa 403; pemohon 403', async () => {
    const id = await at('SW', 'Baru');
    await expect(acknowledgeTicket(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await expect(acknowledgeTicket(DUTY, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await expect(acknowledgeTicket(REQ, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    expect((await where(id)).phase).toBe('Baru');
  });

  it('admin Support mengakui tiket Support', async () => {
    const id = await at('SP', 'Baru');
    await acknowledgeTicket(IT_A, { ticketId: id });
    expect((await where(id)).phase).toBe('Diakui');
  });
});

describe('Triase', () => {
  it('Software: Mulai Triase Diakui -> Ditriase, simpan triase tidak memindahkan lagi', async () => {
    const id = await at('SW', 'Diakui');
    await startTriage(IT_B, { ticketId: id });
    expect((await where(id)).phase).toBe('Ditriase');
    await triageTicket(IT_B, { ticketId: id, ticket_type: 'PERTANYAAN' });
    const w = await where(id);
    expect([w.phase, w.t.ticketType]).toEqual(['Ditriase', 'PERTANYAAN']);
  });

  it('di divisi Support (tanpa TRIAGE_FORM) 409', async () => {
    const id = await at('SP', 'Diakui');
    await expect(startTriage(PM, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
    await expect(triageTicket(PM, { ticketId: id, ticket_type: 'PERTANYAAN' })).rejects.toMatchObject({ statusCode: 409 });
    expect((await where(id)).phase).toBe('Diakui');
  });
});

describe('TRANSFER', () => {
  it('required memakai triase terbaru di transaksi; kegagalan tidak mengubah tiket/log/audit', async () => {
    const id = await at('SW', 'Ditriase', { ticketType: null });
    const before = await snapshot(id);
    await expect(triageTicket(PM, { ticketId: id, transfer_target: 'IT_SUPPORT' })).rejects.toMatchObject({ statusCode: 409 });
    expect(await snapshot(id)).toEqual(before);
    await triageTicket(PM, { ticketId: id, ticket_type: 'PERTANYAAN', transfer_target: 'IT_SUPPORT' });
    expect((await where(id)).outcome).toBe('Dialihkan');
  });
  it('Support Dikerjakan -> fase final, outcome Dialihkan; anggota 403', async () => {
    const id = await at('SP', 'Dikerjakan');
    await expect(triageTicket(DUTY, { ticketId: id, transfer_target: 'IT_SUPPORT' })).rejects.toMatchObject({ statusCode: 403 });
    await triageTicket(IT_A, { ticketId: id, transfer_target: 'IT_SUPPORT' });
    const w = await where(id);
    expect([w.phase, w.outcome, w.t.transferTarget]).toEqual(['Selesai', 'Dialihkan', 'IT_SUPPORT']);
  });

  it('Duplikat wajib duplicate_of', async () => {
    const orig = await at('SP', 'Dikerjakan');
    const id = await at('SP', 'Diakui');
    await expect(triageTicket(PM, { ticketId: id, transfer_target: 'DUPLIKAT' })).rejects.toMatchObject({ statusCode: 400 });
    await triageTicket(PM, { ticketId: id, transfer_target: 'DUPLIKAT', duplicate_of: orig });
    const w = await where(id);
    expect([w.phase, w.outcome, w.t.referencedTicketId]).toEqual(['Selesai', 'Dialihkan', orig]);
  });
});

async function snapshot(id: string) {
  return {
    tickets: await db.select().from(tickets).where(eq(tickets.id, id)),
    phases: await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id)),
    audit: await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id)),
    notifications: await db.select().from(notifications).where(eq(notifications.ticketId, id)),
  };
}

it('required tanpa bukti menahan semua jalur maju; rollback tetap boleh', async () => {
  for (const [code, name] of [['SW', 'Baru'], ['SW', 'Diakui'], ['SW', 'Dikerjakan'], ['SW', 'Menunggu Pemohon'], ['SP', 'Dikerjakan']]) {
    const phases = await getPhases(cat[code!]!);
    const phase = phases.find(p => p.name === name)!;
    const action = phase.actions[0]!;
    const key = and(eq(phaseActions.phaseId, phase.id), eq(phaseActions.actionKey, action.key));
    await db.update(phaseActions).set({ required: 1 }).where(key);
    clearPhaseCache();
    try {
      const id = await at(code!, name!, { ticketType: null, solutionType: 'PANDUAN', resolutionSummary: 'ok', verifiedAt: '2026-10-01 09:00:00' });
      const before = await snapshot(id);
      const next = phases.find(p => p.sortOrder > phase.sortOrder)!;
      const calls: (() => Promise<unknown>)[] = [
        () => moveTicketPhase(PM, { ticketId: id, to: next.id }),
        () => runTicketAction(PM, { ticketId: id, fromPhase: before.tickets[0]!.phaseId!, action: next.isFinal ? 'FINISH' : 'NEXT_PHASE' }),
      ];
      if (name === 'Baru') calls.push(() => acknowledgeTicket(PM, { ticketId: id }));
      if (name === 'Diakui') calls.push(() => startTriage(PM, { ticketId: id }));
      if (phase.actions.some(a => a.key === 'TRANSFER')) calls.push(() => triageTicket(PM, { ticketId: id, transfer_target: 'IT_SUPPORT' }));
      if (name === 'Dikerjakan') calls.push(() => updateExecution(PM, { ticketId: id, ...(code === 'SW' ? { waiting: true } : { finish: true }) }));
      if (name === 'Menunggu Pemohon') calls.push(() => reviewTicket(PM, { ticketId: id, action: 'finish' }));
      for (const call of calls) {
        await expect(call()).rejects.toMatchObject({ statusCode: 409 });
        expect(await snapshot(id)).toEqual(before);
      }
      if (name === 'Menunggu Pemohon') {
        await db.update(tickets).set({ verifiedAt: null, reviewStartedAt: '2026-10-01 09:00:00' }).where(eq(tickets.id, id));
        await reviewTicket(REQ, { ticketId: id, action: 'reject', reason: 'belum sesuai' });
        expect((await where(id)).phase).toBe('Dikerjakan');
      }
    } finally {
      await db.update(phaseActions).set({ required: action.required ? 1 : 0 }).where(key);
      clearPhaseCache();
    }
  }
});

it.each(['pass', 'skip'] as const)('REOPEN setelah %s mengawali siklus pengecekan baru', async mode => {
  const id = await at('SW', 'Dikerjakan', { assignedTo: IT_A.id });
  await updateExecution(PM, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'ok', waiting: true });
  if (mode === 'pass') {
    await reviewTicket(REQ, { ticketId: id, action: 'start' });
    await reviewTicket(REQ, { ticketId: id, action: 'pass' });
  } else await reviewTicket(PM, { ticketId: id, action: 'skip', reason: 'cuti' });
  await reviewTicket(PM, { ticketId: id, action: 'finish', outcome: 'DITUTUP' });
  await reopenTicket(PM, { ticketId: id });
  const w = await where(id);
  expect(w.phase).toBe('Menunggu Pemohon');
   expect(w.t).toMatchObject({ outcome: null, closedAt: null, reopenCount: 1,
     reviewStartedAt: null, reviewStartedBy: null, verifiedAt: null, verifiedBy: null, reviewSkipped: 0 });
   expect((await detail(id)).waiting_started_at).toBeTruthy();
  await expect(reviewTicket(PM, { ticketId: id, action: 'finish' })).rejects.toMatchObject({ statusCode: 409 });
  await reviewTicket(REQ, { ticketId: id, action: 'start' });
  await reviewTicket(REQ, { ticketId: id, action: 'pass' });
  await reviewTicket(PM, { ticketId: id, action: 'finish' });
  expect((await where(id)).outcome).toBe('Selesai');
});

describe('Eksekusi dan selesai', () => {
  it('waiting:true di Support 409 (tidak ada SEND_TO_REQUESTER / fase penjeda)', async () => {
    const id = await at('SP', 'Dikerjakan', { assignedTo: IT_B.id });
    await expect(updateExecution(IT_B, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'x', waiting: true }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect((await where(id)).phase).toBe('Dikerjakan');
  });

  it('FINISH di Support Dikerjakan -> Selesai (anggota boleh), lalu Tutup Tiket oleh admin -> Ditutup', async () => {
    const id = await at('SP', 'Dikerjakan', { assignedTo: IT_B.id });
    await updateExecution(IT_B, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'printer diganti', finish: true });
    let w = await where(id);
    expect([w.phase, w.outcome, w.t.resolutionSummary]).toEqual(['Selesai', 'Selesai', 'printer diganti']);
    expect((await detail(id)).completed_at).toBeTruthy();

    await expect(closeTicket(IT_B, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await closeTicket(IT_A, { ticketId: id });
    w = await where(id);
    expect([w.phase, w.outcome]).toEqual(['Selesai', 'Ditutup']);
    expect(w.t.closedAt).toBeTruthy();
  });

  it('FINISH dari fase kerja Software 409 (harus lewat pengecekan pemohon); Tutup di fase non-final 409', async () => {
    const id = await at('SW', 'Dikerjakan', { assignedTo: IT_A.id });
    await expect(updateExecution(PM, { ticketId: id, finish: true })).rejects.toMatchObject({ statusCode: 409 });
    await expect(closeTicket(PM, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('Pengecekan pemohon (Software)', () => {
  it('kirim ke pemohon -> Menunggu Pemohon; tolak -> kembali ke Dikerjakan; lewati + selesaikan -> Selesai', async () => {
    const id = await at('SW', 'Dikerjakan', { assignedTo: IT_A.id });
    await updateExecution(IT_A, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'ok', waiting: true });
    expect((await where(id)).phase).toBe('Menunggu Pemohon');

    await reviewTicket(REQ, { ticketId: id, action: 'start' });
    expect((await where(id)).phase).toBe('Menunggu Pemohon');
    await reviewTicket(REQ, { ticketId: id, action: 'reject', reason: 'belum jalan' });
    expect((await where(id)).phase).toBe('Dikerjakan');

    await updateExecution(IT_A, { ticketId: id, waiting: true });
    await reviewTicket(PM, { ticketId: id, action: 'skip', reason: 'pemohon cuti' });
    expect((await where(id)).phase).toBe('Menunggu Pemohon');
    await reviewTicket(PM, { ticketId: id, action: 'finish', outcome: 'SELESAI' });
    const w = await where(id);
    expect([w.phase, w.outcome]).toEqual(['Selesai', 'Selesai']);

    const logs = await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
    // Dikerjakan, Menunggu Pemohon, Dikerjakan, Menunggu Pemohon, Selesai.
    expect(logs).toHaveLength(5);
  });
});
