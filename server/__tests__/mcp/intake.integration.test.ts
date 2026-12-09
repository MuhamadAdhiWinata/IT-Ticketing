import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { ticketPhaseLog, tickets } from '~/server/database/schema';
import { seedLayanan } from '~/server/services/layanan-seed';
import { clearPhaseCache } from '~/server/services/phases';
import { acknowledgeTicket, startTriage, acceptTicket, confirmDuty, triageTicket, updateExecution, closeTicket } from '~/server/services/ticketing/triage';
import { runTicketAction } from '~/server/services/ticketing/workflow';
import { DUTY, IT_A, IT_B, PM, REQ, closeAll, seedTicket, seedUsers, detail } from './helpers';

beforeAll(async () => { await seedUsers(); await seedLayanan(); clearPhaseCache(); });
afterAll(closeAll);

const row = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;

async function seedSw(opts: Parameters<typeof seedTicket>[0] = {}, over: Partial<typeof tickets.$inferInsert> = {}) {
  const id = await seedTicket({ ...opts, category: 'IT Programmer' });
  if (Object.keys(over).length) await db.update(tickets).set(over).where(eq(tickets.id, id));
  return id;
}

describe('Akui / Terima', () => {
  // L2b: Akui = aksi ACKNOWLEDGE di fase awal; setelah diakui tiket pindah ke Diakui, jadi Akui ulang 409 (dulu no-op).
  it('Akui menutup log awal sekali; Akui ulang ditolak', async () => {
    const id = await seedSw({ phase: 'Baru' });
    await expect(acknowledgeTicket(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await acknowledgeTicket(PM, { ticketId: id });
    const first = (await detail(id)).acknowledged_at;
    expect(first).toBeTruthy();
    await expect(acknowledgeTicket(PM, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
    expect((await detail(id)).acknowledged_at).toBe(first);
  });
  it('Akui ditolak untuk pemohon', async () => {
    const id = await seedSw({ phase: 'Baru' });
    await expect(acknowledgeTicket(REQ, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
  });
  // L2b: ACCEPT aktif di fase Dikerjakan (dulu tidak terikat fase).
  it('Terima hanya oleh Pelaksana, di fase kerja', async () => {
    const early = await seedSw({ phase: 'Baru', assignedTo: IT_A.id });
    await expect(acceptTicket(IT_A, { ticketId: early })).rejects.toMatchObject({ statusCode: 409 });
    const id = await seedSw({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await expect(acceptTicket(IT_B, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await acceptTicket(IT_A, { ticketId: id });
    expect((await row(id)).acceptedAt).toBeTruthy();
  });
});

describe('Mulai Triase', () => {
  it('hanya PM/admin, wajib sudah diakui, idempoten', async () => {
    const id = await seedSw({ phase: 'Baru' });
    await expect(startTriage(PM, { ticketId: id })).rejects.toMatchObject({ statusCode: 409 });
    await acknowledgeTicket(PM, { ticketId: id });
    await expect(startTriage(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await startTriage(PM, { ticketId: id });
    const first = (await detail(id)).phase_log.find(p => p.phase_name === 'Ditriase')?.entered_at;
    expect(first).toBeTruthy();
    await startTriage(PM, { ticketId: id });
    expect((await detail(id)).phase_log.filter(p => p.phase_name === 'Ditriase').map(p => p.entered_at)).toEqual([first]);
  });
  // L2b: triase (TRIAGE_FORM) baru tersedia setelah diakui; di fase Baru 409.
  it('menyimpan triase otomatis masuk fase Ditriase', async () => {
    await expect(triageTicket(PM, { ticketId: await seedSw({ phase: 'Baru' }), ticket_type: 'PERTANYAAN' })).rejects.toMatchObject({ statusCode: 409 });
    const id = await seedSw({ phase: 'Diakui' });
    await triageTicket(PM, { ticketId: id, ticket_type: 'PERTANYAAN' });
    expect((await detail(id)).phase?.name).toBe('Ditriase');
  });
});

describe('Triase PM', () => {
  it('hanya PM/admin yang boleh', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await expect(triageTicket(IT_A, { ticketId: id, ticket_type: 'INSIDEN' })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('Insiden: prioritas otomatis dari matriks', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await triageTicket(PM, { ticketId: id, ticket_type: 'INSIDEN', impact: 'LUAS', urgency: 'TINGGI' });
    const t = await row(id);
    expect([t.ticketType, t.priority]).toEqual(['INSIDEN', 'CRITICAL']);
  });
  it('ubah prioritas manual/jenis wajib alasan', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await triageTicket(PM, { ticketId: id, ticket_type: 'INSIDEN', impact: 'SEDANG', urgency: 'SEDANG' });
    await expect(triageTicket(PM, { ticketId: id, priority: 'P1' })).rejects.toMatchObject({ statusCode: 400 });
    await triageTicket(PM, { ticketId: id, priority: 'P1', change_reason: 'berdampak ujian' });
    expect((await row(id)).priority).toBe('CRITICAL');
    await expect(triageTicket(PM, { ticketId: id, ticket_type: 'PERTANYAAN' })).rejects.toMatchObject({ statusCode: 400 });
  });
  it('simpan ulang tanpa perubahan tidak menimpa prioritas manual', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await triageTicket(PM, { ticketId: id, ticket_type: 'INSIDEN', impact: 'SEDANG', urgency: 'SEDANG' });
    await triageTicket(PM, { ticketId: id, priority: 'P2', change_reason: 'ujian' });
    await triageTicket(PM, { ticketId: id, ticket_type: 'INSIDEN', impact: 'SEDANG', urgency: 'SEDANG' });
    expect((await row(id)).priority).toBe('HIGH');
  });
  it('prioritas hanya untuk Insiden', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await expect(triageTicket(PM, { ticketId: id, ticket_type: 'PERTANYAAN', priority: 'P2' })).rejects.toMatchObject({ statusCode: 400 });
  });
  it('PL: Data wajib persetujuan PIC', async () => {
    const id = await seedSw({ phase: 'Diakui' });
    await expect(triageTicket(PM, { ticketId: id, ticket_type: 'PL_DATA', catalog_item: 'PL-02' })).rejects.toMatchObject({ statusCode: 400 });
    await triageTicket(PM, { ticketId: id, ticket_type: 'PL_DATA', catalog_item: 'PL-02', data_approval_note: 'disetujui PIC 6/11' });
    expect((await row(id)).catalogItem).toBe('PL-02');
  });
  it('pengalihan Duplikat wajib tiket valid dan menutup tiket', async () => {
    const orig = await seedSw({ phase: 'Dikerjakan' });
    const dup = await seedSw({ phase: 'Diakui' });
    await expect(triageTicket(PM, { ticketId: dup, transfer_target: 'DUPLIKAT' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(triageTicket(PM, { ticketId: dup, transfer_target: 'DUPLIKAT', duplicate_of: 'NOPE' })).rejects.toMatchObject({ statusCode: 400 });
    await triageTicket(PM, { ticketId: dup, transfer_target: 'DUPLIKAT', duplicate_of: orig });
    const t = await row(dup);
    expect([t.outcome, t.transferTarget, t.referencedTicketId]).toEqual(['Dialihkan', 'DUPLIKAT', orig]);
  });
});

describe('Duty Engineer', () => {
  it('Insiden P1/P2 tidak bisa diproses tanpa konfirmasi', async () => {
    // L2b: DUTY_CONFIRM aktif di fase Ditriase.
    const id = await seedSw({ phase: 'Ditriase', ticketType: 'INSIDEN', priority: 'HIGH', assignedTo: IT_A.id });
    await expect(runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(confirmDuty(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await confirmDuty(DUTY, { ticketId: id });
    const t = await row(id);
    expect([t.dutyConfirmedBy, !!t.dutyConfirmedAt]).toEqual(['Duty', true]);
    await runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' });
    expect((await detail(id)).phase?.name).toBe('Dikerjakan');
  });
  it('Insiden P3 tidak butuh konfirmasi', async () => {
    const id = await seedSw({ phase: 'Ditriase', ticketType: 'INSIDEN', priority: 'MEDIUM', assignedTo: IT_A.id });
    await runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' });
    expect((await detail(id)).phase?.name).toBe('Dikerjakan');
  });
});

describe('Eksekusi Pelaksana', () => {
  it('Menunggu Pemohon mencatat mulai dan akhir', async () => {
    const id = await seedSw({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await expect(updateExecution(IT_A, { ticketId: id, waiting: true })).rejects.toMatchObject({ statusCode: 400 });
    await updateExecution(IT_A, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'Panduan dikirim', waiting: true });
    expect((await detail(id)).waiting_started_at).toBeTruthy();
    expect((await row(id)).submittedBy).toBe(IT_A.name);
    await expect(updateExecution(IT_A, { ticketId: id, waiting: true })).rejects.toMatchObject({ statusCode: 409 });
    await updateExecution(IT_A, { ticketId: id, waiting: false });
    expect((await detail(id)).phase_log.find(p => p.phase_name === 'Menunggu Pemohon')?.left_at).toBeTruthy();
  });
  it('Tertahan Oleh dan tautan Odoo', async () => {
    const id = await seedSw({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await updateExecution(IT_A, { ticketId: id, blocked_by: 'RILIS', odoo_task_url: 'https://odoo.test/9' });
    const t = await row(id);
    expect([t.blockedBy, t.odooTaskUrl]).toEqual(['RILIS', 'https://odoo.test/9']);
    await expect(updateExecution(IT_A, { ticketId: id, odoo_task_url: 'javascript:1' })).rejects.toMatchObject({ statusCode: 400 });
  });
  it('Tutup hanya PM dan hanya tiket SELESAI', async () => {
    const id = await seedSw({ phase: 'Selesai' });
    await expect(closeTicket(IT_A, { ticketId: id })).rejects.toMatchObject({ statusCode: 403 });
    await closeTicket(PM, { ticketId: id });
    expect((await row(id)).closedAt).toBeTruthy();
    const open = await seedSw({ phase: 'Dikerjakan' });
    await expect(closeTicket(PM, { ticketId: open })).rejects.toMatchObject({ statusCode: 409 });
  });
});
