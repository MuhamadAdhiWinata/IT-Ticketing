import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { tickets, files } from '~/server/database/schema';
import { runTicketAction, reopenTicket } from '~/server/services/ticketing/workflow';
import { getAllowedActions } from '~/server/services/ticketing/permissions';
import { IT_A, closeAll, seedTicket, seedUsers, PM, detail } from './helpers';

beforeAll(seedUsers);
afterAll(closeAll);

const row = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;
const finish = async (id: string, solution?: any) => runTicketAction(IT_A, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'FINISH', solution });

describe('solusi penyelesaian', () => {
  it('PERMANEN tersimpan saat SELESAI', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await finish(id, { type: 'PANDUAN', summary: 'akar masalah diperbaiki' });
    const t = await row(id);
    expect(t.solutionType).toBe('PANDUAN');
    expect(t.resolutionSummary).toBe('akar masalah diperbaiki');
    expect(t.odooTaskUrl).toBeNull();
  });

  it('SEMENTARA wajib tautan utang teknis', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await expect(finish(id, { type: 'SEMENTARA', summary: 'workaround' })).rejects.toMatchObject({ statusCode: 400 });
    expect((await detail(id)).phase?.name).toBe('Dikerjakan');
    await finish(id, { type: 'SEMENTARA', summary: 'workaround', tech_debt_url: 'https://odoo.test/2' });
    const t = await row(id);
    expect([t.outcome, t.techDebtUrl]).toEqual(['Selesai', 'https://odoo.test/2']);
  });

  it('tautan harus http(s)', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await expect(finish(id, { type: 'SEMENTARA', summary: 'x', odoo_task_url: 'javascript:alert(1)', tech_debt_url: 'https://a.test' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('Jenis Solusi wajib kecuali Pengadaan', async () => {
    const sp = await seedTicket({ phase: 'Dikerjakan', assignedTo: IT_A.id });
    await expect(finish(sp, { summary: 'x' })).rejects.toMatchObject({ statusCode: 400 });
    const pd = await seedTicket({ phase: 'Dikerjakan', category: 'Pengadaan', assignedTo: IT_A.id });
    await finish(pd, { summary: 'barang diterima' });
    expect([(await row(pd)).solutionType, (await row(pd)).resolutionSummary]).toEqual([null, 'barang diterima']);
  });

  it('Pengadaan dengan SEMENTARA lama tetap bisa FINISH membawa ringkasan baru', async () => {
    const pd = await seedTicket({ phase: 'Dikerjakan', category: 'Pengadaan', assignedTo: IT_A.id });
    await db.update(tickets).set({ solutionType: 'SEMENTARA', techDebtUrl: null }).where(eq(tickets.id, pd));
    expect((await getAllowedActions(db, IT_A, pd)).transitions.map(x => x.action)).toContain('FINISH');
    await finish(pd, { summary: 'barang diterima' });
    expect([(await row(pd)).outcome, (await row(pd)).solutionType]).toEqual(['Selesai', null]);
  });

  it('solution hanya untuk transisi ke SELESAI', async () => {
    const id = await seedTicket({ phase: 'Baru', assignedTo: IT_A.id });
    await expect(runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE', solution: { type: 'PANDUAN', summary: 'x' } })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('reopen counter', () => {
  it('bertambah 1 setiap buka ulang', async () => {
    const id = await seedTicket({ phase: 'Selesai', assignedTo: IT_A.id });
    expect((await row(id)).reopenCount).toBe(0);
    await reopenTicket(IT_A, { ticketId: id });
    expect((await row(id)).reopenCount).toBe(1);
    await finish(id);
    await reopenTicket(IT_A, { ticketId: id });
    expect((await row(id)).reopenCount).toBe(2);
  });
});

describe('CRITICAL wajib lampiran (server, dari tabel files)', () => {
  it('DRAFT>PROCESS ditolak tanpa berkas, lolos bila sudah ada berkas', async () => {
    const id = await seedTicket({ phase: 'Diakui', priority: 'CRITICAL', assignedTo: IT_A.id });
    await expect(runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' })).rejects.toMatchObject({ statusCode: 400 });
    await db.insert(files).values({
      id: `F-T-${id}`, ticketId: id, fileName: 'bukti.pdf', fileSize: '1',
      filePath: '/api/uploads/x', stage: 'Baru', visibility: 'USER_VISIBLE', uploadedBy: IT_A.id, uploadedAt: '2026-10-01 08:00:00',
    });
    await runTicketAction(PM, { ticketId: id, fromPhase: (await row(id)).phaseId!, action: 'NEXT_PHASE' });
    expect((await detail(id)).phase?.name).toBe('Dikerjakan');
  });
});
