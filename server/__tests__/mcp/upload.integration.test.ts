import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp, createError, createRouter, defineEventHandler, getRouterParam, getQuery, readBody, toNodeListener } from 'h3';
import { eq, inArray } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categories, files, projectKendala, tickets } from '~/server/database/schema';
import { fileStorage } from '~/server/services/storage';
import { seedRbac, loadRbac } from '~/server/services/rbac';
import { seedSlaMaster } from '~/server/services/sla-master';
import { createTicket } from '~/server/services/ticketing/create';
import { getTicketById, getTicketsWithRelations } from '~/server/utils/tickets';
import { getTicketDetail, searchTickets } from '~/server/services/ticketing/queries';
import { IT_A, IT_B, OTHER_REQ, PM, REQ, as, closeAll, seedTicket, seedUsers } from './helpers';

let actor: typeof IT_A | null = IT_A;
const app = createApp();
const server = createServer(toNodeListener(app));
let url: string;
let categoryId = '';
const stored: string[] = [];
const realUpload = fileStorage.upload.bind(fileStorage);
const trackedUpload: typeof fileStorage.upload = async (file, key) => {
  const result = await realUpload(file, key);
  stored.push(key);
  return result;
};

beforeAll(async () => {
  await seedUsers();
  await seedRbac();
  await loadRbac();
  await seedTicket();
  const [support] = await db.select().from(categories).where(eq(categories.code, 'SP'));
  categoryId = support!.id;
  await db.insert(projectKendala).values({ id: 'UPLOAD-HW', categoryId: support!.id, name: 'Hardware' });
  await seedSlaMaster();
  vi.stubGlobal('defineEventHandler', defineEventHandler);
  vi.stubGlobal('createError', createError);
  vi.stubGlobal('getRouterParam', getRouterParam);
  vi.stubGlobal('readBody', readBody);
  vi.stubGlobal('getQuery', getQuery);
  const handler = (await import('~/server/api/upload')).default;
  const metadata = (await import('~/server/api/tickets/[id]/attachments')).default;
  const complete = (await import('~/server/api/tickets/[id]/stages/complete')).default;
  const ticketHandler = (await import('~/server/api/tickets/[id]/index')).default;
  const reportTickets = (await import('~/server/api/reports/tickets')).default;
  const reportSummary = (await import('~/server/api/reports/summary')).default;
  app.use(defineEventHandler(event => { event.context.user = actor; }));
  app.use(createRouter().post('/tickets/:id/attachments', metadata));
  app.use(createRouter().post('/tickets/:id/stages/complete', complete));
  app.use(createRouter().patch('/tickets/:id', ticketHandler).put('/tickets/:id', ticketHandler).get('/reports/tickets', reportTickets).get('/reports/summary', reportSummary));
  app.use(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
  url = `http://127.0.0.1:${address.port}`;
  vi.spyOn(fileStorage, 'upload').mockImplementation(trackedUpload);
});

afterAll(async () => {
  await closeAll();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await Promise.all(stored.map(key => fileStorage.delete(key)));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('PATCH/PUT menolak layanan dan laporan memfilter ID setelah rename master', async () => {
  actor = PM;
  const id = await seedTicket();
  const [category] = await db.select().from(categories).where(eq(categories.id, categoryId));
  try {
    for (const method of ['PATCH', 'PUT']) {
      for (const body of [{ category: 'Nama lain' }, { category_id: 'CAT-LAIN' }]) {
        const response = await fetch(`${url}/tickets/${id}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        expect(response.status).toBe(400);
      }
    }
    await db.update(categories).set({ name: 'Layanan Setelah Rename' }).where(eq(categories.id, categoryId));
    const list = await (await fetch(`${url}/reports/tickets?category_id=${categoryId}`)).json();
    expect(list.data.some((t: any) => t.id === id)).toBe(true);
    expect(list.data.every((t: any) => t.category_id === categoryId && t.category === 'Layanan Setelah Rename')).toBe(true);
    const summary = await (await fetch(`${url}/reports/summary?category_id=${categoryId}`)).json();
    expect(summary.data.totalTickets).toBe(list.data.length);
    expect((await (await fetch(`${url}/reports/tickets?category_id=missing`)).json()).data).toEqual([]);
    expect((await (await fetch(`${url}/reports/summary?category_id=missing`)).json()).data.totalTickets).toBe(0);
  } finally {
    await db.update(categories).set({ name: category!.name }).where(eq(categories.id, categoryId));
    actor = IT_A;
  }
});

it.each([false, true])('stages/complete wajib fase asal; multipart=%s', async multipart => {
  actor = PM;
  const id = await seedTicket({ phase: 'Diakui' });
  const fromPhase = (await getTicketById(id))!.phase!.id;
  const post = (from?: string) => {
    const data: Record<string, string> = { action: 'NEXT_PHASE', ...(from ? { from_phase: from } : {}) };
    const form = new FormData();
    for (const [key, value] of Object.entries(data)) form.append(key, value);
    return fetch(`${url}/tickets/${id}/stages/complete`, { method: 'POST', ...(multipart ? { body: form } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }) });
  };
  try {
    expect((await post()).status).toBe(400);
    expect((await post(fromPhase)).status).toBe(200);
    expect((await post(fromPhase)).status).toBe(409);
    expect((await getTicketById(id))!.phase!.name).toBe('Dikerjakan');
  } finally { actor = IT_A; }
});

it('metadata dan multipart memakai guard bukti awal sama, termasuk pemilik IT', async () => {
  const id = await seedTicket({ phase: 'Baru', requester: IT_A });
  const post = (body: Record<string, unknown>) => fetch(`${url}/tickets/${id}/attachments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_name: 'proof.txt', file_size: '1 KB', file_path: '/api/uploads/proof.txt', ...body }),
  });
  actor = IT_A;
  const rejected: Record<string, string>[] = [{ stage: 'Baru', visibility: 'INTERNAL_ONLY' }, { stage: 'Dikerjakan' }, {}];
  for (const fields of rejected) {
    expect((await post(fields)).status).toBe(409);
    expect((await upload({ ticketId: id, ...fields })).status).toBe(409);
  }
  actor = IT_B;
  expect((await post({ stage: 'Baru' })).status).toBe(409);
  expect((await upload({ ticketId: id, stage: 'Baru' })).status).toBe(409);
  actor = IT_A;
  for (const body of [{ visibility: 'NOPE' }, { file_name: '' }, { file_name: 'x'.repeat(256) }, { file_size: 12 }, { file_size: 'x'.repeat(51) }, { file_path: 'x'.repeat(501) }, { stage: 'x'.repeat(51) }]) {
    expect((await post({ stage: 'Baru', ...body })).status).toBe(400);
  }
  expect(await db.select().from(files).where(eq(files.ticketId, id))).toHaveLength(0);
  expect((await post({ stage: 'Baru' })).status).toBe(200);
  expect((await upload({ ticketId: id, stage: 'Baru' })).status).toBe(200);
  expect(await db.select().from(files).where(eq(files.ticketId, id))).toHaveLength(2);
  actor = REQ;
  const own = await seedTicket({ phase: 'Baru', requester: REQ });
  expect((await fetch(`${url}/tickets/${own}/attachments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: 'Baru', file_name: 'proof.txt' }),
  })).status).toBe(200);
});

it('MCP create + bukti awal pemilik; discovery membedakan bukti awal dari proses', async () => {
  const client = await as(IT_A);
  const created = await client.call('create_ticket', {
    title: 'Bukti awal MCP', contact: '08123456789', description: 'Bukti awal', expected_behavior: 'Tersimpan',
    category_id: categoryId, project_kendala: 'Hardware', location: 'Lantai 1', since_at: '2026-11-10 08:00',
    affected_scope: 'SATU_PENGGUNA', work_status: 'DAPAT_MENUNGGU', evidence_steps: 'Bukti', unit: 'IIE', attachmentCount: 1,
  });
  expect(created.isError, JSON.stringify(created.data)).toBe(false);
  const ticketId = created.data.id;
  const args = { ticketId, fileName: 'proof.txt', contentBase64: Buffer.from('proof').toString('base64'), stage: 'Baru' };
  const discovery = await client.call('get_allowed_actions', { ticketId });
  expect(discovery.data.actions.add_attachment).toMatchObject({ allowed: true, stages: [], initialEvidence: { allowed: true, stage: 'Baru', visibility: 'USER_VISIBLE' } });
  expect((await client.call('add_attachment', { ...args, visibility: 'INTERNAL_ONLY' })).data.status).toBe(409);
  expect((await client.call('add_attachment', { ...args, stage: 'Dikerjakan' })).data.status).toBe(409);
  expect((await client.call('add_attachment', { ...args, stage: undefined })).data.status).toBe(409);
  const other = await as(IT_B);
  expect((await other.call('get_allowed_actions', { ticketId })).data.actions.add_attachment).toMatchObject({ allowed: false, stages: [], initialEvidence: { allowed: false, stage: null } });
  expect((await other.call('add_attachment', args)).data.status).toBe(409);
  expect(await db.select().from(files).where(eq(files.ticketId, ticketId))).toHaveLength(0);
  expect((await client.call('add_attachment', args)).isError).toBe(false);
  expect(await db.select().from(files).where(eq(files.ticketId, ticketId))).toHaveLength(1);
});

async function upload(fields: Record<string, string>, count = 1) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (let i = 0; i < count; i++) form.append('files', new Blob(['evidence']), `proof-${i}.txt`);
  return fetch(url, { method: 'POST', body: form });
}

describe('POST /api/upload', () => {
  it('menolak proses awal semua layanan dan stage palsu tanpa menulis storage', async () => {
    actor = IT_A;
    for (const category of ['IT Programmer', 'Support IT', 'Pengadaan']) {
      const ticketId = await seedTicket({ category, phase: 'Baru' });
      const before = stored.length;
      expect((await upload({ ticketId })).status).toBe(409);
      expect((await upload({ ticketId, stage: 'Baru' })).status).toBe(409);
      expect((await upload({ ticketId, stage: 'Dikerjakan' })).status).toBe(409);
      expect(stored).toHaveLength(before);
      expect(await db.select().from(files).where(eq(files.ticketId, ticketId))).toHaveLength(0);
    }
  });

  it('draft inline dan bukti pemilik setelah create tetap bisa; visibilitas internal bukan bukti awal', async () => {
    actor = REQ;
    const draft = await upload({});
    expect(draft.status).toBe(200);
    expect((await draft.json()).data[0].file_url).toContain('/api/uploads/');
    const created = await createTicket(REQ, {
      title: 'Upload bukti awal', contact: '08123456789', description: 'Bukti awal', expected_behavior: 'Tersimpan',
      category_id: categoryId, project_kendala: 'Hardware', location: 'Lantai 1', since_at: '2026-11-10 08:00',
      affected_scope: 'SATU_PENGGUNA', work_status: 'DAPAT_MENUNGGU', evidence_steps: 'Bukti', unit: 'IIE',
    });
    expect((await upload({ ticketId: created.id, stage: 'Baru' })).status).toBe(200);
    expect((await upload({ ticketId: created.id, stage: 'Baru', visibility: 'INTERNAL_ONLY' })).status).toBe(403);
    expect((await upload({ ticketId: created.id })).status).toBe(403);
    expect(await db.select().from(files).where(eq(files.ticketId, created.id))).toHaveLength(1);
  });

  it('cek aktor, tiket, visibility dan stage; proses valid memakai fase aktual', async () => {
    const ticketId = await seedTicket();
    actor = null;
    expect((await upload({ ticketId })).status).toBe(401);
    actor = OTHER_REQ;
    expect((await upload({ ticketId })).status).toBe(403);
    actor = REQ;
    expect((await upload({ ticketId })).status).toBe(403);
    actor = IT_A;
    expect((await upload({ ticketId: 'missing' })).status).toBe(404);
    expect((await upload({ ticketId, visibility: 'anything' })).status).toBe(400);
    expect((await upload({ ticketId, stage: 'Baru' })).status).toBe(409);
    const response = await upload({ ticketId, visibility: 'INTERNAL_ONLY' });
    expect(response.status).toBe(200);
    expect((await response.json()).data[0]).toMatchObject({ stage: 'Dikerjakan', visibility: 'INTERNAL_ONLY' });
  });

  it('kegagalan insert kedua rollback DB dan hapus storage serta temporary files', async () => {
    actor = IT_A;
    const ticketId = await seedTicket();
    let count = 0;
    const spy = vi.spyOn(fileStorage, 'upload').mockImplementation(async (file, key) => {
      const uploaded = await trackedUpload(file, key);
      return ++count === 2 ? { ...uploaded, url: 'x'.repeat(3000) } : uploaded;
    });
    const before = stored.length;
    try {
      expect((await upload({ ticketId }, 2)).status).toBe(500);
      expect(await db.select().from(files).where(eq(files.ticketId, ticketId))).toHaveLength(0);
      const keys = stored.slice(before);
      expect(keys).toHaveLength(2);
      for (const key of keys) await expect(fs.access(path.join(process.env.UPLOAD_DIR!, key))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await fs.readdir(path.join(process.env.UPLOAD_DIR!, 'temp'))).toEqual([]);
    } finally {
      spy.mockImplementation(trackedUpload);
    }
  });
});

it('fase web list/detail sama dengan hasil MCP untuk lintas layanan', async () => {
  const ids = await Promise.all(['IT Programmer', 'Support IT', 'Pengadaan'].map(category => seedTicket({ category, phase: 'Baru' })));
  const list = await getTicketsWithRelations(inArray(tickets.id, ids));
  expect(list).toHaveLength(3);
  for (const id of ids) {
    const detail = await getTicketById(id);
    const mcp = await getTicketDetail(IT_A, id);
    const search = await searchTickets(IT_A, { q: id });
    expect(detail?.phase).toBeTruthy();
    expect(detail?.phase).toEqual(mcp.phase);
    expect(detail?.phase).toEqual(search.tickets[0]?.phase);
    expect(list.find(t => t.id === id)?.phase).toEqual(detail?.phase);
  }
});
