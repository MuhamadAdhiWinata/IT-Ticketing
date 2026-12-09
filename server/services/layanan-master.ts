import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '~/server/database/client';
import { categories, categoryPhases, phaseActions, projectKendala, submodules, slaTargets, ticketPhaseLog, tickets, userLayanan, users } from '~/server/database/schema';
import { ACTION_KEYS, ACTION_ROLES, LAYANAN_PRESETS, validatePhaseLayout } from '~/utils/phaseSpec';
import { DEFAULT_SLA_TARGETS } from '~/utils/slaCalc';
import { CLAIM, roleHas } from '~/utils/permissions';
import { fail, newId, parse } from './ticketing/common';
import { clearPhaseCache } from './phases';

const Flag = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean);
const CategorySchema = z.object({
  name: z.string().trim().min(1).max(255),
  code: z.string().regex(/^[A-Z]{2,10}$/, 'Kode harus 2–10 huruf besar'),
  prefix: z.string().regex(/^[A-Z0-9]{1,10}$/, 'Prefix wajib 1–10 huruf besar atau angka'),
  item_label: z.string().trim().min(1).max(50),
  require_location: Flag, allow_guest: Flag, is_active: Flag,
  sort_order: z.number().int().min(0).max(2147483647),
});

export async function saveCategory(input: unknown, id?: string) {
  const v = parse(CategorySchema, input);
  const categoryId = id ?? newId('CAT');
  await db.transaction(async tx => {
    const rows = await tx.select().from(categories).for('update');
    if (id && !rows.some(c => c.id === id)) fail(404, 'Divisi Layanan tidak ditemukan');
    if (rows.some(c => c.id !== id && (c.code === v.code || c.prefix === v.prefix || c.name.toLowerCase() === v.name.toLowerCase()))) {
      fail(409, 'Nama, kode, atau prefix Divisi Layanan sudah dipakai');
    }
    const values = { name: v.name, code: v.code, prefix: v.prefix, itemLabel: v.item_label, requireLocation: +v.require_location,
      allowGuest: +v.allow_guest, isActive: +v.is_active, sortOrder: v.sort_order };
    if (id) await tx.update(categories).set(values).where(eq(categories.id, id));
    else {
      await tx.insert(categories).values({ id: categoryId, ...values });
      for (const [sortOrder, p] of LAYANAN_PRESETS.find(p => p.code === 'SP')!.phases.entries()) {
        const phaseId = newId('PH');
        await tx.insert(categoryPhases).values({ id: phaseId, categoryId, name: p.name, sortOrder,
          isInitial: +!!p.isInitial, isFinal: +!!p.isFinal, pausesSla: +!!p.pausesSla, isActive: 1 });
        if (p.actions.length) await tx.insert(phaseActions).values(p.actions.map(a => ({ phaseId, actionKey: a.key, required: +!!a.required, allowedRoles: a.roles })));
      }
      await tx.insert(slaTargets).values(DEFAULT_SLA_TARGETS.map(t => ({ categoryId, priorityId: t.priority_id,
        responseHours: t.response_hours, resolutionHours: t.resolution_hours, coverage: t.coverage })));
    }
  });
  clearPhaseCache();
  return (await db.select().from(categories).where(eq(categories.id, categoryId)))[0]!;
}

export async function deleteCategory(id: string) {
  await db.transaction(async tx => {
    const [category] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
    if (!category) fail(404, 'Divisi Layanan tidak ditemukan');
    const used = await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.categoryId, id));
    if (used.length) fail(409, `Divisi Layanan "${category.name}" masih memiliki ${used.length} tiket. Nonaktifkan layanan, bukan hapus.`);
    const items = await tx.select({ id: projectKendala.id }).from(projectKendala).where(eq(projectKendala.categoryId, id));
    if (items.length) {
      await tx.delete(submodules).where(inArray(submodules.projectKendalaId, items.map(p => p.id)));
      await tx.delete(projectKendala).where(eq(projectKendala.categoryId, id));
    }
    await tx.delete(categories).where(eq(categories.id, id));
  });
  clearPhaseCache();
}

const PhasesSchema = z.array(z.object({
  id: z.string().min(1).max(50).optional(), name: z.string().trim().min(1).max(100),
  is_initial: Flag.default(false), is_final: Flag.default(false), pauses_sla: Flag.default(false), is_active: Flag.default(true),
  actions: z.array(z.object({ key: z.enum(ACTION_KEYS), required: Flag, roles: z.array(z.enum(ACTION_ROLES)).min(1).max(3) })).max(ACTION_KEYS.length),
})).min(3).max(100).superRefine((phases, ctx) => {
  const error = validatePhaseLayout(phases.filter(p => p.is_active).map(p => ({ isInitial: p.is_initial, isFinal: p.is_final })));
  if (error) ctx.addIssue({ code: 'custom', message: error });
  if (new Set(phases.map(p => p.name.toLowerCase())).size !== phases.length) ctx.addIssue({ code: 'custom', message: 'Nama fase harus unik' });
  const ids = phases.flatMap(p => p.id ? [p.id] : []);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'ID fase tidak boleh ganda' });
  for (const p of phases) {
    if (new Set(p.actions.map(a => a.key)).size !== p.actions.length) ctx.addIssue({ code: 'custom', message: `Aksi fase ${p.name} tidak boleh ganda` });
    if (p.actions.some(a => new Set(a.roles).size !== a.roles.length)) ctx.addIssue({ code: 'custom', message: `Peran aksi fase ${p.name} tidak boleh ganda` });
  }
});

export async function saveCategoryPhases(categoryId: string, input: unknown) {
  const phases = parse(PhasesSchema, input);
  await db.transaction(async tx => {
    const [category] = await tx.select().from(categories).where(eq(categories.id, categoryId)).for('update');
    if (!category) fail(404, 'Divisi Layanan tidak ditemukan');
    const old = await tx.select().from(categoryPhases).where(eq(categoryPhases.categoryId, categoryId)).for('update');
    for (const p of phases) if (p.id && !old.some(o => o.id === p.id)) fail(400, 'ID fase bukan milik Divisi Layanan ini');
    for (const p of old) {
      const next = phases.find(n => n.id === p.id);
      const flagsChanged = !!next && (+next.is_initial !== p.isInitial || +next.is_final !== p.isFinal || +next.pauses_sla !== p.pausesSla);
      if (next?.is_active && !flagsChanged) continue;
      const current = await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.phaseId, p.id));
      const history = !next || flagsChanged ? await tx.select({ id: ticketPhaseLog.ticketId }).from(ticketPhaseLog).where(eq(ticketPhaseLog.phaseId, p.id)) : [];
      const count = new Set([...current, ...history].map(t => t.id)).size;
      // Flag fase terpakai mengubah arti riwayat (SLA, selesai/berjalan); perubahan makna = fase baru.
      if (count && flagsChanged) fail(409, `Fase "${p.name}" dipakai ${count} tiket. Sifat Awal/Akhir/Jeda SLA tidak dapat diubah; buat fase baru.`);
      if (next?.is_active) continue;
      if (count) fail(409, next
        ? `Fase "${p.name}" masih menjadi fase sekarang ${count} tiket. Pindahkan tiket sebelum menonaktifkan fase.`
        : `Fase "${p.name}" dipakai ${count} tiket. Nonaktifkan (is_active=0), bukan hapus.`);
      if (!next) await tx.delete(categoryPhases).where(eq(categoryPhases.id, p.id));
    }
    for (const [sortOrder, p] of phases.entries()) {
      const id = p.id ?? newId('PH');
      const values = { categoryId, name: p.name, sortOrder, isInitial: +p.is_initial, isFinal: +p.is_final, pausesSla: +p.pauses_sla, isActive: +p.is_active };
      if (p.id) await tx.update(categoryPhases).set(values).where(eq(categoryPhases.id, id));
      else await tx.insert(categoryPhases).values({ id, ...values });
      await tx.delete(phaseActions).where(eq(phaseActions.phaseId, id));
      if (p.actions.length) await tx.insert(phaseActions).values(p.actions.map(a => ({ phaseId: id, actionKey: a.key, required: +a.required, allowedRoles: a.roles })));
    }
  });
  clearPhaseCache();
}

const MembersSchema = z.array(z.object({ user_id: z.string().min(1).max(50), is_admin: Flag })).max(1000)
  .refine(members => new Set(members.map(m => m.user_id)).size === members.length, 'Anggota tidak boleh ganda');

export async function getCategoryMembers(categoryId: string) {
  const [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
  if (!category) fail(404, 'Divisi Layanan tidak ditemukan');
  const members = await db.select().from(userLayanan).where(eq(userLayanan.categoryId, categoryId));
  return members.map(m => ({ user_id: m.userId, is_admin: !!m.isAdmin }));
}

export async function saveCategoryMembers(categoryId: string, input: unknown) {
  const members = parse(MembersSchema, input);
  await db.transaction(async tx => {
    const [category] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId)).for('update');
    if (!category) fail(404, 'Divisi Layanan tidak ditemukan');
    if (members.length) {
      const found = await tx.select().from(users).where(inArray(users.id, members.map(m => m.user_id))).for('update');
      if (found.length !== members.length || found.some(u => !roleHas(u.role, CLAIM.IT))) fail(400, 'Anggota layanan harus pengguna dengan klaim it.access');
    }
    await tx.delete(userLayanan).where(eq(userLayanan.categoryId, categoryId));
    if (members.length) await tx.insert(userLayanan).values(members.map(m => ({ categoryId, userId: m.user_id, isAdmin: +m.is_admin })));
  });
  return getCategoryMembers(categoryId);
}
