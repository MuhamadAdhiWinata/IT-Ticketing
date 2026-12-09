import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { createApp, createRouter, toNodeListener } from 'h3';
import { createHash } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { auditLogs, categories, companies, divisions, files, notifications, projectKendala, tickets, ticketPhaseLog, users } from '~/server/database/schema';
import { seedLayanan } from '~/server/services/layanan-seed';
import { seedUsers } from './helpers';
import { seedRbac, loadRbac } from '~/server/services/rbac';
import createHandler from '~/server/api/public/tickets/index.post';
import readHandler from '~/server/api/public/tickets/[nomor].get';
import formHandler from '~/server/api/public/form.get';
import { ensureGuestUser, GUEST_ID } from '~/server/services/guest-user';
import { serializeTicket } from '~/server/utils/serialize';
import { clientIp } from '~/server/utils/public-rate-limit';

let server: Server; let base = ''; let sp = ''; let pd = ''; let ip = 0;
const numbers: string[] = [];
const form = (over: Record<string, unknown> = {}) => ({
  guest_name: 'Pelapor pengujian', contact: '+62 812-3456-7890', contact_email: 'guest@example.test',
  division_id: 'GUEST-DIV', category_id: sp, project_kendala: 'Guest Kendala', unit: 'IIE', title: 'GUEST pengujian', description: 'Koneksi gagal',
  location: 'L1', since_at: '2026-12-09T08:00', affected_scope: 'SATU_PENGGUNA', work_status: 'DAPAT_MENUNGGU', evidence_steps: 'Buka aplikasi', ...over,
});
const post = (body: unknown, address = `test-${++ip}`) => fetch(`${base}/api/public/tickets`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': address }, body: JSON.stringify(body) });
async function create(over = {}) {
  const response = await post(form(over));
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  numbers.push(body.number);
  return body;
}
beforeAll(async () => {
  await seedUsers(); await seedRbac(); await loadRbac(); await seedLayanan();
  sp = (await db.select().from(categories).where(eq(categories.code, 'SP')))[0]!.id;
  pd = (await db.select().from(categories).where(eq(categories.code, 'PD')))[0]!.id;
  await db.insert(projectKendala).values({ id: 'GUEST-APP', categoryId: sp, name: 'Guest Kendala' });
  await db.update(categories).set({ allowGuest: 1 }).where(inArray(categories.id, [sp, pd]));
  await db.insert(companies).values({ id: 'GUEST-CO', name: 'Guest Test' });
  await db.insert(divisions).values({ id: 'GUEST-DIV', companyId: 'GUEST-CO', name: 'Divisi pengujian' });
  const router = createRouter().get('/api/public/form', formHandler).post('/api/public/tickets', createHandler).get('/api/public/tickets/:nomor', readHandler);
  server = createServer(toNodeListener(createApp().use(router)));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  const ids = (await db.select({ id: tickets.id }).from(tickets).where(inArray(tickets.ticketNumber, numbers))).map(t => t.id);
  if (ids.length) {
    for (const table of [files, notifications, auditLogs, ticketPhaseLog]) await db.delete(table).where(inArray(table.ticketId, ids));
    await db.delete(tickets).where(inArray(tickets.id, ids));
  }
  await db.update(categories).set({ allowGuest: 0 }).where(inArray(categories.id, [sp, pd]));
  await db.delete(divisions).where(eq(divisions.id, 'GUEST-DIV'));
  await db.delete(companies).where(eq(companies.id, 'GUEST-CO'));
  await db.delete(projectKendala).where(eq(projectKendala.id, 'GUEST-APP'));
});

describe('API tiket tamu', () => {
  it('form hanya layanan tamu aktif, profil, master dan tanpa akun internal', async () => {
    const response = await fetch(`${base}/api/public/form`);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.categories.map((c: any) => c.id)).toEqual(expect.arrayContaining([sp, pd]));
    expect(JSON.stringify(body)).not.toMatch(/password|email|user_id/);
    expect(body.categories.find((c: any) => c.id === pd).profile.isProcurement).toBe(true);
  });
  it('create, fase awal, log, notifikasi, hash token dan field triase diabaikan', async () => {
    const result = await create({ priority: 'CRITICAL', impact: 'SEMUA', urgency: 'SEGERA', impact_id: 'I1', urgency_id: 'U1', behalfUserId: 'T-PM', shouldIssue: false });
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.track_url).toContain(result.token);
    const [row] = await db.select().from(tickets).where(eq(tickets.ticketNumber, result.number));
    expect(row).toMatchObject({ requestedBy: GUEST_ID, guestName: 'Pelapor pengujian', guestContact: '+62 812-3456-7890', priority: 'MEDIUM', impact: null, urgency: null, requestedByDept: 'Divisi pengujian', trackTokenHash: createHash('sha256').update(result.token).digest('hex') });
    expect(row!.trackTokenHash).not.toBe(result.token);
    expect(serializeTicket({ ...row, requester: { name: 'Tamu' }, creator: { name: 'Tamu' }, phaseLog: [] })).toMatchObject({ requestedByName: 'Pelapor pengujian', created_by_name: 'Pelapor pengujian' });
    expect(row!.issuedAt).toBeTruthy();
    expect(await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, row!.id))).toHaveLength(1);
    expect((await db.select().from(notifications).where(eq(notifications.ticketId, row!.id))).length).toBeGreaterThan(0);
  });
  it('header IP hanya dipercaya dari proxy lokal', () => {
    const ev = (remoteAddress: string) => ({ node: { req: { socket: { remoteAddress }, headers: { 'cf-connecting-ip': '1.2.3.4' } } }, headers: new Headers({ 'cf-connecting-ip': '1.2.3.4' }) }) as any;
    expect(clientIp(ev('192.168.1.50'))).toBe('192.168.1.50');
    expect(clientIp(ev('172.18.0.1'))).toBe('1.2.3.4');
    expect(clientIp(ev('::ffff:127.0.0.1'))).toBe('1.2.3.4');
  });
  it('layanan tertutup/nonaktif 404; honeypot 400', async () => {
    const [sw] = await db.select().from(categories).where(eq(categories.code, 'SW'));
    expect((await post(form({ category_id: sw!.id }))).status).toBe(404);
    await db.update(categories).set({ isActive: 0 }).where(eq(categories.id, sp));
    try { expect((await post(form())).status).toBe(404); }
    finally { await db.update(categories).set({ isActive: 1 }).where(eq(categories.id, sp)); }
    expect((await post(form({ website: 'bot' }))).status).toBe(400);
  });
  it('token benar hanya field publik; salah/kosong/tiket hilang 404', async () => {
    const result = await create();
    const response = await fetch(`${base}/api/public/tickets/${result.number}?k=${result.token}`);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(body).sort()).toEqual(['number', 'title', 'layanan', 'phase', 'outcome', 'created_at', 'phase_log'].sort());
    expect(Object.keys(body.phase).sort()).toEqual(['is_final', 'name']);
    expect(Object.keys(body.phase_log[0]).sort()).toEqual(['entered_at', 'left_at', 'name']);
    expect(JSON.stringify(body)).not.toMatch(/contact|internal|worker|guest_name|token|email/);
    for (const path of [`${result.number}`, `${result.number}?k=${'A'.repeat(43)}`, `missing?k=${result.token}`]) expect((await fetch(`${base}/api/public/tickets/${path}`)).status).toBe(404);
  });
  it('GUEST idempoten, tidak punya password valid atau role IT', async () => {
    await Promise.all([ensureGuestUser(), ensureGuestUser()]);
    const rows = await db.select().from(users).where(eq(users.id, GUEST_ID));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'GUEST', passwordHash: '!disabled' });
  });
  it('POST 5/10 menit dan GET 60/10 menit per IP', async () => {
    for (let i = 0; i < 5; i++) expect((await post(form({ website: 'bot' }), 'rate-post')).status).toBe(400);
    expect((await post(form(), 'rate-post')).status).toBe(429);
    for (let i = 0; i < 60; i++) expect((await fetch(`${base}/api/public/tickets/missing`, { headers: { 'x-forwarded-for': 'rate-get, proxy' } })).status).toBe(404);
    const blocked = await fetch(`${base}/api/public/form`, { headers: { 'x-forwarded-for': 'rate-get, other' } });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
  });
  it('Pengadaan wajib lampiran nyata, multipart sukses, maksimal tiga berkas', async () => {
    const payload = form({ category_id: pd, project_kendala: '', request_kind: 'PENGADAAN', request_nature: 'BARU', attachmentCount: 1 });
    expect((await post(payload)).status).toBe(400);
    for (const count of [1, 4]) {
      const data = new FormData();
      for (const [key, value] of Object.entries(payload)) data.append(key, String(value));
      for (let i = 0; i < count; i++) data.append('files', new Blob(['spesifikasi']), `spesifikasi-${i}.txt`);
      const response = await fetch(`${base}/api/public/tickets`, { method: 'POST', headers: { 'cf-connecting-ip': `multipart-${count}` }, body: data });
      const result = await response.json();
      expect(response.status, JSON.stringify(result)).toBe(count === 1 ? 200 : 400);
      if (count === 1) numbers.push(result.number);
    }
  });
});
