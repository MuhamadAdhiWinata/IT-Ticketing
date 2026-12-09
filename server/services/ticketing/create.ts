import { and, eq } from 'drizzle-orm';
import { initialPhase, initialPhaseLog } from '~/server/services/phases';
import { db } from '~/server/database/client';
import { auditLogs, categories, projectKendala, submodules, tickets, users, userLayanan } from '~/server/database/schema';
import { createNotification } from '~/server/utils/notifications';
import { CreateTicketSchema } from '~/server/utils/validate';
import { generateTicketId, generateTicketNumber } from '~/server/utils/ticket-id';
import { isIntakeRole } from '~/utils/roles';
import { getFormProfile } from '~/utils/formProfile';
import { getOptions } from '~/server/services/option-master';
import { type Actor, type DbExec, fail, getTicketRow, inTx, newId, nowTs, parse } from './common';

// Dipakai POST /api/tickets dan tool MCP create_ticket: satu jalur validasi dan penulisan.
// Mengembalikan ringkasan; pemanggil membaca detail lengkap setelah commit (getTicketById).
export async function createTicket(actor: Actor, input: unknown, opts: { strict?: boolean; exec?: DbExec; referencedTicketId?: string; guest?: { name: string; contact: string; department: string; tokenHash: string } } = {}) {
  const v = parse(CreateTicketSchema, input);
  if (opts.referencedTicketId) await getTicketRow(db, opts.referencedTicketId);
  const [category] = await db.select().from(categories).where(eq(categories.id, v.category_id));
  if (!category?.isActive) fail(400, 'category_id: Divisi Layanan tidak ditemukan atau nonaktif');
  if (!category.prefix?.trim()) fail(409, 'Divisi Layanan belum memiliki prefix nomor tiket; minta admin melengkapi master');
  const prefix = category.prefix;
  const profile = getFormProfile(category.code);
  const options = await getOptions(category.id);
  const requireOption = (group: string, value: string | undefined, field: string) => {
    if (!value || !options[group]?.some(o => o.is_active && o.value === value)) fail(400, `${field}: pilih opsi master aktif untuk ${category.name}`);
  };
  const text = (html?: string) => (html ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;|&#xA0;/gi, ' ').trim();
  if (!text(v.description)) fail(400, 'description: Catatan/yang terjadi wajib diisi');
  if (category.requireLocation && !v.location?.trim()) fail(400, 'location: Lokasi wajib diisi');
  if (profile.requiresExpectedBehavior && !text(v.expected_behavior)) fail(400, 'expected_behavior: Yang seharusnya terjadi wajib diisi');
  if (profile.requiresIncidentFields) {
    if (!v.since_at) fail(400, 'since_at: Sejak kapan wajib diisi');
    requireOption('AFFECTED_SCOPE', v.affected_scope, 'affected_scope');
    requireOption('WORK_STATUS', v.work_status, 'work_status');
    if (v.work_status === 'TERGANGGU' && !text(v.workaround ?? undefined)) fail(400, 'workaround: Cara lain yang dipakai wajib diisi');
    if (!text(v.evidence_steps ?? undefined) && !/<img\s/i.test(v.evidence_steps ?? '') && !v.attachmentCount) fail(400, 'evidence_steps: Bukti wajib: unggah berkas atau tulis langkah');
  }
  if (profile.isProcurement) {
    requireOption('REQUEST_KIND', v.request_kind, 'request_kind');
    requireOption('REQUEST_NATURE', v.request_nature, 'request_nature');
    if (!v.attachmentCount) fail(400, 'attachmentCount: Pengadaan membutuhkan minimal 1 lampiran');
  }
  const apps = await db.select().from(projectKendala).where(eq(projectKendala.categoryId, category.id));
  const app = apps.find(a => a.name === v.project_kendala);
  if (!app && (v.project_kendala || apps.length)) fail(400, `project_kendala: pilih ${category.itemLabel} dari master ${category.name}`);
  if (v.submodule) {
    if (!app) fail(400, 'submodule: pilih aplikasi terlebih dahulu');
    const mods = await db.select().from(submodules).where(eq(submodules.projectKendalaId, app.id));
    if (!mods.some(m => m.name === v.submodule)) fail(400, `submodule: "${v.submodule}" bukan modul dari ${app.name}`);
  }
  const shouldIssue = v.shouldIssue !== false;
  if (v.priority === 'CRITICAL' && shouldIssue && !v.attachmentCount) {
    fail(400, 'Ticket CRITICAL membutuhkan minimal 1 lampiran dokumen pendukung.');
  }

  const me = (await db.select().from(users).where(eq(users.id, actor.id)))[0];
  if (!me) fail(401, 'Pengguna tidak ditemukan');

  const intake = isIntakeRole(actor.role, actor.dutyActive);
  let requester = me;
  let createdByAdminId: string | null = null;
  if (v.behalfUserId && intake) {
    const behalf = (await db.select().from(users).where(eq(users.id, v.behalfUserId)))[0];
    if (behalf && behalf.id !== 'USR-GUEST' && behalf.role !== 'GUEST') {
      requester = behalf;
      createdByAdminId = me.id;
    }
  }

  const unit = requester.unit || v.unit;
  if (requester.unit && !options.UNIT?.some(o => o.is_active && o.value === requester.unit)) fail(400, 'unit: Unit akun pemohon tidak aktif untuk layanan ini; minta admin memperbarui unit akun atau master opsi');
  requireOption('UNIT', unit, 'unit');
  // Kanal Asal hanya untuk PM/Duty Engineer; pemohon biasa selalu FORM.
  const channel = intake ? (v.channel || 'FORM') : 'FORM';
  requireOption('CHANNEL', channel, 'channel');

  return inTx(opts.exec, async (tx) => {
    const phase = await initialPhase(category.id);
    // ID tiket 3 digit acak per bulan: cek bentrok agar tidak gagal di PK.
    let id = generateTicketId();
    for (let i = 0; i < 30 && (await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, id))).length; i++) id = generateTicketId();

    const ts = nowTs();
    const ticketNumber = generateTicketNumber(prefix);
    await tx.insert(tickets).values({
      id,
      title: v.title,
      description: v.description,
      categoryId: category.id,
      phaseId: phase.id,
      projectKendala: app?.name ?? null,
      submodule: v.submodule || null,
      location: v.location?.trim() || '',
      priority: v.priority,
      guestName: opts.guest?.name ?? null,
      guestContact: opts.guest?.contact ?? null,
      trackTokenHash: opts.guest?.tokenHash ?? null,
      unit,
      contact: v.contact,
      contactEmail: v.contact_email || null,
      requestKind: profile.isProcurement ? v.request_kind : null,
      requestNature: profile.isProcurement ? v.request_nature : null,
      externalRef: v.external_ref || null,
      expectedBehavior: profile.isProcurement ? null : v.expected_behavior || null,
      sinceAt: profile.requiresIncidentFields ? v.since_at!.replace('T', ' ').slice(0, 19) : null,
      affectedScope: profile.requiresIncidentFields ? v.affected_scope : null,
      workStatus: profile.requiresIncidentFields ? v.work_status : null,
      workaround: profile.requiresIncidentFields && v.work_status === 'TERGANGGU' ? v.workaround?.trim() || null : null,
      isEvent: profile.requiresIncidentFields && v.is_event ? 1 : 0,
      evidenceSteps: profile.requiresIncidentFields ? v.evidence_steps?.trim() || null : null,
      channel,
      createdBy: me.id,
      createdByDept: opts.guest?.department ?? requester.department,
      createdByAdminId,
      requestedBy: requester.id,
      requestedByDept: opts.guest?.department ?? requester.department,
      assignedTo: null,
      referencedTicketId: opts.referencedTicketId ?? null,
      createdAt: ts,
      ticketNumber,
      issuedAt: shouldIssue ? ts : null,
    });

    await initialPhaseLog(tx, id, category.id, actor.id);
    await tx.insert(auditLogs).values({
      id: newId('AUD'), ticketId: id, action: shouldIssue ? 'TIKET_DITERBITKAN' : 'TIKET_DRAFT_DISIMPAN',
      performedAt: ts, performedBy: me.id, onDuty: actor.dutyActive ? 1 : 0,
    });
    if (createdByAdminId) {
      await tx.insert(auditLogs).values({
        id: newId('AUD'), ticketId: id, action: 'DIBUAT_ATAS_NAMA',
        detail: `Dibuat oleh ${me.name} atas nama ${requester.name}`,
        performedAt: ts, performedBy: me.id, onDuty: actor.dutyActive ? 1 : 0,
      });
    }

    if (opts.referencedTicketId) {
      await tx.insert(auditLogs).values({
        id: newId('AUD'), ticketId: id, action: 'TIKET_DITAUTKAN', detail: `Terkait tiket ${opts.referencedTicketId}`,
        performedAt: ts, performedBy: me.id, onDuty: actor.dutyActive ? 1 : 0,
      });
    }

    if (shouldIssue) {
      const admins = await tx.select({ id: userLayanan.userId }).from(userLayanan).where(and(eq(userLayanan.categoryId, category.id), eq(userLayanan.isAdmin, 1)));
      const pms = await tx.select({ id: users.id }).from(users).where(eq(users.role, 'PM'));
      for (const userId of new Set([...admins, ...pms].map(u => u.id))) {
        await createNotification({ userId, ticketId: id, type: 'NEW_TICKET', title: 'Tiket baru', message: `${ticketNumber}: ${v.title}` }, tx);
      }
    }
    return {
      id, ticket_number: ticketNumber, external_ref: v.external_ref || null, issued: shouldIssue,
      requested_by: requester.id, requested_by_name: requester.name, created_by: me.id, unit, channel,
    };
  });
}
