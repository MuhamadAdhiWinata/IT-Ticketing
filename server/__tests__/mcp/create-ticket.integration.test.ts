import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categories, projectKendala, submodules, tickets, users, ticketPhaseLog, optionMaster, auditLogs, comments, internalNotes, notifications, mcpIdempotency } from '~/server/database/schema';
import { createTicket } from '~/server/services/ticketing/create';
import { clearOptionCache, getOptions } from '~/server/services/option-master';
import { getFormProfile } from '~/utils/formProfile';
import { seedLayanan } from '~/server/services/layanan-seed';
import { getTicketById, getTicketsWithRelations } from '~/server/utils/tickets';
import { searchTickets } from '~/server/services/ticketing/queries';
import { loadRbac, seedRbac } from '~/server/services/rbac';
import { PM, REQ, IT_A, as, closeAll, seedUsers } from './helpers';

const fixtureRef = `crt-${randomUUID()}`;
let categoryId = '';
const form = (over: Record<string, unknown> = {}) => ({
  external_ref: fixtureRef,
  title: 'CRT uji MI014', contact: '08123456789', description: 'Form MI014 gagal simpan', expected_behavior: 'Tersimpan',
  category_id: categoryId, project_kendala: 'CRT App', submodule: 'CRT Modul', location: 'L1', since_at: '2026-11-10 08:00',
  affected_scope: 'SATU_PENGGUNA', work_status: 'DAPAT_MENUNGGU', evidence_steps: '<p>klik simpan</p>', unit: 'IIE', ...over,
});

beforeAll(async () => {
  await seedUsers(); await seedRbac(); await loadRbac();
  await seedLayanan();
  const cat = (await db.select().from(categories).where(eq(categories.name, 'IT Programmer')))[0]!;
  categoryId = cat.id;
  await db.insert(projectKendala).values({ id: 'CRT-APP', categoryId: cat.id, name: 'CRT App' }).onDuplicateKeyUpdate({ set: { name: 'CRT App' } });
  await db.insert(submodules).values({ id: 'CRT-MOD', projectKendalaId: 'CRT-APP', name: 'CRT Modul' }).onDuplicateKeyUpdate({ set: { name: 'CRT Modul' } });
  await db.update(users).set({ unit: 'IIE' }).where(inArray(users.id, [PM.id, REQ.id, IT_A.id]));
});
afterAll(async () => {
  await db.transaction(async tx => {
    const ids = (await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.externalRef, fixtureRef))).map(t => t.id);
    if (ids.length) {
      for (const table of [notifications, comments, internalNotes, auditLogs, ticketPhaseLog]) {
        await tx.delete(table).where(inArray(table.ticketId, ids));
      }
      await tx.delete(tickets).where(inArray(tickets.id, ids));
    }
    await tx.delete(mcpIdempotency).where(eq(mcpIdempotency.idemKey, fixtureRef));
  });
  await db.delete(submodules).where(eq(submodules.id, 'CRT-MOD'));
  await db.delete(projectKendala).where(eq(projectKendala.id, 'CRT-APP'));
  await closeAll();
});

describe('whoami dan form schema', () => {
  it('whoami: peran dan klaim', async () => {
    const r = await (await as(PM)).call('whoami');
    expect(r.data).toMatchObject({ id: PM.id, role: 'PM' });
    expect(r.data.claims).toContain('ticket.triage');
    const q = await (await as(REQ)).call('whoami');
    expect(q.data.claims).not.toContain('it.access');
  });

  it('form schema: aplikasi dan modul dari master, enum tiket', async () => {
    const r = await (await as(IT_A)).call('get_ticket_form_schema');
    const app = r.data.categories.find((c: any) => c.name === 'IT Programmer').applications.find((a: any) => a.name === 'CRT App');
    expect(app.modules).toEqual(['CRT Modul']);
    expect(r.data.units).toContain('IIE');
    expect(r.data.work_statuses.map((o: any) => o.value)).toContain('TERGANGGU');
    expect(r.data.categories.find((c: any) => c.code === 'PD')).toMatchObject({ profile: getFormProfile('PD'), required: expect.arrayContaining(['request_kind', 'request_nature', 'attachmentCount']) });
  });
});

describe('create_ticket', () => {
  it('MCP menolak category_id kosong dan nama kategori legacy', async () => {
    const caller = await as(IT_A);
    for (const body of [form({ category_id: undefined }), form({ category: 'IT Programmer' })]) {
      expect((await caller.call('create_ticket', body)).isError).toBe(true);
    }
  });
  it('profile shared: SW/default, SP, PD', () => {
    expect(getFormProfile('NEW')).toEqual(getFormProfile('SW'));
    expect(getFormProfile('SP')).toEqual({ isProcurement: false, requiresExpectedBehavior: false, requiresIncidentFields: true });
    expect(getFormProfile('PD')).toEqual({ isProcurement: true, requiresExpectedBehavior: false, requiresIncidentFields: false });
  });

  it('category_id follows renamed master and prefix; exact legacy name only; HTTP also checks app and module', async () => {
    const [sw] = await db.select().from(categories).where(eq(categories.code, 'SW'));
    await db.update(categories).set({ name: 'Software Admin', prefix: 'TIKADMIN' }).where(eq(categories.id, sw!.id));
    try {
      const created = await createTicket(IT_A, form({ category_id: sw!.id }), { strict: false });
      expect(created.ticket_number).toMatch(/^TIKADMIN-/);
      const [row] = await db.select().from(tickets).where(eq(tickets.id, created.id));
      expect(row).toMatchObject({ categoryId: sw!.id });
      expect((await getTicketById(created.id))!.category).toBe('Software Admin');
      await db.update(categories).set({ name: 'Software Rename Kedua' }).where(eq(categories.id, sw!.id));
      expect((await getTicketsWithRelations(eq(tickets.id, created.id)))[0]!.category).toBe('Software Rename Kedua');
      expect((await searchTickets(IT_A, { q: created.id, category_id: sw!.id })).tickets[0]!.category).toBe('Software Rename Kedua');
      expect((await searchTickets(IT_A, { q: created.id, category_id: 'tidak-ada' })).tickets).toEqual([]);
      await expect(createTicket(IT_A, form({ category_id: undefined }), { strict: false })).rejects.toMatchObject({ statusCode: 400 });
      await expect(createTicket(IT_A, form({ category: 'software admin' }))).rejects.toMatchObject({ statusCode: 400 });
      await expect(createTicket(IT_A, form({ category_id: sw!.id, project_kendala: 'Missing' }), { strict: false })).rejects.toMatchObject({ statusCode: 400 });
      await expect(createTicket(IT_A, form({ category_id: sw!.id, submodule: 'Missing' }), { strict: false })).rejects.toMatchObject({ statusCode: 400 });
      await db.update(categories).set({ isActive: 0 }).where(eq(categories.id, sw!.id));
      await expect(createTicket(IT_A, form({ category_id: sw!.id }))).rejects.toMatchObject({ statusCode: 400 });
    } finally {
      await db.update(categories).set({ name: sw!.name, prefix: sw!.prefix, isActive: sw!.isActive }).where(eq(categories.id, sw!.id));
    }
  });

  it('master scoped options shared by discovery and create; disabled FORM and account unit fail clearly', async () => {
    const [sw] = await db.select().from(categories).where(eq(categories.code, 'SW'));
    await getOptions(sw!.id);
    await db.insert(optionMaster).values({ id: 'CRT-SCOPE', groupKey: 'AFFECTED_SCOPE', value: 'CUSTOM', label: 'Pilihan admin', categoryId: sw!.id, isActive: 1 });
    clearOptionCache();
    try {
      const w = await as(IT_A);
      expect((await w.call('create_ticket', form())).isError).toBe(true);
      expect((await w.call('create_ticket', form({ affected_scope: 'CUSTOM' }))).isError).toBe(false);
      const schema = await w.call('get_ticket_form_schema');
      expect(schema.data.categories.find((c: any) => c.id === sw!.id).options.AFFECTED_SCOPE.map((o: any) => o.value)).toEqual(['CUSTOM']);
      await db.update(optionMaster).set({ isActive: 0 }).where(eq(optionMaster.id, 'CRT-SCOPE'));
      clearOptionCache();
      await expect(createTicket(IT_A, form({ affected_scope: 'CUSTOM' }))).rejects.toMatchObject({ statusCode: 400 });
      await db.delete(optionMaster).where(eq(optionMaster.id, 'CRT-SCOPE'));
      await db.insert(optionMaster).values({ id: 'CRT-CHANNEL', groupKey: 'CHANNEL', value: 'DM', label: 'DM', categoryId: sw!.id, isActive: 1 });
      clearOptionCache();
      await expect(createTicket(IT_A, form({ channel: 'DM' }))).rejects.toThrow('channel:');
      await db.delete(optionMaster).where(eq(optionMaster.id, 'CRT-CHANNEL'));
      await db.insert(optionMaster).values({ id: 'CRT-UNIT', groupKey: 'UNIT', value: 'OTHER', label: 'Other', categoryId: sw!.id, isActive: 1 });
      clearOptionCache();
      await expect(createTicket(IT_A, form({ unit: 'OTHER' }))).rejects.toThrow('Unit akun');
    } finally {
      await db.delete(optionMaster).where(inArray(optionMaster.id, ['CRT-SCOPE', 'CRT-CHANNEL', 'CRT-UNIT']));
      clearOptionCache();
    }
  });

  it('PD requires master request options, text and attachment; persists new fields without incident fields', async () => {
    const [pd] = await db.select().from(categories).where(eq(categories.code, 'PD'));
    const body = { external_ref: fixtureRef, title: 'CRT pengadaan', contact: '+62 812-3456-7890', contact_email: 'pemohon@example.com', category_id: pd!.id, description: '<p>2 laptop</p>', request_kind: 'PENGADAAN', request_nature: 'BARU', attachmentCount: 1 };
    const w = await as(IT_A);
    const r = await w.call('create_ticket', body);
    expect(r.isError, JSON.stringify(r.data)).toBe(false);
    const detail = await w.call('get_ticket', { ticketId: r.data.id });
    expect(detail.data).toMatchObject({ category_id: pd!.id, contact_email: body.contact_email, request_kind: 'PENGADAAN', request_nature: 'BARU', since_at: null, expected_behavior: null, work_status: null });
    for (const over of [{ attachmentCount: 0 }, { request_kind: 'NOPE' }, { request_nature: undefined }, { description: '<p>&nbsp;</p>' }]) {
      expect((await w.call('create_ticket', { ...body, ...over })).isError).toBe(true);
    }
    await db.insert(projectKendala).values({ id: 'CRT-PD-APP', categoryId: pd!.id, name: 'Laptop' });
    try {
      await expect(createTicket(IT_A, body)).rejects.toThrow('project_kendala:');
      expect((await w.call('create_ticket', { ...body, project_kendala: 'Laptop' })).isError).toBe(false);
    } finally { await db.delete(projectKendala).where(eq(projectKendala.id, 'CRT-PD-APP')); }
  });

  it('SP optional expected behavior, required location; SW mandatory incident fields and rich evidence', async () => {
    const [sp] = await db.select().from(categories).where(eq(categories.code, 'SP'));
    await db.insert(projectKendala).values({ id: 'CRT-SP-APP', categoryId: sp!.id, name: 'Jaringan' });
    try {
      const body = form({ category_id: sp!.id, project_kendala: 'Jaringan', submodule: undefined, expected_behavior: undefined, location: 'L1' });
      expect((await (await as(IT_A)).call('create_ticket', body)).isError).toBe(false);
      await expect(createTicket(IT_A, { ...body, location: '' })).rejects.toThrow('location:');
      for (const over of [{ expected_behavior: '' }, { since_at: undefined }, { affected_scope: 'NOPE' }, { work_status: 'TERGANGGU' }, { evidence_steps: '<p>&nbsp;</p>' }]) {
        await expect(createTicket(IT_A, form(over))).rejects.toMatchObject({ statusCode: 400 });
      }
      expect((await (await as(IT_A)).call('create_ticket', form({ evidence_steps: '<p><img src="/a.png"></p>' }))).isError).toBe(false);
    } finally { await db.delete(projectKendala).where(eq(projectKendala.id, 'CRT-SP-APP')); }
  });

  it('membuat tiket DRAFT diterbitkan atas nama pemanggil, lalu bisa dicari lewat isi dan filter', async () => {
    const w = await as(IT_A);
    const r = await w.call('create_ticket', form());
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({ issued: true, requested_by: IT_A.id, channel: 'FORM' });
    const [ticket] = await db.select().from(tickets).where(eq(tickets.id, r.data.id));
    const logs = await db.select().from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, r.data.id));
    expect(ticket?.categoryId).toBeTruthy();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ phaseId: ticket?.phaseId, leftAt: null, by: IT_A.id });

    const found = await w.call('search_tickets', { q: 'MI014', project_kendala: 'CRT App', submodule: 'CRT Modul' });
    expect(found.data.tickets.map((t: any) => t.id)).toContain(r.data.id);
    const none = await w.call('search_tickets', { q: 'MI014', project_kendala: 'Lain' });
    expect(none.data.tickets).toHaveLength(0);
  });

  it('aplikasi/modul di luar master ditolak; field wajib dicek', async () => {
    const w = await as(IT_A);
    expect((await w.call('create_ticket', form({ project_kendala: 'Ngawur' }))).isError).toBe(true);
    expect((await w.call('create_ticket', form({ submodule: 'Ngawur' }))).isError).toBe(true);
    expect((await w.call('create_ticket', form({ work_status: 'TERGANGGU' }))).isError).toBe(true);
    expect((await w.call('create_ticket', form({ evidence_steps: undefined }))).isError).toBe(true);
  });

  it('idempotencyKey: kirim ulang tidak membuat tiket ganda', async () => {
    const w = await as(IT_A);
    const key = fixtureRef;
    const a = await w.call('create_ticket', form({ title: 'CRT idem', idempotencyKey: key }));
    const b = await w.call('create_ticket', form({ title: 'CRT idem', idempotencyKey: key }));
    expect(b.data.id).toBe(a.data.id);
    expect(b.data.idempotent_replay).toBe(true);
  });

  it('atas nama hanya untuk intake; non-intake diabaikan', async () => {
    const pm = await (await as(PM)).call('create_ticket', form({ title: 'CRT behalf', behalfUserId: REQ.id }));
    expect(pm.data).toMatchObject({ requested_by: REQ.id, created_by: PM.id });
    const w = await (await as(IT_A)).call('create_ticket', form({ title: 'CRT behalf2', behalfUserId: REQ.id }));
    expect(w.data.requested_by).toBe(IT_A.id);
  });

  it('parentTicketId menautkan tiket; link_tickets mengubah dan menghapus tautan', async () => {
    const w = await as(IT_A);
    const parent = await w.call('create_ticket', form({ title: 'CRT induk' }));
    const child = await w.call('create_ticket', form({ title: 'CRT anak', parentTicketId: parent.data.id }));
    const other = await w.call('create_ticket', form({ title: 'CRT lain' }));
    const ref = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0]!.referencedTicketId;
    expect(await ref(child.data.id)).toBe(parent.data.id);

    expect((await w.call('link_tickets', { ticketId: child.data.id, referencedTicketId: other.data.id })).isError).toBe(false);
    expect(await ref(child.data.id)).toBe(other.data.id);
    expect((await w.call('link_tickets', { ticketId: child.data.id })).isError).toBe(false);
    expect(await ref(child.data.id)).toBeNull();

    expect((await w.call('link_tickets', { ticketId: child.data.id, referencedTicketId: child.data.id })).isError).toBe(true);
    expect((await w.call('link_tickets', { ticketId: child.data.id, referencedTicketId: 'TCK-TIDAK-ADA' })).isError).toBe(true);
    expect((await (await as(REQ)).call('link_tickets', { ticketId: child.data.id, referencedTicketId: other.data.id })).isError).toBe(true);
    expect((await w.call('create_ticket', form({ parentTicketId: 'TCK-TIDAK-ADA' }))).isError).toBe(true);
  });
});

describe('catatan panjang', () => {
  it('komentar dan catatan internal menerima sampai 20000 karakter', async () => {
    const w = await as(IT_A);
    const t = await w.call('create_ticket', form({ title: 'CRT panjang' }));
    expect((await w.call('add_internal_note', { ticketId: t.data.id, note: 'x'.repeat(5000) })).isError).toBe(false);
    expect((await w.call('add_comment', { ticketId: t.data.id, message: 'x'.repeat(5000) })).isError).toBe(false);
  });
});
