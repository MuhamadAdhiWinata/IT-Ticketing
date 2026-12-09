import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import * as h3 from 'h3';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { ticketPhaseLog, tickets } from '~/server/database/schema';
import { getPhases } from '~/server/services/phases';
import { activityStagesFor } from '~/server/services/ticketing/permissions';
import { addActivity, logWorkTime } from '~/server/services/ticketing/activities';
import { attachmentStage } from '~/server/services/ticketing/attachments';
import { IT_A, PM, OTHER_REQ, seedUsers, seedTicket, closeAll } from './mcp/helpers';
import type { CategoryItem, TicketAllowedActions } from '~/types';

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (f: unknown) => f);
  vi.stubGlobal('getRouterParam', h3.getRouterParam);
  vi.stubGlobal('createError', h3.createError);
  await seedUsers();
});
afterAll(async () => { vi.unstubAllGlobals(); await closeAll(); });

it('API kategori membawa fase aktif urut dan detail identik', async () => {
  await seedTicket();
  const list = (await import('~/server/api/categories/index')).default as unknown as (e: unknown) => Promise<{ data: CategoryItem[] }>;
  const detail = (await import('~/server/api/categories/[id]')).default as unknown as (e: unknown) => Promise<{ data: CategoryItem }>;
  const result = await list({ method: 'GET' });
  for (const category of result.data.filter(c => c.code)) {
    const phases = category.phases!;
    expect(phases.length).toBeGreaterThan(2);
    expect(phases.map(p => p.sort_order)).toEqual(phases.map(p => p.sort_order).sort((a, b) => a - b));
    expect(phases[0]).toMatchObject({ is_initial: true, is_final: false, actions: expect.any(Array) });
    expect((await detail({ method: 'GET', context: { params: { id: category.id } } })).data.phases).toEqual(phases);
  }
});

it('API allowed-actions memerlukan login, menjaga izin baca, dan membawa phase_id', async () => {
  const id = await seedTicket({ phase: 'Baru' });
  const handler = (await import('~/server/api/tickets/[id]/allowed-actions.get')).default as unknown as (e: unknown) => Promise<{ data: TicketAllowedActions }>;
  const event = (user?: unknown, ticketId = id) => ({ method: 'GET', context: { params: { id: ticketId }, user } });
  await expect(handler(event())).rejects.toMatchObject({ statusCode: 401 });
  await expect(handler(event(OTHER_REQ))).rejects.toMatchObject({ statusCode: 403 });
  await expect(handler(event(PM, 'missing-ticket'))).rejects.toMatchObject({ statusCode: 404 });
  const result = (await handler(event(PM))).data;
  expect(result.phase_id).toBeTruthy();
  expect(result.allowed_actions).toContain('ACKNOWLEDGE');
});

it('tahap proses memakai kunjungan, menolak fase terlewati tanpa kunjungan, menerima fase setelah kembali', async () => {
  const id = await seedTicket({ category: 'IT Programmer', phase: 'Dikerjakan' });
  let ticket = (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;
  const phases = await getPhases(ticket.categoryId!);
  await db.delete(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id));
  await db.insert(ticketPhaseLog).values({ id: `L5-${id}`, ticketId: id, phaseId: phases[4]!.id, enteredAt: '2026-11-01 08:00:00', leftAt: '2026-11-01 09:00:00', by: PM.id });
  expect(await activityStagesFor(ticket)).toEqual([phases[3]!.name, phases[4]!.name]);
  await expect(addActivity(IT_A, { ticketId: id, stageKey: phases[1]!.name, description: 'Tidak dikunjungi' })).rejects.toMatchObject({ statusCode: 409 });
  await expect(logWorkTime(IT_A, { ticketId: id, stageKey: phases[1]!.name, description: 'Tidak dikunjungi', start_at: '08:00', finish_at: '09:00' })).rejects.toMatchObject({ statusCode: 409 });
  await expect(attachmentStage(IT_A, ticket, phases[1]!.name, 'USER_VISIBLE', false)).rejects.toMatchObject({ statusCode: 409 });
  await expect(addActivity(IT_A, { ticketId: id, stageKey: phases[4]!.name, description: 'Pernah dikunjungi' })).resolves.toBeTruthy();
  await expect(logWorkTime(IT_A, { ticketId: id, stageKey: phases[4]!.name, description: 'Pernah dikunjungi', date: '2035-01-03', start_at: '08:00', finish_at: '09:00' })).resolves.toBeTruthy();
  expect(await attachmentStage(IT_A, ticket, phases[4]!.name, 'USER_VISIBLE', false)).toBe(phases[4]!.name);
});
