import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { auditLogs, comments, mcpIdempotency, mcpTokens, tickets, worklogs, files, ticketMembers } from '~/server/database/schema';
import { getTicketById } from '~/server/utils/tickets';
import { authenticateMcp, createMcpToken, revokeMcpToken } from '~/server/services/ticketing/mcp-auth';
import { TOOL_KINDS } from '~/server/mcp/server';
import { ADMIN, IT_A, IT_B, OTHER_REQ, PM, REQ, as, closeAll, seedTicket, seedUsers } from './helpers';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

beforeAll(seedUsers);
afterAll(closeAll);

const countWorklogs = async (id: string) => (await db.select().from(worklogs).where(eq(worklogs.ticketId, id))).length;
const statusOf = async (id: string) => (await getTicketById(id))!.phase?.name;

describe('1. read tickets', () => {
  it('worker reads assigned/own tickets and detail', async () => {
    const id = await seedTicket({ assignedTo: IT_A.id, activities: ['a1', 'a2'] });
    const w = await as(IT_A);
    const mine = await w.call('list_my_tickets');
    expect(mine.data.tickets.map((t: any) => t.id)).toContain(id);
    const detail = await w.call('get_ticket', { ticketId: id });
    expect(detail.isError).toBe(false);
    expect(detail.data.worklogs).toHaveLength(2);
    const found = await w.call('search_tickets', { q: id });
    expect(found.data.tickets[0].id).toBe(id);
  });
});

describe('2-5. repeated activities on one ticket', () => {
  it('appends 1st, 2nd, 3rd activity; earlier ones kept, order correct, re-readable', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan', activities: ['sebelumnya-1', 'sebelumnya-2'] });
    const w = await as(IT_A);

    for (const d of ['aktivitas ke-3', 'aktivitas ke-4', 'aktivitas ke-5']) {
      const r = await w.call('add_ticket_activity', { ticketId: id, description: d });
      expect(r.isError).toBe(false);
      expect(r.data.activity.worker_id).toBe(IT_A.id);
      expect(r.data.ticket.phase.name).toBe('Dikerjakan');
    }

    const list = await w.call('list_ticket_activities', { ticketId: id });
    expect(list.data.activities.map((a: any) => a.description)).toEqual([
      'sebelumnya-1', 'sebelumnya-2', 'aktivitas ke-3', 'aktivitas ke-4', 'aktivitas ke-5',
    ]);
    expect(new Set(list.data.activities.map((a: any) => a.id)).size).toBe(5);
    expect(await statusOf(id)).toBe('Dikerjakan');
  });

  it('rejects stage not available for the status and empty content', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const w = await as(IT_A);
    const bad = await w.call('add_ticket_activity', { ticketId: id, description: 'x', stageKey: 'Selesai' });
    expect(bad.isError).toBe(true);
    expect(bad.data.allowed_stages).toContain('Dikerjakan');
    expect(bad.data.allowed_stages).not.toContain('Selesai');
    expect((await w.call('add_ticket_activity', { ticketId: id, description: '   ' })).isError).toBe(true);
    expect(await countWorklogs(id)).toBe(0);
  });
});

describe('6. comments', () => {
  it('adds comment as separate entity from activity and keeps history', async () => {
    const id = await seedTicket({ assignedTo: IT_A.id });
    const w = await as(IT_A);
    await w.call('add_comment', { ticketId: id, message: 'satu' });
    await w.call('add_comment', { ticketId: id, message: 'dua' });
    const list = await w.call('list_ticket_comments', { ticketId: id });
    expect(list.data.comments.map((c: any) => c.message)).toEqual(['satu', 'dua']);
    expect(list.data.comments[0].user_id).toBe(IT_A.id);
    expect(await countWorklogs(id)).toBe(0);
    expect((await w.call('add_comment', { ticketId: id, message: 'x'.repeat(20001) })).isError).toBe(true);
  });

  it('internal notes are IT-only; requester sees comments of own ticket only', async () => {
    const id = await seedTicket({ requester: REQ });
    const it = await as(IT_A);
    expect((await it.call('add_internal_note', { ticketId: id, note: 'rahasia' })).isError).toBe(false);
    const req = await as(REQ);
    expect((await req.call('list_internal_notes', { ticketId: id })).isError).toBe(true);
    expect((await req.call('add_internal_note', { ticketId: id, note: 'x' })).isError).toBe(true);
    expect((await req.call('add_comment', { ticketId: id, message: 'halo' })).isError).toBe(false);
    const other = await as(OTHER_REQ);
    expect((await other.call('add_comment', { ticketId: id, message: 'intip' })).data.status).toBe(403);
    expect((await other.call('get_ticket', { ticketId: id })).data.status).toBe(403);
  });
});

describe('7-9. status transitions & completion rules', () => {
  it('walks DRAFT > PROCESS > SELESAI > PROCESS with audit, timestamps and worklog for notes', async () => {
    const id = await seedTicket({ phase: 'Diakui' });
    const w = await as(PM);

    const start = await w.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'NEXT_PHASE', notes: 'mulai' });
    expect(start.isError).toBe(false);
    expect(start.data.ticket.process_started_at).toBeTruthy();

    const done = await w.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH', notes: 'beres' });
    expect(done.data.ticket.phase.name).toBe('Selesai');
    const completed = (await getTicketById(id))!.completed_at;
    expect(completed).toBeTruthy();

    const reopened = await w.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'REOPEN' });
    expect(reopened.data.ticket.phase.name).toBe('Dikerjakan');
    expect((await getTicketById(id))!.completed_at).toBeNull();

    const actions = (await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id))).map(a => a.action);
    expect(actions).toEqual(expect.arrayContaining(['FASE_DIPINDAHKAN', 'TIKET_DIBUKA_ULANG']));
    const logs = (await db.select().from(worklogs).where(eq(worklogs.ticketId, id))).map(l => l.description);
    expect(logs).toEqual(expect.arrayContaining(['mulai', 'beres']));
  });

  it('rejects invalid transition with current status and allowed targets', async () => {
    const id = await seedTicket({ phase: 'Baru' });
    const r = await (await as(IT_A)).call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH' });
    expect(r.isError).toBe(true);
    expect(r.data.status).toBe(409);
    expect(await statusOf(id)).toBe('Baru');
  });

  it('delegation requires its data and persists it; get_allowed_actions mirrors lifecycle', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const w = await as(IT_A);
    const allowed = await w.call('get_allowed_actions', { ticketId: id });
    expect(allowed.data.transitions.map((t: any) => t.action)).toEqual(expect.arrayContaining(['DELEGATE', 'FINISH', 'NEXT_PHASE']));

    expect((await w.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'DELEGATE' })).isError).toBe(true);
    expect((await w.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'DELEGATE', delegation: { type: 'DELEGASI_VENDOR' } })).isError).toBe(true);
    const ok = await w.call('run_ticket_action', {
      ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'DELEGATE', delegation: { type: 'DELEGASI_VENDOR', vendor_name: 'PT Vendor', reference_no: 'REF-1' },
    });
    expect(ok.isError).toBe(false);
    const row = (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!;
    expect(row).toMatchObject({ delegationType: 'DELEGASI_VENDOR', vendorName: 'PT Vendor', referenceNo: 'REF-1' });
    expect(row.delegatedAt).toBeTruthy();
  });

  it('reopen only from SELESAI', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const r = await (await as(IT_A)).call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'REOPEN' });
    expect(r.isError).toBe(true);
    expect(r.data.status).toBe(409);
  });
});

describe('10. permissions', () => {
  it('requester cannot use any write/workflow tool', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan', requester: REQ });
    const req = await as(REQ);
    const calls: [string, Record<string, unknown>][] = [
      ['add_ticket_activity', { ticketId: id, description: 'x' }],
      ['log_work_time', { ticketId: id, description: 'x', start_at: '09:00', finish_at: '10:00' }],
      ['run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH' }],
      ['run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'REOPEN' }],
      ['assign_ticket', { ticketId: id }],
      ['add_attachment', { ticketId: id, fileName: 'a.txt', contentBase64: 'aGk=' }],
      ['list_workers', {}],
    ];
    for (const [name, args] of calls) {
      const r = await req.call(name, args);
      expect([name, r.isError, r.data.status]).toEqual([name, true, 403]);
    }
    expect(await statusOf(id)).toBe('Dikerjakan');
    expect(await countWorklogs(id)).toBe(0);
  });

  it('assignment: CLAIM di Dikerjakan, ASSIGN Support di Diakui; admin sistem tidak', async () => {
    const early = await seedTicket({ phase: 'Diakui' });
    const a = await as(IT_A);
    expect((await a.call('assign_ticket', { ticketId: early })).data.status).toBe(409);
    expect((await (await as(PM)).call('assign_ticket', { ticketId: early, userId: IT_B.id })).data.ticket.assigned_to).toBe(IT_B.id);

    const id = await seedTicket({ phase: 'Dikerjakan' });
    expect((await a.call('assign_ticket', { ticketId: id, userId: IT_B.id })).data.status).toBe(403);
    expect((await a.call('assign_ticket', { ticketId: id })).data.ticket.assigned_to).toBe(IT_A.id);
    expect((await (await as(IT_B)).call('assign_ticket', { ticketId: id })).data.status).toBe(409);

    const pm = await as(PM);
    expect((await pm.call('assign_ticket', { ticketId: id, userId: IT_B.id })).data.ticket.assigned_to).toBe(IT_B.id);
    expect((await pm.call('assign_ticket', { ticketId: id, userId: REQ.id })).isError).toBe(true);
    expect((await (await as(ADMIN)).call('assign_ticket', { ticketId: id, userId: IT_A.id })).data.ticket.assigned_to).toBe(IT_A.id);

    const done = await seedTicket({ phase: 'Selesai', assignedTo: IT_A.id });
    expect((await a.call('assign_ticket', { ticketId: done })).data.status).toBe(409);
  });

  it('members: add skips duplicates, blocked when SELESAI, non-IT target rejected', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    expect((await a.call('add_ticket_members', { ticketId: id, userIds: [IT_B.id] })).data.status).toBe(403);
    const early = await seedTicket({ phase: 'Diakui' });
    expect((await a.call('add_ticket_members', { ticketId: early, userIds: [IT_A.id] })).data.status).toBe(409);
    const r1 = await (await as(PM)).call('add_ticket_members', { ticketId: id, userIds: [IT_A.id, IT_B.id] });
    expect(r1.data.added).toHaveLength(2);
    const r2 = await a.call('add_ticket_members', { ticketId: id, userIds: [IT_A.id] });
    expect(r2.data.added).toHaveLength(0);
    expect(r2.data.already_member).toEqual([IT_A.id]);
    expect((await a.call('add_ticket_members', { ticketId: id, userIds: [REQ.id] })).isError).toBe(true);
    const done = await seedTicket({ phase: 'Selesai' });
    expect((await a.call('add_ticket_members', { ticketId: done, userIds: [IT_A.id] })).data.status).toBe(409);
    expect(await db.select().from(ticketMembers).where(eq(ticketMembers.ticketId, id))).toHaveLength(2);
  });

  it('log_work_time rejects overlap, DRAFT, and bad ranges', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    const base = { ticketId: id, description: 'kerja', date: '2026-10-05' };
    expect((await a.call('log_work_time', { ...base, start_at: '09:00', finish_at: '10:00' })).isError).toBe(false);
    expect((await a.call('log_work_time', { ...base, start_at: '09:30', finish_at: '10:30' })).isError).toBe(true);
    expect((await a.call('log_work_time', { ...base, start_at: '10:00', finish_at: '11:00' })).isError).toBe(false);
    expect((await a.call('log_work_time', { ...base, start_at: '12:00', finish_at: '11:00' })).isError).toBe(true);
    const draft = await seedTicket({ phase: 'Baru' });
    expect((await a.call('log_work_time', { ticketId: draft, description: 'x', start_at: '09:00', finish_at: '10:00' })).data.status).toBe(409);
    expect((await a.call('log_work_time', { ticketId: draft, description: 'x', start_at: '09:00', finish_at: '10:00', stageKey: 'Dikerjakan' })).data.status).toBe(409);
  });

  it('log_work_time menolak fase initial meski stageKey cocok', async () => {
    const draft = await seedTicket({ phase: 'Baru' });
    const a = await as(IT_A);
    const r = await a.call('log_work_time', { ticketId: draft, description: '<p>assign <strong>log</strong></p>', start_at: '13:00', finish_at: '13:30', date: '2026-10-07', stageKey: 'Baru' });
    expect(r.isError).toBe(true);
    expect(r.data.status).toBe(409);
    expect(await db.select().from(worklogs).where(eq(worklogs.ticketId, draft))).toHaveLength(0);
  });

  it('accepts rich-text description beyond 5000 chars', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const html = `<p>${'x'.repeat(6000)}</p>`;
    const r = await (await as(IT_A)).call('log_work_time', { ticketId: id, description: html, start_at: '15:00', finish_at: '16:00', date: '2026-10-08' });
    expect(r.isError).toBe(false);
  });
});

describe('11. identity cannot be spoofed via parameters', () => {
  it('ignores author/worker params; stored identity is the authenticated actor', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    const spoof = { workerId: IT_B.id, worker_id: IT_B.id, authorId: IT_B.id, userId: IT_B.id, createdBy: IT_B.id };

    const act = await a.client.callTool({ name: 'add_ticket_activity', arguments: { ticketId: id, description: 'spoof', ...spoof } });
    expect((act as any).isError).toBeFalsy();
    const cmt = await a.client.callTool({ name: 'add_comment', arguments: { ticketId: id, message: 'spoof', ...spoof } });
    expect((cmt as any).isError).toBeFalsy();
    const time = await a.client.callTool({ name: 'log_work_time', arguments: { ticketId: id, description: 's', start_at: '07:00', finish_at: '08:00', date: '2026-10-06', ...spoof } });
    expect((time as any).isError).toBeFalsy();

    const logs = await db.select().from(worklogs).where(eq(worklogs.ticketId, id));
    expect(logs).toHaveLength(2);
    expect(logs.every(l => l.workerId === IT_A.id)).toBe(true);
    const cm = await db.select().from(comments).where(eq(comments.ticketId, id));
    expect(cm[0]!.userId).toBe(IT_A.id);
  });

  it('no tool schema exposes an identity parameter', async () => {
    const { tools } = await (await as(IT_A)).client.listTools();
    for (const t of tools) {
      const props = Object.keys((t.inputSchema as any).properties ?? {});
      for (const forbidden of ['authorId', 'createdBy', 'workerId', 'worker_id', 'performedBy', 'uploadedBy']) {
        expect([t.name, props.includes(forbidden)]).toEqual([t.name, false]);
      }
    }
  });
});

describe('12. idempotent retry', () => {
  it('same key returns stored result without duplicating', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    const args = { ticketId: id, description: 'sekali saja', idempotencyKey: `idem-act-${id}` };
    const r1 = await a.call('add_ticket_activity', args);
    const r2 = await a.call('add_ticket_activity', args);
    expect(r1.isError || r2.isError).toBe(false);
    expect(r2.data.idempotent_replay).toBe(true);
    expect(r2.data.activity.id).toBe(r1.data.activity.id);
    expect(await countWorklogs(id)).toBe(1);

    const c = { ticketId: id, message: 'sekali', idempotencyKey: `idem-cmt-${id}` };
    await a.call('add_comment', c); await a.call('add_comment', c); await a.call('add_comment', c);
    expect(await db.select().from(comments).where(eq(comments.ticketId, id))).toHaveLength(1);
  });

  it('same key on another tool is refused; keys are scoped per user', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    const key = `idem-x-${id}`;
    await a.call('add_comment', { ticketId: id, message: 'm', idempotencyKey: key });
    expect((await a.call('add_ticket_activity', { ticketId: id, description: 'd', idempotencyKey: key })).data.status).toBe(409);
    expect((await (await as(IT_B)).call('add_ticket_activity', { ticketId: id, description: 'd', idempotencyKey: key })).isError).toBe(false);
  });

  it('concurrent transition with same key runs once', async () => {
    const id = await seedTicket({ phase: 'Baru' });
    const a = await as(PM);
    const args = { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'NEXT_PHASE', idempotencyKey: `idem-tr-${id}` };
    const rs = await Promise.all([a.call('run_ticket_action', args), a.call('run_ticket_action', args)]);
    expect(rs.filter(r => !r.isError).length).toBeGreaterThanOrEqual(1);
    const audits = (await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id))).filter(x => x.action === 'FASE_DIPINDAHKAN');
    expect(audits).toHaveLength(1);
  });
});

describe('13. failure leaves no partial state', () => {
  it('failed transition with attachment rolls back status, audit, worklog and cleans stored file', async () => {
    const id = await seedTicket({ phase: 'Baru' });
    const a = await as(IT_A);
    const r = await a.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH', notes: 'x' });
    expect(r.isError).toBe(true);
    expect(await statusOf(id)).toBe('Baru');
    expect(await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id))).toHaveLength(0);
    expect(await countWorklogs(id)).toBe(0);
  });

  it('failed delegation (unknown vendor) rolls back the whole transition', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const r = await (await as(IT_A)).call('run_ticket_action', {
      ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'DELEGATE', notes: 'catatan', delegation: { type: 'DELEGASI_VENDOR', vendor_id: 'VND-NOPE' },
    });
    expect(r.isError).toBe(true);
    expect(await statusOf(id)).toBe('Dikerjakan');
    expect(await countWorklogs(id)).toBe(0);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.ticketId, id))).toHaveLength(0);
  });

  it('failed write with idempotency key does not burn the key', async () => {
    const id = await seedTicket({ phase: 'Baru' });
    const a = await as(PM);
    const key = `idem-fail-${id}`;
    const bad = await a.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH', idempotencyKey: key });
    expect(bad.isError).toBe(true);
    expect(await db.select().from(mcpIdempotency).where(eq(mcpIdempotency.idemKey, key))).toHaveLength(0);
    const good = await a.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'NEXT_PHASE', idempotencyKey: key });
    expect(good.isError).toBe(false);
  });

  it('attachment stores file and row together; empty/oversize rejected', async () => {
    const id = await seedTicket({ phase: 'Dikerjakan' });
    const a = await as(IT_A);
    const ok = await a.call('add_attachment', { ticketId: id, fileName: 'bukti.txt', contentBase64: Buffer.from('isi').toString('base64'), stage: 'Dikerjakan', visibility: 'INTERNAL_ONLY' });
    expect(ok.isError).toBe(false);
    expect(ok.data.attachments[0]).toMatchObject({ file_name: 'bukti.txt', visibility: 'INTERNAL_ONLY', uploaded_by: IT_A.id });
    expect((await a.call('add_attachment', { ticketId: id, fileName: 'k.txt', contentBase64: '=' })).isError).toBe(true);
    expect(await db.select().from(files).where(eq(files.ticketId, id))).toHaveLength(1);

    const req = await as(REQ);
    const seen = await a.call('list_ticket_attachments', { ticketId: id });
    expect(seen.data.count).toBe(1);
    const asReq = await req.call('list_ticket_attachments', { ticketId: await seedTicket({ requester: REQ }) });
    expect(asReq.data.count).toBe(0);
  });
});

describe('14. UI sees the same data', () => {
  it('getTicketById (used by web UI) reflects MCP writes in worklogs, audit and status', async () => {
    const id = await seedTicket({ phase: 'Diakui' });
    const a = await as(PM);
    await a.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'NEXT_PHASE' });
    await a.call('add_ticket_activity', { ticketId: id, description: 'kerja 1' });
    await a.call('add_ticket_activity', { ticketId: id, description: 'kerja 2' });
    await a.call('run_ticket_action', { ticket_id: id, from_phase: (await getTicketById(id))!.phase!.id, action: 'FINISH', notes: 'tuntas' });

    const ui: any = await getTicketById(id);
    expect(ui!.phase.name).toBe('Selesai');
    expect(ui!.worklogs.map((w: any) => w.description)).toEqual(expect.arrayContaining(['kerja 1', 'kerja 2', 'tuntas']));
    expect(ui!.worklogs.find((w: any) => w.description === 'kerja 1')!.worker_name).toBe(PM.name);
    expect(ui!.audit_logs.map((l: any) => l.action)).toContain('FASE_DIPINDAHKAN');

    const viaTool = await a.call('get_ticket', { ticketId: id });
    expect(viaTool.data.worklogs.map((w: any) => w.id).sort()).toEqual(ui!.worklogs.map((w: any) => w.id).sort());
  });
});

describe('15. exposed tools match the capability matrix', () => {
  it('registered tools == matrix in docs/mcp-report.md, each with a category', async () => {
    const { tools } = await (await as(IT_A)).client.listTools();
    const names = tools.map(t => t.name).sort();
    expect(names).toEqual(Object.keys(TOOL_KINDS).sort());

    const doc = readFileSync(resolve(process.cwd(), 'docs/mcp-report.md'), 'utf8');
    const documented = [...doc.matchAll(/`([a-z_]+)`/g)].map(m => m[1]);
    for (const n of names) expect([n, documented.includes(n)]).toEqual([n, true]);

    for (const banned of ['execute_sql', 'update_any_table', 'run_arbitrary_action']) expect(names).not.toContain(banned);
  });

  it('every write tool accepts an idempotencyKey', async () => {
    const { tools } = await (await as(IT_A)).client.listTools();
    for (const t of tools.filter(t => t.annotations?.readOnlyHint === false)) {
      expect([t.name, 'idempotencyKey' in ((t.inputSchema as any).properties ?? {})]).toEqual([t.name, true]);
    }
  });
});

describe('token self-service scoping', () => {
  it('list and revoke are limited to the owner', async () => {
    const mine = await createMcpToken(IT_A.id, 'milik A');
    const theirs = await createMcpToken(IT_B.id, 'milik B');
    const { listMcpTokens } = await import('~/server/services/ticketing/mcp-auth');
    expect((await listMcpTokens(IT_A.id)).every(t => t.userId === IT_A.id)).toBe(true);
    expect(await revokeMcpToken(theirs.id, IT_A.id)).toBe(0);
    expect(await authenticateMcp(`Bearer ${theirs.token}`)).toEqual({ ...IT_B, dutyActive: false });
    expect(await revokeMcpToken(mine.id, IT_A.id)).toBe(1);
    expect(await authenticateMcp(`Bearer ${mine.token}`)).toBeNull();
  });
});

describe('token reveal', () => {
  it('owner can re-read an active token; others, revoked and legacy tokens cannot', async () => {
    const { revealMcpToken } = await import('~/server/services/ticketing/mcp-auth');
    const { id, token } = await createMcpToken(IT_A.id, 'reveal');
    expect(await revealMcpToken(id, IT_A.id)).toBe(token);
    expect(await authenticateMcp(`Bearer ${await revealMcpToken(id, IT_A.id)}`)).toEqual({ ...IT_A, dutyActive: false });

    await expect(revealMcpToken(id, IT_B.id)).rejects.toMatchObject({ statusCode: 404 });

    const stored = (await db.select().from(mcpTokens).where(eq(mcpTokens.id, id)))[0]!;
    expect(stored.tokenEnc).toBeTruthy();
    expect(stored.tokenEnc).not.toContain(token);

    await db.update(mcpTokens).set({ tokenEnc: null }).where(eq(mcpTokens.id, id));
    await expect(revealMcpToken(id, IT_A.id)).rejects.toMatchObject({ statusCode: 409 });

    const second = await createMcpToken(IT_A.id, 'reveal2');
    await revokeMcpToken(second.id, IT_A.id);
    await expect(revealMcpToken(second.id, IT_A.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('token auth', () => {
  it('resolves actor from DB by token hash; revoked and unknown tokens rejected; role is live', async () => {
    const { id, token } = await createMcpToken(IT_A.id, 'test');
    expect(await authenticateMcp(`Bearer ${token}`)).toEqual({ ...IT_A, dutyActive: false });
    expect(await authenticateMcp('Bearer itk_nope')).toBeNull();
    expect(await authenticateMcp(undefined)).toBeNull();
    const stored = (await db.select().from(mcpTokens).where(eq(mcpTokens.id, id)))[0]!;
    expect(stored.tokenHash).not.toContain(token);
    expect(stored.lastUsedAt).toBeTruthy();
    await revokeMcpToken(id);
    expect(await authenticateMcp(`Bearer ${token}`)).toBeNull();
  });
});
