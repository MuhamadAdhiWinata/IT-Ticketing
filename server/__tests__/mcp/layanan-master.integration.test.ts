import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categoryPhases, tickets, slaTargets, users } from '~/server/database/schema';
import { saveCategory, deleteCategory, saveCategoryPhases, saveCategoryMembers, getCategoryMembers } from '~/server/services/layanan-master';
import { categoryPhases as listPhases } from '~/server/utils/category-phases';
import { createTicket } from '~/server/services/ticketing/create';
import { getPhases } from '~/server/services/phases';
import { seedRbac, loadRbac } from '~/server/services/rbac';
import { seedUsers, IT_A, REQ } from './helpers';

const form = (code: string) => ({ name: `L6 ${code}`, code, prefix: `TIK${code}`, item_label: 'Layanan', require_location: false, allow_guest: false, is_active: true, sort_order: 9 });
beforeAll(async () => { await seedUsers(); await seedRbac(); await loadRbac(); });

describe('L6 editor Divisi Layanan', () => {
  it('validasi kode, prefix, keunikan; seed empat fase + SLA; create tanpa master item', async () => {
    await expect(saveCategory({ ...form('LA'), code: 'a' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveCategory({ ...form('LA'), prefix: '' })).rejects.toMatchObject({ statusCode: 400 });
    const cat = await saveCategory(form('LA'));
    await expect(saveCategory({ ...form('LB'), prefix: cat.prefix })).rejects.toMatchObject({ statusCode: 409 });
    await expect(saveCategory(form('LA'))).rejects.toMatchObject({ statusCode: 409 });
    const phases = await listPhases(cat.id, true);
    expect(phases.map(p => p.name)).toEqual(['Baru', 'Diakui', 'Dikerjakan', 'Selesai']);
    expect(phases[0]!.actions[0]!.key).toBe('ACKNOWLEDGE');
    expect(await db.select().from(slaTargets).where(eq(slaTargets.categoryId, cat.id))).toHaveLength(5);
    await db.update(users).set({ unit: 'IIE' }).where(eq(users.id, IT_A.id));
    const ticket = await createTicket(IT_A, { category_id: cat.id, title: 'L6 layanan baru', description: 'Gangguan uji', expected_behavior: 'Berfungsi', contact: '08123456789', unit: 'IIE', since_at: '2026-12-01 08:00', affected_scope: 'SATU_PENGGUNA', work_status: 'DAPAT_MENUNGGU', evidence_steps: 'Langkah uji' });
    expect(ticket.ticket_number).toMatch(/^TIKLA-/);
    expect((await db.select().from(tickets).where(eq(tickets.id, ticket.id)))[0]!.phaseId).toBe(phases[0]!.id);
    await expect(deleteCategory(cat.id)).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringContaining('1 tiket') });
    const replacement = phases.map(p => ({ ...p }));
    replacement[0] = { ...phases[0]!, id: undefined } as any;
    await expect(saveCategoryPhases(cat.id, replacement)).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringContaining('Baru') });
    await expect(saveCategoryPhases(cat.id, [{ ...phases[0]!, is_active: false }, { name: 'Awal baru', is_initial: true, actions: [] }, ...phases.slice(1)])).rejects.toMatchObject({ statusCode: 409 });
    await db.update(tickets).set({ phaseId: phases[1]!.id }).where(eq(tickets.id, ticket.id));
    await expect(saveCategoryPhases(cat.id, replacement)).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringContaining('Nonaktifkan') });
    await saveCategoryPhases(cat.id, [{ ...phases[0]!, is_active: false }, { name: 'Awal baru', is_initial: true, actions: [] }, ...phases.slice(1)]);
    expect((await getPhases(cat.id))[0]!.name).toBe('Awal baru');
    expect((await listPhases(cat.id, true)).find(p => p.id === phases[0]!.id)!.is_active).toBe(false);
    const saved = await listPhases(cat.id, true);
    const flip = saved.map(p => p.id === phases[1]!.id ? { ...p, pauses_sla: true } : p);
    await expect(saveCategoryPhases(cat.id, flip)).rejects.toMatchObject({ statusCode: 409, statusMessage: expect.stringContaining('fase baru') });
  });

  it('susunan, nama unik, ID lintas layanan, kunci aksi, peran; transaksi menjaga fase lama', async () => {
    const cat = await saveCategory(form('LC'));
    const phases = await listPhases(cat.id, true);
    for (const input of [phases.slice(1), [...phases].reverse(), phases.map(p => ({ ...p, name: 'Sama' })), phases.map((p, i) => i ? p : { ...p, id: 'PH-SW-1' }), phases.map(p => ({ ...p, actions: [{ key: 'INVALID', required: false, roles: ['ADMIN'] }] })), phases.map(p => ({ ...p, actions: [{ key: 'FINISH', required: false, roles: [] }] }))]) {
      await expect(saveCategoryPhases(cat.id, input)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(await listPhases(cat.id, true)).toEqual(phases);
    await saveCategoryPhases(cat.id, phases.filter((_, i) => i !== 1));
    expect(await getPhases(cat.id)).toHaveLength(3);
    await deleteCategory(cat.id);
    expect(await db.select().from(categoryPhases).where(eq(categoryPhases.categoryId, cat.id))).toHaveLength(0);
    expect(await db.select().from(slaTargets).where(eq(slaTargets.categoryId, cat.id))).toHaveLength(0);
  });

  it('anggota IT saja; tolak duplikat dan pengguna hilang tanpa menghapus anggota lama', async () => {
    const cat = await saveCategory(form('LD'));
    const members = [{ user_id: IT_A.id, is_admin: true }];
    expect(await saveCategoryMembers(cat.id, members)).toEqual(members);
    for (const input of [[{ user_id: REQ.id, is_admin: true }], [{ user_id: 'missing', is_admin: false }], [...members, ...members]]) {
      await expect(saveCategoryMembers(cat.id, input)).rejects.toMatchObject({ statusCode: 400 });
      expect(await getCategoryMembers(cat.id)).toEqual(members);
    }
    expect(await saveCategoryMembers(cat.id, [])).toEqual([]);
    await deleteCategory(cat.id);
    await expect(getCategoryMembers(cat.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});
