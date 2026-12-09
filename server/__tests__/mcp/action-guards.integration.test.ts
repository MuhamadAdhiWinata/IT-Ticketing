import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { auditLogs, tickets, ticketPhaseLog } from '~/server/database/schema';
import { runTicketAction } from '~/server/services/ticketing/workflow';
import { triageTicket, updateExecution } from '~/server/services/ticketing/triage';
import { getAllowedActions, isDelegated } from '~/server/services/ticketing/permissions';
import { seedRbac, loadRbac } from '~/server/services/rbac';
import { DUTY, PM, as, closeAll, seedTicket, seedUsers } from './helpers';

beforeAll(async () => { await seedUsers(); await seedRbac(); await loadRbac(); });
afterAll(closeAll);
const row = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;
const audits = (id: string) => db.select().from(auditLogs).where(eq(auditLogs.ticketId, id));

it.each([false, true])('NEXT_PHASE identik hanya maju sekali; paralel=%s', async parallel => {
  const id = await seedTicket({ phase: 'Diakui' });
  const caller = await as(PM);
  const discovery = await caller.call('get_allowed_actions', { ticketId: id });
  const input = { ticket_id: id, from_phase: discovery.data.phase_id, action: 'NEXT_PHASE' };
  const call = () => caller.call('run_ticket_action', input);
  const results = parallel ? await Promise.all([call(), call()]) : [await call(), await call()];
  expect(results.filter(r => !r.isError)).toHaveLength(1);
  const failed = results.find(r => r.isError)!;
  expect(failed.data.status).toBe(409);
  expect(failed.data.phase_id).toBe((await row(id)).phaseId);
  expect(await audits(id)).toHaveLength(1);
  expect(await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id))).toHaveLength(3);
  await expect(runTicketAction(PM, { ticketId: id, fromPhase: input.from_phase, action: 'FINISH' })).rejects.toMatchObject({ statusCode: 409 });
  expect((await caller.call('run_ticket_action', { ticket_id: id, action: 'NEXT_PHASE' })).isError).toBe(true);
});

it.each(['next', 'finish', 'waiting', 'execution-finish', 'transfer'])('delegasi menahan %s sampai dikembalikan', async route => {
  const id = await seedTicket({ category: route === 'waiting' ? 'IT Programmer' : 'Support IT', phase: 'Dikerjakan' });
  const fromPhase = (await row(id)).phaseId!;
  const action = (a: 'DELEGATE' | 'RETURN_DELEGATION' | 'NEXT_PHASE' | 'FINISH') => runTicketAction(PM, {
    ticketId: id, fromPhase, action: a,
    ...(a === 'DELEGATE' ? { delegation: { type: 'DELEGASI_VENDOR' as const, vendor_name: 'Vendor pertama' } } : {}),
  });
  await action('DELEGATE');
  const before = await row(id);
  const auditBefore = await audits(id);
  const discovery = await getAllowedActions(db, PM, id);
  expect(discovery.transitions.map(t => t.action)).toEqual(['RETURN_DELEGATION']);
  expect(discovery.next_phase?.allowed).toBe(false);
  for (const k of ['SEND_TO_REQUESTER', 'TRANSFER', 'FINISH']) expect(discovery.allowed_actions).not.toContain(k);
  const exit = () => route === 'next' ? action('NEXT_PHASE') : route === 'finish' ? action('FINISH')
    : route === 'transfer' ? triageTicket(PM, { ticketId: id, transfer_target: 'IT_SUPPORT' })
    : updateExecution(PM, { ticketId: id, solution_type: 'PANDUAN', resolution_summary: 'Selesai', ...(route === 'waiting' ? { waiting: true } : { finish: true }) });
  await expect(exit()).rejects.toMatchObject({ statusCode: 409, message: 'Kembalikan delegasi dulu' });
  await expect(runTicketAction(PM, { ticketId: id, fromPhase, action: 'DELEGATE', delegation: { type: 'DELEGASI_VENDOR', vendor_name: 'Vendor kedua' } })).rejects.toMatchObject({ statusCode: 409 });
  expect(await row(id)).toEqual(before);
  expect(await audits(id)).toEqual(auditBefore);
  await action('RETURN_DELEGATION');
  expect(isDelegated(await row(id))).toBe(false);
  expect((await getAllowedActions(db, PM, id)).transitions.map(t => t.action)).toContain('DELEGATE');
  await action('DELEGATE');
  await action('RETURN_DELEGATION');
  await exit();
  expect((await row(id)).phaseId).not.toBe(fromPhase);
});

it('DUTY_CONFIRM hanya ditawarkan ke Duty Engineer', async () => {
  const id = await seedTicket({ category: 'IT Programmer', phase: 'Ditriase' });
  expect((await getAllowedActions(db, PM, id)).allowed_actions).not.toContain('DUTY_CONFIRM');
  expect((await getAllowedActions(db, DUTY, id)).allowed_actions).toContain('DUTY_CONFIRM');
});

it('predikat delegasi menangani pengembalian lama dan waktu sama', () => {
  expect(isDelegated({ delegatedAt: '2026-12-08 10:00:00', returnedAt: '2026-12-08 09:00:00' })).toBe(true);
  expect(isDelegated({ delegatedAt: '2026-12-08 10:00:00', returnedAt: '2026-12-08 10:00:00' })).toBe(false);
});
