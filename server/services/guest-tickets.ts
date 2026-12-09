import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '~/server/database/client';
import { categories, categoryPhases, divisions, projectKendala, submodules, ticketPhaseLog, tickets } from '~/server/database/schema';
import { getOptions } from './option-master';
import { getFormProfile } from '~/utils/formProfile';
import { ensureGuestUser, GUEST_ID } from './guest-user';
import { createTicket } from './ticketing/create';
import { fail, inTx, nowTs, parse, withFileCleanup, type UploadInput } from './ticketing/common';
import { insertAttachments } from './ticketing/attachments';
import { initialPhase } from './phases';
import { CreateTicketSchema } from '~/server/utils/validate';

const GuestSchema = z.object({
  guest_name: z.string().trim().min(1, 'Nama wajib diisi').max(255),
  contact: CreateTicketSchema.shape.contact,
  division_id: z.string().min(1, 'Divisi Pemohon wajib dipilih').max(50),
  category_id: z.string().min(1).max(50),
  website: z.string().max(0, 'Permintaan tidak valid').optional(),
});

export async function guestForm() {
  const layanan = await db.select().from(categories).where(and(eq(categories.allowGuest, 1), eq(categories.isActive, 1))).orderBy(asc(categories.sortOrder));
  return {
    divisions: await db.select({ id: divisions.id, name: divisions.name }).from(divisions).orderBy(asc(divisions.name)),
    categories: await Promise.all(layanan.map(async c => {
      const options = await getOptions(c.id);
      const groups = getFormProfile(c.code).isProcurement ? ['UNIT', 'CHANNEL', 'REQUEST_KIND', 'REQUEST_NATURE'] : ['UNIT', 'CHANNEL', 'AFFECTED_SCOPE', 'WORK_STATUS'];
      const apps = await db.select().from(projectKendala).where(eq(projectKendala.categoryId, c.id));
      return {
        id: c.id, name: c.name, code: c.code, item_label: c.itemLabel, require_location: !!c.requireLocation,
        profile: getFormProfile(c.code),
        options: Object.fromEntries(groups.map(g => [g, (options[g] ?? []).filter(o => o.is_active).map(o => ({ value: o.value, label: o.label }))])),
        applications: await Promise.all(apps.map(async a => ({ name: a.name, modules: (await db.select({ name: submodules.name }).from(submodules).where(eq(submodules.projectKendalaId, a.id))).map(m => m.name) }))),
      };
    })),
  };
}

export async function createGuestTicket(input: unknown, uploads: UploadInput[] = []) {
  const v = parse(GuestSchema, input);
  const [category] = await db.select().from(categories).where(and(eq(categories.id, v.category_id), eq(categories.allowGuest, 1), eq(categories.isActive, 1)));
  if (!category) fail(404, 'Divisi Layanan tidak ditemukan');
  const [division] = await db.select().from(divisions).where(eq(divisions.id, v.division_id));
  if (!division) fail(400, 'Divisi Pemohon tidak ditemukan');
  if (uploads.length > 3) fail(400, 'Maksimal 3 lampiran');
  await ensureGuestUser();
  const actor = { id: GUEST_ID, name: v.guest_name, role: 'GUEST' };
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const body = parse(CreateTicketSchema, { ...(input as Record<string, unknown>), priority: 'MEDIUM', behalfUserId: undefined, shouldIssue: true, channel: 'FORM', attachmentCount: uploads.length });
  return withFileCleanup(track => inTx(undefined, async tx => {
    const created = await createTicket(actor, body, { exec: tx, guest: { name: v.guest_name, contact: v.contact, department: division.name, tokenHash } });
    if (uploads.length) await insertAttachments(tx, track, actor, created.id, (await initialPhase(category.id)).name, 'USER_VISIBLE', nowTs(), uploads.map(f => ({ ...f, visibility: 'USER_VISIBLE' })));
    return { number: created.ticket_number, token, track_url: `/lacak-tiket?n=${encodeURIComponent(created.ticket_number)}&k=${token}` };
  }));
}

export async function getGuestTicket(number: string, token: unknown) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) fail(404, 'Tiket tidak ditemukan');
  const [ticket] = await db.select().from(tickets).where(eq(tickets.ticketNumber, number));
  const supplied = createHash('sha256').update(token).digest();
  const stored = Buffer.from(ticket?.trackTokenHash ?? '0'.repeat(64), 'hex');
  if (stored.length !== supplied.length || !timingSafeEqual(supplied, stored) || !ticket?.trackTokenHash) fail(404, 'Tiket tidak ditemukan');
  const [layanan] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, ticket.categoryId!));
  const [phase] = await db.select({ name: categoryPhases.name, is_final: categoryPhases.isFinal }).from(categoryPhases).where(eq(categoryPhases.id, ticket.phaseId!));
  const log = await db.select({ name: categoryPhases.name, entered_at: ticketPhaseLog.enteredAt, left_at: ticketPhaseLog.leftAt }).from(ticketPhaseLog)
    .innerJoin(categoryPhases, eq(categoryPhases.id, ticketPhaseLog.phaseId)).where(eq(ticketPhaseLog.ticketId, ticket.id)).orderBy(asc(ticketPhaseLog.enteredAt), asc(ticketPhaseLog.id));
  return { number: ticket.ticketNumber!, title: ticket.title, layanan: layanan!.name, phase: { name: phase!.name, is_final: !!phase!.is_final }, outcome: ticket.outcome, created_at: ticket.createdAt, phase_log: log };
}
