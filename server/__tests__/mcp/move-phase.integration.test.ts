import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { auditLogs, categoryPhases, tickets, ticketPhaseLog, userLayanan } from '~/server/database/schema';
import { loadRbac, seedRbac } from '~/server/services/rbac';
import { moveTicketPhase, reopenTicket, runTicketAction } from '~/server/services/ticketing/workflow';
import { addActivity, logWorkTime } from '~/server/services/ticketing/activities';
import { addAttachments } from '~/server/services/ticketing/attachments';
import { addComment, addInternalNote } from '~/server/services/ticketing/discussion';
import { assignTicket } from '~/server/services/ticketing/assignment';
import { getAllowedActions } from '~/server/services/ticketing/permissions';
import { getTicketDetail, searchTickets } from '~/server/services/ticketing/queries';
import { clearPhaseCache, getPhases, phaseOf } from '~/server/services/phases';
import { IT_A, IT_B, PM, REQ, closeAll, seedTicket, seedUsers } from './helpers';

beforeAll(async () => { await seedUsers(); await seedRbac(); await loadRbac(); });
afterAll(closeAll);

it('FINISH final menutup tanpa mengganti Dialihkan; pengembalian delegasi tanpa delegasi ditolak', async () => {
  const id = await seedTicket({ phase: 'Selesai' });
  await db.update(tickets).set({ outcome: 'Dialihkan', transferTarget: 'IT_SUPPORT' }).where(eq(tickets.id, id));
  const logs = await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
  await runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'FINISH' });
  const [closed] = await db.select().from(tickets).where(eq(tickets.id, id));
  expect(closed).toMatchObject({ outcome: 'Dialihkan', transferTarget: 'IT_SUPPORT' });
  expect(closed!.closedAt).toBeTruthy();
  expect(await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id))).toEqual(logs);
  const working = await seedTicket({ phase: 'Dikerjakan' });
  await expect(runTicketAction(IT_A, { ticketId: working, fromPhase: (await row(working)).phaseId!, action: 'RETURN_DELEGATION' })).rejects.toMatchObject({ statusCode: 409 });
});
const row = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;
const phase = async (id: string) => (await phaseOf(await row(id)))!;
async function consistent(id: string) {
  const t = await row(id);
  const open = await db.select().from(ticketPhaseLog).where(and(eq(ticketPhaseLog.ticketId, id), isNull(ticketPhaseLog.leftAt)));
  expect(open.map(l => l.phaseId)).toEqual([t.phaseId]);
}

describe('fase dinamis workflow', () => {
  it('nama fase bebas, tujuan ID dan activity default mengikuti DB', async () => {
    const id = await seedTicket({ category: 'Pengadaan', phase: 'Diakui' });
    const current = await phase(id);
    const work = (await getPhases(current.categoryId)).find(p => p.actions.some(a => a.key === 'EXECUTION_FORM'))!;
    await db.update(categoryPhases).set({ name: 'Pengadaan Barang' }).where(eq(categoryPhases.id, work.id));
    clearPhaseCache();
    try {
      await moveTicketPhase(IT_A, { ticketId: id, to: work.id });
      expect((await phase(id)).name).toBe('Pengadaan Barang');
      expect((await addActivity(IT_A, { ticketId: id, description: 'Pesanan diperiksa' })).activity.stageKey).toBe('Pengadaan Barang');
      await consistent(id);
    } finally {
      await db.update(categoryPhases).set({ name: work.name }).where(eq(categoryPhases.id, work.id));
      clearPhaseCache();
    }
  });
  it('maju satu fase; worker tidak boleh ACKNOWLEDGE; required menahan keluar triase', async () => {
    const id = await seedTicket({ category: 'IT Programmer', phase: 'Baru' });
    await expect(moveTicketPhase(IT_A, { ticketId: id, to: 'Diakui' })).rejects.toMatchObject({ statusCode: 403 });
    await moveTicketPhase(PM, { ticketId: id, to: 'Diakui' });
    await expect(moveTicketPhase(IT_A, { ticketId: id, to: 'Dikerjakan' })).rejects.toMatchObject({ statusCode: 409 });
    await moveTicketPhase(IT_A, { ticketId: id, to: 'Ditriase' });
    await expect(moveTicketPhase(IT_A, { ticketId: id, to: 'Dikerjakan' })).rejects.toMatchObject({ statusCode: 409 });
    await db.update(tickets).set({ ticketType: 'PERTANYAAN' }).where(eq(tickets.id, id));
    await moveTicketPhase(IT_A, { ticketId: id, to: 'Dikerjakan' });
    await expect(moveTicketPhase(PM, { ticketId: id, to: 'Ditriase' })).rejects.toMatchObject({ statusCode: 409 });
    await expect(moveTicketPhase(REQ, { ticketId: id, to: 'Menunggu Pemohon' })).rejects.toMatchObject({ statusCode: 403 });
    expect((await phase(id)).name).toBe('Dikerjakan');
    await consistent(id);
    const logs = await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
    expect(logs).toHaveLength(4);
    expect(logs.filter(l => l.leftAt).every(l => l.leftAt! >= l.enteredAt)).toBe(true);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id))).toHaveLength(3);
  });

  it('pengecekan Software tetap butuh solusi dan keputusan FINISH admin', async () => {
    const id = await seedTicket({ category: 'IT Programmer' });
    await expect(moveTicketPhase(IT_A, { ticketId: id, to: 'Menunggu Pemohon' })).rejects.toMatchObject({ statusCode: 400 });
    await db.update(tickets).set({ solutionType: 'PANDUAN', resolutionSummary: 'ok' }).where(eq(tickets.id, id));
    await moveTicketPhase(IT_A, { ticketId: id, to: 'Menunggu Pemohon' });
    await expect(moveTicketPhase(IT_A, { ticketId: id, to: 'Selesai' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(moveTicketPhase(PM, { ticketId: id, to: 'Selesai' })).rejects.toMatchObject({ statusCode: 409 });
    const pendingReview = await getAllowedActions(db, PM, id);
    expect(pendingReview.transitions.map(t => t.action)).not.toContain('FINISH');
    expect(pendingReview.next_phase?.allowed).toBe(false);
    await db.update(tickets).set({ verifiedAt: '2026-10-01 10:00:00' }).where(eq(tickets.id, id));
    const reviewed = await getAllowedActions(db, PM, id);
    expect(reviewed.transitions.map(t => t.action)).toContain('FINISH');
    expect(reviewed.next_phase?.allowed).toBe(true);
    await moveTicketPhase(PM, { ticketId: id, to: 'Selesai' });
    expect((await row(id)).outcome).toBe('Selesai');
    await consistent(id);
  });

  it.each(['IT Programmer', 'Support IT', 'Pengadaan'])('REOPEN %s ke fase non-final terakhir', async category => {
    const id = await seedTicket({ category, phase: 'Selesai' });
    await db.update(tickets).set({ closedAt: '2026-10-01 12:00:00', outcome: 'Ditutup' }).where(eq(tickets.id, id));
    await reopenTicket(IT_A, { ticketId: id });
    expect((await phase(id)).name).toBe(category === 'IT Programmer' ? 'Menunggu Pemohon' : 'Dikerjakan');
    expect(await row(id)).toMatchObject({ reopenCount: 1, outcome: null, closedAt: null });
    await consistent(id);
  });

  it('ASSIGN admin divisi di Diakui tidak memindahkan fase; CLAIM ditolak di sana', async () => {
    const id = await seedTicket({ phase: 'Diakui' });
    const t = await row(id);
    await db.insert(userLayanan).values({ userId: IT_B.id, categoryId: t.categoryId!, isAdmin: 1 });
    try {
      await expect(assignTicket(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
      await assignTicket(IT_B, { ticketId: id, userId: IT_A.id });
      expect(await row(id)).toMatchObject({ phaseId: t.phaseId, assignedTo: IT_A.id });
      await consistent(id);
    } finally {
      await db.delete(userLayanan).where(and(eq(userLayanan.userId, IT_B.id), eq(userLayanan.categoryId, t.categoryId!)));
    }
    const final = await seedTicket({ phase: 'Selesai' });
    await expect(assignTicket(PM, { ticketId: final })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('initial menolak proses, tetap menerima komentar dan catatan internal', async () => {
    const id = await seedTicket({ phase: 'Baru' });
    await expect(addActivity(IT_A, { ticketId: id, description: 'kerja' })).rejects.toMatchObject({ statusCode: 409 });
    await expect(logWorkTime(IT_A, { ticketId: id, description: 'kerja', start_at: '08:00', finish_at: '09:00', stageKey: 'Baru' })).rejects.toMatchObject({ statusCode: 409 });
    await expect(addAttachments(IT_A, { ticketId: id, files: [{ fileName: 'x.txt', data: Buffer.from('x') }] })).rejects.toMatchObject({ statusCode: 409 });
    await addComment(REQ, { ticketId: id, message: 'info' });
    await addInternalNote(IT_A, { ticketId: id, note: 'info internal' });
    const allowed = await getAllowedActions(db, IT_A, id);
    expect(allowed.actions.add_ticket_activity.allowed).toBe(false);
    expect(allowed.actions.add_comment.allowed).toBe(true);
    expect(allowed.allowed_actions).not.toContain('ACKNOWLEDGE');
    expect((await getAllowedActions(db, PM, id)).allowed_actions).toContain('ACKNOWLEDGE');
  });

  it('aksi delegasi tetap di fase kerja, serialize membaca fase', async () => {
    const id = await seedTicket({ phase: 'Diakui' });
    await runTicketAction(IT_A, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' });
    const work = await phase(id);
    await runTicketAction(IT_A, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'DELEGATE', delegation: { type: 'DELEGASI_VENDOR', vendor_name: 'Vendor' } });
    expect((await phase(id)).id).toBe(work.id);
    await runTicketAction(IT_A, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'RETURN_DELEGATION' });
    await runTicketAction(IT_A, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'FINISH' });
    await consistent(id);
    const detail = await getTicketDetail(IT_A, id);
    expect(detail).toMatchObject({ category_id: work.categoryId, phase: { name: 'Selesai', is_final: true }, outcome: 'Selesai' });
    expect((await searchTickets(IT_A, { q: id })).tickets[0]?.phase).toEqual(detail.phase);
    const pd = await seedTicket({ category: 'Pengadaan' });
    await expect(runTicketAction(IT_A, { ticketId: pd, fromPhase: (await row(pd)).phaseId!, action: 'DELEGATE', delegation: { type: 'DELEGASI_VENDOR', vendor_name: 'Vendor' } })).rejects.toMatchObject({ statusCode: 409 });
  });
});
