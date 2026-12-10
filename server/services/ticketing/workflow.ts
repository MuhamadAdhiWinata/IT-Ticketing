import { z } from 'zod';
import { eq, count } from 'drizzle-orm';
import { categories, tickets, worklogs, auditLogs, vendors, files as filesTbl } from '~/server/database/schema';
import { getFormProfile } from '~/utils/formProfile';
import { createNotification } from '~/server/utils/notifications';
import { assertCan, enterPhase, finalPhase, getPhases, lastWorkPhase, nextPhase, phaseOf } from '~/server/services/phases';
import {
  type Actor, type DbExec, type UploadInput,
  fail, hm, inTx, lockTicket, newId, nowTs, parse, requireIT, ticketSummary, withFileCleanup,
} from './common';
import { insertAttachments } from './attachments';
import { SOLUTION_TYPES, needsDutyConfirm, values } from '~/utils/ticketSpec';
import type { PhaseDef } from '~/types';
import { requireSolution, submitPatch } from './triage';
import { isDelegated } from './permissions';

export const TICKET_ACTIONS = ['NEXT_PHASE', 'FINISH', 'REOPEN', 'DELEGATE', 'RETURN_DELEGATION'] as const;

const DelegationSchema = z.object({
  type: z.enum(['DELEGASI_VENDOR', 'DELEGASI_TEKNISI']),
  vendor_id: z.string().optional(),
  vendor_name: z.string().optional(),
  technician_id: z.string().optional(),
  technician_name: z.string().optional(),
  reference_no: z.string().max(100).optional(),
  notes: z.string().max(20000).optional(),
}).superRefine((d, ctx) => {
  if (d.type === 'DELEGASI_VENDOR' && !d.vendor_id && !d.vendor_name) {
    ctx.addIssue({ code: 'custom', message: 'vendor_id atau vendor_name wajib untuk DELEGASI_VENDOR', path: ['vendor_id'] });
  }
  if (d.type === 'DELEGASI_TEKNISI' && !d.technician_id && !d.technician_name) {
    ctx.addIssue({ code: 'custom', message: 'technician_id atau technician_name wajib untuk DELEGASI_TEKNISI', path: ['technician_name'] });
  }
});

const urlField = z.string().trim().max(500).refine(u => /^https?:\/\/\S+$/i.test(u), 'harus URL http(s)');

const SolutionSchema = z.object({
  type: z.enum(values(SOLUTION_TYPES)).optional(), // Pengadaan tanpa Jenis Solusi
  summary: z.string().trim().min(1).max(5000),
  odoo_task_url: urlField.optional(),
  tech_debt_url: urlField.optional(),
}).superRefine((d, ctx) => {
  if (d.type !== 'SEMENTARA') return;
  if (!d.tech_debt_url) ctx.addIssue({ code: 'custom', message: 'tech_debt_url wajib untuk solusi SEMENTARA', path: ['tech_debt_url'] });
});

const ActionSchema = z.object({
  ticketId: z.string().min(1),
  fromPhase: z.string().min(1),
  action: z.enum(TICKET_ACTIONS),
  notes: z.string().trim().max(20000).optional(),
  delegation: DelegationSchema.optional(),
  solution: SolutionSchema.optional(),
});

async function advanceIn(tx: DbExec, actor: Actor, t: typeof tickets.$inferSelect, to: PhaseDef, fileCount = 0, finish = false) {
  const from = await phaseOf(t) ?? fail(409, 'Tiket belum punya fase');
  if (from.isFinal) fail(409, 'Fase final: gunakan REOPEN');
  const next = await nextPhase(from.id);
  if (!finish && next?.id !== to.id) fail(409, 'Hanya boleh lanjut ke fase berikutnya', {
    current_phase: from.name, allowed_actions: next ? ['NEXT_PHASE'] : [],
  });
  if (from.isInitial) await assertCan(actor, t, 'ACKNOWLEDGE', tx);
  if (to.isFinal) await assertCan(actor, t, 'FINISH', tx);
  const ts = nowTs();
  const patch: Partial<typeof tickets.$inferInsert> = {};
  if (to.actions.some(a => a.key === 'EXECUTION_FORM')) {
    if (t.priority === 'CRITICAL' && !fileCount) {
      const [row] = await tx.select({ cnt: count() }).from(filesTbl).where(eq(filesTbl.ticketId, t.id));
      if (!row?.cnt) fail(400, 'Tiket CRITICAL membutuhkan minimal 1 lampiran dokumen pendukung sebelum diproses');
    }
    if (needsDutyConfirm(t.ticketType, t.priority) && !t.dutyConfirmedAt) fail(400, 'Insiden P1/P2 wajib dikonfirmasi Duty Engineer sebelum diproses');
    Object.assign(patch, { processStartedAt: t.processStartedAt || ts, issuedAt: t.issuedAt || ts });
  }
  if (to.actions.some(a => a.key === 'REQUESTER_REVIEW')) {
    requireSolution(t);
    Object.assign(patch, submitPatch(actor, ts));
  }
  if (to.isFinal) {
    if (from.actions.some(a => a.key === 'REQUESTER_REVIEW') && !t.verifiedAt) fail(409, 'Pengecekan pemohon belum lolos; tunggu pemohon atau lewati pengecekan');
    if (t.solutionType === 'SEMENTARA' && !t.techDebtUrl) fail(400, 'Solusi SEMENTARA wajib punya tautan Utang Teknis');
    Object.assign(patch, { closedAt: null, transferTarget: null });
  }
  if (Object.keys(patch).length) await tx.update(tickets).set(patch).where(eq(tickets.id, t.id));
  await enterPhase(tx, t, to.id, actor.id, to.isFinal ? { outcome: 'Selesai' } : {});
}

export async function runTicketAction(
  actor: Actor,
  input: z.input<typeof ActionSchema> & { files?: UploadInput[] },
  exec?: DbExec,
) {
  requireIT(actor);
  const v = parse(ActionSchema, input);
  const files = input.files ?? [];

  return withFileCleanup(track => inTx(exec, async (tx) => {
    const t = await lockTicket(tx, v.ticketId);
    const phase = await phaseOf(t) ?? fail(409, 'Tiket belum punya fase');
    if (t.phaseId !== v.fromPhase) fail(409, `Fase tiket sudah berubah; fase sekarang "${phase.name}". Muat ulang tiket sebelum menjalankan aksi.`, { phase_id: t.phaseId, current_phase: phase.name });
    if (isDelegated(t) && (v.action === 'NEXT_PHASE' || v.action === 'DELEGATE' || (v.action === 'FINISH' && !phase.isFinal))) fail(409, 'Kembalikan delegasi dulu');
    if (phase.isInitial && (v.notes || files.length)) fail(409, 'Aktivitas dan lampiran proses belum tersedia di fase awal');
    if (v.action === 'DELEGATE' && !v.delegation) fail(400, 'delegation: wajib untuk DELEGATE');
    if (v.action !== 'DELEGATE' && v.delegation) fail(400, 'delegation: hanya untuk DELEGATE');
    if (v.solution && v.action !== 'FINISH') fail(400, 'solution: hanya untuk FINISH');

    const ts = nowTs();
    const patch: Partial<typeof tickets.$inferInsert> = {};
    let destination: PhaseDef | null = null;
    if (v.action === 'REOPEN') {
      await reopenIn(tx, actor, t);
    } else if (v.action === 'FINISH') {
      await assertCan(actor, t, 'FINISH', tx);
      if (phase.isFinal) {
        patch.closedAt = t.closedAt || ts;
        if (t.outcome !== 'Dialihkan') patch.outcome = 'Ditutup';
      } else destination = await finalPhase(phase.categoryId);
      if (v.solution) {
        if (!v.solution.type) {
          const [c] = await tx.select({ code: categories.code }).from(categories).where(eq(categories.id, t.categoryId ?? ''));
          if (!getFormProfile(c?.code).isProcurement) fail(400, 'solution.type: wajib diisi');
        }
        patch.solutionType = v.solution.type ?? null;
        patch.resolutionSummary = v.solution.summary;
        if (v.solution.odoo_task_url) patch.odooTaskUrl = v.solution.odoo_task_url;
        patch.techDebtUrl = v.solution.tech_debt_url ?? null;
      }
    } else if (v.action === 'DELEGATE' && v.delegation) {
      if (phase.isFinal) fail(409, 'Delegasi tidak tersedia di fase final');
      await assertCan(actor, t, 'DELEGATE', tx);
      const d = v.delegation;
      let vendorName = d.vendor_name;
      if (d.vendor_id) {
        const vendor = (await tx.select().from(vendors).where(eq(vendors.id, d.vendor_id)))[0];
        if (!vendor) fail(400, `vendor_id ${d.vendor_id} tidak ditemukan`);
        vendorName = vendor.name;
      }
      Object.assign(patch, {
        delegationType: d.type,
        vendorId: d.vendor_id ?? null,
        vendorName: vendorName ?? null,
        technicianId: d.technician_id ?? null,
        technicianName: d.technician_name ?? null,
        referenceNo: d.reference_no ?? null,
        delegationNotes: d.notes ?? null,
        delegatedAt: ts,
        returnedAt: null,
      });
    } else if (v.action === 'RETURN_DELEGATION') {
      if (!isDelegated(t)) fail(409, 'Tiket tidak sedang didelegasikan');
      await assertCan(actor, t, 'DELEGATE', tx);
      patch.returnedAt = ts;
      if (v.notes) patch.returnedNotes = v.notes;
    } else if (v.action === 'NEXT_PHASE') {
      destination = await nextPhase(phase.id);
      if (phase.isFinal || !destination) fail(409, 'Fase berikutnya tidak tersedia');
    } else fail(409, 'Transisi ini tidak tersedia; gunakan lanjut fase atau REOPEN');
    if (Object.keys(patch).length) await tx.update(tickets).set(patch).where(eq(tickets.id, v.ticketId));
    if (destination) await advanceIn(tx, actor, { ...t, ...patch } as typeof t, destination, files.length, v.action === 'FINISH');

    if (v.action !== 'REOPEN') await tx.insert(auditLogs).values({
      id: newId('AUD'),
      ticketId: v.ticketId,
      action: destination ? 'FASE_DIPINDAHKAN' : v.action,
      performedAt: ts,
      performedBy: actor.id,
      onDuty: actor.dutyActive ? 1 : 0,
      detail: `${phase.name}: ${v.action}`,
      notes: v.notes || '',
    });

    let attachments: Awaited<ReturnType<typeof insertAttachments>> = [];
    if (v.notes || files.length) {
      if (phase.isInitial) fail(409, 'Aktivitas dan lampiran proses belum tersedia di fase awal');
      if (v.notes) {
        await tx.insert(worklogs).values({
          id: newId('WL'),
          ticketId: v.ticketId,
          stageKey: phase.name,
          workerId: actor.id,
          onDuty: actor.dutyActive ? 1 : 0,
          date: ts.slice(0, 10),
          startAt: hm(),
          finishAt: hm(),
          durationMinutes: 0,
          description: v.notes,
          createdAt: ts,
        });
      }
      attachments = await insertAttachments(tx, track, actor, v.ticketId, phase.name, 'USER_VISIBLE', ts, files);
    }

    if (t.requestedBy !== actor.id && v.action !== 'REOPEN') {
      await createNotification({
        userId: t.requestedBy,
        ticketId: v.ticketId,
        type: 'ASSIGNED',
        title: 'Status Tiket Berubah',
        message: `Tiket ${t.ticketNumber || t.id} berubah dari fase ${phase.name} menjadi ${destination?.name ?? phase.name}`,
      }, tx);
    }

    return { previous_phase: phase.name, ticket: await ticketSummary(tx, v.ticketId), attachments };
  }));
}

async function reopenIn(tx: DbExec, actor: Actor, t: typeof tickets.$inferSelect) {
  const phase = await assertCan(actor, t, 'REOPEN', tx);
  if (!phase.isFinal) fail(409, 'Hanya tiket di fase final yang dapat dibuka ulang');
  const target = await lastWorkPhase(phase.categoryId);
  await tx.update(tickets).set({
    closedAt: null, transferTarget: null, reopenCount: t.reopenCount + 1,
    ...(target.pausesSla || target.actions.some(a => a.key === 'REQUESTER_REVIEW') ? submitPatch(actor, nowTs()) : {}),
  }).where(eq(tickets.id, t.id));
  await enterPhase(tx, t, target.id, actor.id, { outcome: null });
  await createNotification({
    userId: t.requestedBy,
    ticketId: t.id,
    type: 'ASSIGNED',
    title: 'Tiket Dibuka Ulang',
    message: `Tiket ${t.ticketNumber || t.id} dibuka ulang oleh ${actor.name} (IT)`,
  }, tx);
  await tx.insert(auditLogs).values({
    id: newId('AUD'),
    ticketId: t.id,
    action: 'TIKET_DIBUKA_ULANG',
    performedAt: nowTs(),
    performedBy: actor.id,
    detail: `${phase.name} -> ${target.name}`,
  });
  return { previous_phase: phase.name, ticket: await ticketSummary(tx, t.id), attachments: [] };
}

const MovePhaseSchema = z.object({
  ticketId: z.string().min(1),
  to: z.string().min(1),
  notes: z.string().trim().max(2000).optional(),
});
export async function moveTicketPhase(actor: Actor, input: z.input<typeof MovePhaseSchema>, exec?: DbExec) {
  requireIT(actor);
  const v = parse(MovePhaseSchema, input);
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, v.ticketId);
    const from = await phaseOf(t) ?? fail(409, 'Tiket belum punya fase');
    const to = (await getPhases(from.categoryId)).find(p => p.id === v.to || p.name === v.to)
      ?? fail(409, 'Fase tujuan tidak tersedia di divisi tiket');
    if ((await nextPhase(from.id))?.id !== to.id) fail(409, 'Hanya boleh lanjut ke fase berikutnya');
    return runTicketAction(actor, { ticketId: t.id, fromPhase: from.id, action: 'NEXT_PHASE', notes: v.notes }, tx);
  });
}

export async function reopenTicket(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  return inTx(exec, async tx => {
    const t = await lockTicket(tx, input.ticketId);
    return runTicketAction(actor, { ...input, fromPhase: t.phaseId ?? '', action: 'REOPEN' }, tx);
  });
}
