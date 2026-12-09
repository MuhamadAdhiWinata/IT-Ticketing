import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { tickets, auditLogs, files as filesTbl } from '~/server/database/schema';
import { count } from 'drizzle-orm';
import { createNotification } from '~/server/utils/notifications';
import { isDutyRole } from '~/utils/roles';
import { isDelegated } from './permissions';
import { getTriageMaster } from '~/server/services/triage-master';
import { assertCan, can, enterPhase, finalPhase, getPhases, nextPhase, pausePhase, phaseOf } from '~/server/services/phases';
import {
  TICKET_TYPES, CATALOG_ITEMS, TRANSFER_TARGETS, BLOCKED_BY, SOLUTION_TYPES, P_TO_PRIORITY,
  priorityFromMatrix, priorityToP, values,
} from '~/utils/ticketSpec';
import type { PhaseDef } from '~/types';
import { type Actor, type DbExec, fail, inTx, lockTicket, newId, nowTs, parse, ticketSummary } from './common';

const reasonText = z.string().trim().max(2000);
const urlField = z.string().trim().max(500).refine(u => /^https?:\/\/\S+$/i.test(u), 'harus URL http(s)');

const TriageSchema = z.object({
  ticketId: z.string().min(1),
  ticket_type: z.enum(values(TICKET_TYPES)).optional(),
  // Nilai dicocokkan ke master Dampak/Urgensi (DB) di triageTicket.
  impact: z.string().trim().min(1).optional(),
  urgency: z.string().trim().min(1).optional(),
  priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
  change_reason: reasonText.optional(),
  catalog_item: z.enum(values(CATALOG_ITEMS)).nullable().optional(),
  data_approval_note: reasonText.optional(),
  transfer_target: z.enum(values(TRANSFER_TARGETS)).optional(),
  duplicate_of: z.string().trim().min(1).optional(),
  data_complete: z.enum(['YA', 'TIDAK']).nullable().optional(),
});

const ExecutionSchema = z.object({
  ticketId: z.string().min(1),
  blocked_by: z.enum(values(BLOCKED_BY)).nullable().optional(),
  odoo_task_url: urlField.nullable().optional(),
  // Solusi boleh disimpan bertahap sebelum dikirim ke pemohon.
  solution_type: z.enum(values(SOLUTION_TYPES)).nullable().optional(),
  resolution_summary: z.string().trim().max(5000).nullable().optional(),
  tech_debt_url: urlField.nullable().optional(),
  waiting: z.boolean().optional(),
  finish: z.boolean().optional(),
});

const audit = (tx: DbExec, ticketId: string, actor: Actor, action: string, detail?: string, notes?: string) =>
  tx.insert(auditLogs).values({ id: newId('AUD'), ticketId, action, performedAt: nowTs(), performedBy: actor.id, onDuty: actor.dutyActive ? 1 : 0, detail: detail ?? null, notes: notes ?? null });

// Kirim ke pemohon (masuk Menunggu Pemohon): hasil wajib sudah ada, pengecekan pemohon mulai dari nol.
export function requireSolution(t: { solutionType?: string | null; resolutionSummary?: string | null; techDebtUrl?: string | null }) {
  if (!t.solutionType || !t.resolutionSummary?.trim()) fail(400, 'Isi Jenis Solusi dan ringkasan solusi dulu; hasil dikirim ke pemohon untuk dicek');
  if (t.solutionType === 'SEMENTARA' && !t.techDebtUrl) fail(400, 'Solusi SEMENTARA wajib punya tautan Utang Teknis');
}
export const submitPatch = (actor: Actor, ts: string): Partial<typeof tickets.$inferInsert> => ({
  submittedBy: actor.name,
  reviewStartedAt: null, reviewStartedBy: null, verifiedAt: null, verifiedBy: null, reviewSkipped: 0,
});

const ReviewSchema = z.object({
  ticketId: z.string().min(1),
  action: z.enum(['start', 'pass', 'reject', 'skip', 'finish']),
  reason: reasonText.optional(),
  outcome: z.enum(['SELESAI', 'DITUTUP']).optional(),
});

// Fase aktif tepat sebelum `phase` menurut sort_order (tujuan "hasil belum sesuai").
async function phaseBefore(phase: PhaseDef): Promise<PhaseDef> {
  return (await getPhases(phase.categoryId)).filter(p => p.sortOrder < phase.sortOrder).at(-1)
    ?? fail(409, `Fase "${phase.name}" tidak punya fase sebelumnya`);
}

// Pengecekan hasil di fase pengecekan pemohon (preset Software: Menunggu Pemohon).
// Pemohon (REQUESTER_REVIEW): start -> pass (lolos) atau reject (kembali ke fase sebelumnya, alasan wajib).
// Admin (FINISH): skip (lewati pengecekan, alasan wajib) lalu finish ke fase final (Selesai / Ditutup); Dialihkan lewat
// triase (TRANSFER). pass/skip tidak memindahkan fase: keputusan akhir tetap di admin. Semua tercatat di audit.
export async function reviewTicket(actor: Actor, input: z.input<typeof ReviewSchema>, exec?: DbExec) {
  const v = parse(ReviewSchema, input);
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, v.ticketId);
    const byRequester = v.action === 'start' || v.action === 'pass' || v.action === 'reject';
    const phase = await assertCan(actor, t, byRequester ? 'REQUESTER_REVIEW' : 'FINISH', tx);
    if (!byRequester && !phase.actions.some(a => a.key === 'REQUESTER_REVIEW')) {
      fail(409, `Aksi ${v.action === 'skip' ? 'lewati pengecekan' : 'selesaikan pengecekan'} hanya di fase pengecekan pemohon, bukan "${phase.name}"`);
    }
    const ts = nowTs();
    const ref = t.ticketNumber || t.id;
    const notify = (userId: string | null, title: string, message: string) =>
      userId && userId !== actor.id ? createNotification({ userId, ticketId: t.id, type: 'ASSIGNED', title, message }, tx) : null;
    const patch: Partial<typeof tickets.$inferInsert> = {};
    let action: string;
    let detail: string | undefined;
    let move: { to: PhaseDef; outcome?: string } | null = null;

    if (byRequester) {
      if (t.verifiedAt) fail(409, 'Pengecekan sudah selesai');
      if (v.action === 'start') {
        if (t.reviewStartedAt) fail(409, 'Pengecekan sudah dimulai');
        Object.assign(patch, { reviewStartedAt: ts, reviewStartedBy: actor.name });
        action = 'PENGECEKAN_DIMULAI';
        await notify(t.assignedTo, 'Pemohon Mulai Mengecek', `Pemohon ${actor.name} mulai mengecek hasil tiket ${ref}`);
      } else {
        if (!t.reviewStartedAt) fail(409, 'Klik Mulai Cek dahulu');
        if (v.action === 'pass') {
          Object.assign(patch, { verifiedAt: ts, verifiedBy: actor.name, reviewSkipped: 0 });
          action = 'PENGECEKAN_LOLOS';
          await notify(t.assignedTo, 'Hasil Lolos Pengecekan', `Pemohon ${actor.name} menyatakan hasil tiket ${ref} sesuai`);
        } else {
          if (!v.reason) fail(400, 'reason: alasan wajib saat hasil belum sesuai');
          move = { to: await phaseBefore(phase) };
          action = 'PENGECEKAN_DITOLAK';
          await notify(t.assignedTo, 'Hasil Belum Sesuai', `Pemohon ${actor.name} menolak hasil tiket ${ref}: ${v.reason}`);
        }
      }
    } else if (v.action === 'skip') {
      if (t.verifiedAt) fail(409, 'Pengecekan sudah selesai');
      if (!v.reason) fail(400, 'reason: alasan wajib saat melewati pengecekan pemohon');
      Object.assign(patch, { verifiedAt: ts, verifiedBy: actor.name, reviewSkipped: 1 });
      action = 'PENGECEKAN_DILEWATI';
      await notify(t.requestedBy, 'Pengecekan Dilewati', `Admin ${actor.name} melewati pengecekan hasil tiket ${ref}: ${v.reason}`);
    } else {
      if (!t.verifiedAt) fail(409, 'Pengecekan pemohon belum lolos; tunggu pemohon atau lewati pengecekan');
      const closed = v.outcome === 'DITUTUP';
      const final = await finalPhase(phase.categoryId);
      Object.assign(patch, {
        closedAt: closed ? ts : null, transferTarget: null,
      });
      move = { to: final, outcome: closed ? 'Ditutup' : 'Selesai' };
      action = closed ? 'TIKET_DITUTUP' : 'TIKET_DISELESAIKAN';
      detail = `${phase.name} -> ${final.name}`;
      await notify(t.requestedBy, closed ? 'Tiket Ditutup' : 'Tiket Selesai', `Tiket ${ref} ${closed ? 'ditutup' : 'selesai'} oleh ${actor.name}`);
    }

    if (Object.keys(patch).length) await tx.update(tickets).set(patch).where(eq(tickets.id, t.id));
    if (move) await enterPhase(tx, t, move.to.id, actor.id, move.outcome ? { outcome: move.outcome } : {});
    await audit(tx, t.id, actor, action, detail, v.reason);
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Pindah maju ke fase berikutnya; ditahan bila aksi required di fase ini belum terpenuhi.
async function advance(tx: DbExec, t: typeof tickets.$inferSelect, phase: PhaseDef, actor: Actor, what: string) {
  const next = await nextPhase(phase.id);
  if (!next || next.isFinal) fail(409, `${what}: fase "${phase.name}" tidak punya fase kerja berikutnya`);
  await enterPhase(tx, t, next.id, actor.id);
  return next;
}

// Tombol "Akui" (ACKNOWLEDGE): admin divisi mengakui tiket di fase awal, tiket maju ke fase berikutnya.
export async function acknowledgeTicket(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, input.ticketId);
    const phase = await assertCan(actor, t, 'ACKNOWLEDGE', tx);
    await advance(tx, t, phase, actor, 'Akui');
    await audit(tx, t.id, actor, 'TIKET_DIAKUI');
    if (t.requestedBy !== actor.id) {
      await createNotification({ userId: t.requestedBy, ticketId: t.id, type: 'ASSIGNED', title: 'Tiket Diakui', message: `Tiket ${t.ticketNumber || t.id} diakui oleh ${actor.name}` }, tx);
    }
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Masuk fase triase: TRIAGE_FORM yang tidak required menandai fase sebelum triase (preset Software: Diakui), jadi
// tiket maju. Di fase yang TRIAGE_FORM-nya required (Ditriase) tiket sudah di fase triase: tidak pindah (idempoten).
// Fase berikutnya final: tidak pindah (triase tidak menyelesaikan tiket).
async function enterTriage(tx: DbExec, t: typeof tickets.$inferSelect, phase: PhaseDef, actor: Actor) {
  if (phase.actions.find(a => a.key === 'TRIAGE_FORM')?.required) return false;
  const next = await nextPhase(phase.id);
  if (!next || next.isFinal) return false;
  await advance(tx, t, phase, actor, 'Mulai Triase');
  return true;
}

// Tombol "Mulai Triase" (TRIAGE_FORM): tiket Diakui maju ke fase triase. Idempoten di fase triase.
export async function startTriage(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, input.ticketId);
    const phase = await assertCan(actor, t, 'TRIAGE_FORM', tx);
    if (await enterTriage(tx, t, phase, actor)) await audit(tx, t.id, actor, 'TRIASE_DIMULAI');
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Tombol "Terima" (ACCEPT): hanya Pelaksana tiket.
export async function acceptTicket(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, input.ticketId);
    await assertCan(actor, t, 'ACCEPT', tx);
    if (t.assignedTo !== actor.id) fail(403, 'Forbidden: hanya Pelaksana tiket yang dapat menerima');
    if (!t.acceptedAt) {
      await tx.update(tickets).set({ acceptedAt: nowTs() }).where(eq(tickets.id, t.id));
      await audit(tx, t.id, actor, 'TIKET_DITERIMA');
    }
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Konfirmasi Duty Engineer (DUTY_CONFIRM): nama + waktu. Wajib untuk Insiden P1/P2 sebelum diproses.
export async function confirmDuty(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  if (!isDutyRole(actor.role, actor.dutyActive)) fail(403, 'Forbidden: hanya Duty Engineer');
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, input.ticketId);
    await assertCan(actor, t, 'DUTY_CONFIRM', tx);
    await tx.update(tickets).set({ dutyConfirmedBy: actor.name, dutyConfirmedAt: nowTs() }).where(eq(tickets.id, t.id));
    await audit(tx, t.id, actor, 'KONFIRMASI_DUTY_ENGINEER', `Dikonfirmasi ${actor.name}`);
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Triase (TRIAGE_FORM): jenis, dampak, urgensi, prioritas, katalog. Pengalihan (transfer_target) = aksi TRANSFER: tiket
// masuk fase final dengan outcome Dialihkan. Pelaksana ditugaskan nanti, di fase kerja.
export async function triageTicket(actor: Actor, input: z.input<typeof TriageSchema>, exec?: DbExec) {
  const v = parse(TriageSchema, input);
  const { ticketId: _id, transfer_target: _tt, duplicate_of: _dup, ...triageFields } = v;
  const hasTriage = Object.values(triageFields).some(x => x !== undefined);
  const master = await getTriageMaster();
  if (v.impact && !master.impacts.some(x => x.id === v.impact)) fail(400, `impact: ${v.impact} tidak ada di master Dampak`);
  if (v.urgency && !master.urgencies.some(x => x.id === v.urgency)) fail(400, `urgency: ${v.urgency} tidak ada di master Urgensi`);
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, v.ticketId);
    const phase = v.transfer_target ? await assertCan(actor, t, 'TRANSFER', tx) : null;
    if (v.transfer_target && isDelegated(t)) fail(409, 'Kembalikan delegasi dulu');
    if (hasTriage || !phase) await assertCan(actor, t, 'TRIAGE_FORM', tx);
    const type = v.ticket_type ?? t.ticketType;
    const impact = v.impact ?? t.impact;
    const urgency = v.urgency ?? t.urgency;
    const patch: Partial<typeof tickets.$inferInsert> = {};
    if (v.ticket_type) patch.ticketType = v.ticket_type;
    if (v.impact) patch.impact = v.impact;
    if (v.urgency) patch.urgency = v.urgency;

    const prevP = priorityToP(t.priority);
    const matrixP = priorityFromMatrix(impact, urgency, master.matrix);
    let reasonNeeded = !!(t.ticketType && v.ticket_type && v.ticket_type !== t.ticketType);
    // Matriks hanya menghitung ulang bila input dampak/urgensi/jenis berubah; override manual PM tidak ditimpa.
    const inputsChanged = (v.impact && v.impact !== t.impact) || (v.urgency && v.urgency !== t.urgency) || (v.ticket_type && v.ticket_type !== t.ticketType);
    if (type === 'INSIDEN') {
      const newP = v.priority ?? (inputsChanged ? matrixP : null) ?? prevP;
      if (newP && P_TO_PRIORITY[newP] !== t.priority) {
        patch.priority = P_TO_PRIORITY[newP];
        if (t.ticketType && prevP && newP !== prevP) reasonNeeded = true;
      }
      if (v.priority && matrixP && v.priority !== matrixP) reasonNeeded = true;
    } else if (v.priority) {
      fail(400, 'priority: hanya untuk tiket Insiden');
    }
    if (reasonNeeded && !v.change_reason) fail(400, 'change_reason: wajib saat mengubah jenis atau prioritas');
    if (v.change_reason) patch.changeReason = v.change_reason;

    if (v.catalog_item !== undefined) patch.catalogItem = v.catalog_item;
    if (v.data_complete !== undefined) patch.dataComplete = v.data_complete;
    if (v.data_approval_note !== undefined) patch.dataApprovalNote = v.data_approval_note || null;
    if (type === 'PL_DATA') {
      const approval = v.data_approval_note ?? t.dataApprovalNote;
      if (!approval?.trim()) {
        const [row] = await tx.select({ cnt: count() }).from(filesTbl).where(eq(filesTbl.ticketId, t.id));
        if (!row?.cnt) fail(400, 'data_approval_note: persetujuan PIC data wajib untuk PL: Data (catatan atau lampiran)');
      }
    }

    if (phase) {
      // Di fase pengecekan pemohon: Alihkan hanya setelah lolos atau dilewati pengecekan.
      if (phase.actions.some(a => a.key === 'REQUESTER_REVIEW')) {
        if (!t.verifiedAt) fail(409, 'Pengecekan pemohon belum lolos; tunggu pemohon atau lewati pengecekan');
      }
      if (v.transfer_target === 'DUPLIKAT') {
        if (!v.duplicate_of) fail(400, 'duplicate_of: wajib untuk pengalihan Duplikat');
        if (v.duplicate_of === t.id) fail(400, 'duplicate_of: tidak boleh tiket itu sendiri');
        const [dup] = await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, v.duplicate_of));
        if (!dup) fail(400, `duplicate_of: tiket ${v.duplicate_of} tidak ditemukan`);
        patch.referencedTicketId = v.duplicate_of;
      }
      patch.transferTarget = v.transfer_target;
    }

    if (Object.keys(patch).length > 0) await tx.update(tickets).set(patch).where(eq(tickets.id, t.id));
    if (phase) await enterPhase(tx, t, (await finalPhase(phase.categoryId)).id, actor.id, { outcome: 'Dialihkan' });
    else await enterTriage(tx, t, (await phaseOf(t))!, actor);

    const changed = Object.keys(patch).join(', ') || 'tanpa perubahan';
    await audit(tx, t.id, actor, v.transfer_target ? 'TIKET_DIALIHKAN' : 'TIKET_DITRIASE', changed, v.change_reason);
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Eksekusi Pelaksana (EXECUTION_FORM): Tertahan Oleh, tautan Task Odoo, solusi.
// waiting:true = SEND_TO_REQUESTER: masuk fase penjeda SLA (pausePhase). waiting:false = tarik kembali dari fase penjeda ke
// fase sebelumnya; boleh bagi yang berhak SEND_TO_REQUESTER di fase itu. finish:true = FINISH dari fase kerja (divisi tanpa
// pengecekan pemohon, mis. Support/Pengadaan): masuk fase final dengan outcome Selesai (SEMENTARA wajib tautan utang teknis).
export async function updateExecution(actor: Actor, input: z.input<typeof ExecutionSchema>, exec?: DbExec) {
  const v = parse(ExecutionSchema, input);
  if (v.finish && v.waiting !== undefined) fail(400, 'finish dan waiting tidak boleh bersamaan');
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, v.ticketId);
    if ((v.waiting === true || v.finish) && isDelegated(t)) fail(409, 'Kembalikan delegasi dulu');
    const patch: Partial<typeof tickets.$inferInsert> = {};
    if (v.blocked_by !== undefined) patch.blockedBy = v.blocked_by;
    if (v.odoo_task_url !== undefined) patch.odooTaskUrl = v.odoo_task_url;
    if (v.solution_type !== undefined) patch.solutionType = v.solution_type;
    if (v.resolution_summary !== undefined) patch.resolutionSummary = v.resolution_summary || null;
    if (v.tech_debt_url !== undefined) patch.techDebtUrl = v.tech_debt_url;
    const phase = Object.keys(patch).length || (v.waiting === undefined && !v.finish)
      ? await assertCan(actor, t, 'EXECUTION_FORM', tx)
      : (await phaseOf(t)) ?? fail(409, 'Tiket belum punya fase');
    let move: { to: PhaseDef; outcome?: string } | null = null;
    let action = 'EKSEKUSI_DIUBAH';
    const ts = nowTs();

    if (v.waiting === true) {
      await assertCan(actor, t, 'SEND_TO_REQUESTER', tx);
      const pause = await pausePhase(phase.categoryId)
        ?? fail(409, `Aksi SEND_TO_REQUESTER: divisi tiket tidak punya fase penjeda (pengecekan pemohon)`);
      if (pause.id === phase.id) fail(409, `Tiket sudah di fase "${phase.name}"`);
      requireSolution({ ...t, ...patch });
      Object.assign(patch, submitPatch(actor, ts));
      move = { to: pause };
      action = 'MENUNGGU_PEMOHON_MULAI';
    } else if (v.waiting === false) {
      if (!phase.pausesSla) fail(409, `Tiket tidak sedang di fase penjeda; fase sekarang "${phase.name}"`);
      const before = await phaseBefore(phase);
      if (!(await can(actor, { ...t, phaseId: before.id }, 'SEND_TO_REQUESTER', tx))) {
        fail(403, `Anda tidak berhak menarik tiket dari fase "${phase.name}" ke "${before.name}"`);
      }
      move = { to: before };
      action = 'MENUNGGU_PEMOHON_SELESAI';
    } else if (v.finish) {
      await assertCan(actor, t, 'FINISH', tx);
      if (phase.isFinal) fail(409, `Aksi FINISH di fase "${phase.name}" adalah Tutup Tiket`);
      if (phase.actions.some(a => a.key === 'REQUESTER_REVIEW')) fail(409, `Di fase "${phase.name}" selesaikan lewat pengecekan pemohon`);
      const sol = { ...t, ...patch };
      if (sol.solutionType === 'SEMENTARA' && !sol.techDebtUrl) fail(400, 'Solusi SEMENTARA wajib punya tautan Utang Teknis');
      Object.assign(patch, { closedAt: null, transferTarget: null });
      move = { to: await finalPhase(phase.categoryId), outcome: 'Selesai' };
      action = 'TIKET_DISELESAIKAN';
    }
    if (Object.keys(patch).length === 0 && !move) fail(400, 'Tidak ada perubahan');
    if (Object.keys(patch).length) await tx.update(tickets).set(patch).where(eq(tickets.id, t.id));
    if (move) await enterPhase(tx, t, move.to.id, actor.id, move.outcome ? { outcome: move.outcome } : {});
    await audit(tx, t.id, actor, action, move ? `${phase.name} -> ${move.to.name}; ${Object.keys(patch).join(', ')}` : Object.keys(patch).join(', '));
    return { ticket: await ticketSummary(tx, t.id) };
  });
}

// Tutup Tiket (FINISH di fase final): hasil akhir Selesai menjadi Ditutup. Idempoten.
export async function closeTicket(actor: Actor, input: { ticketId: string }, exec?: DbExec) {
  return inTx(exec, async (tx) => {
    const t = await lockTicket(tx, input.ticketId);
    const phase = await assertCan(actor, t, 'FINISH', tx);
    if (!phase.isFinal) fail(409, `Tutup Tiket hanya di fase akhir; fase sekarang "${phase.name}"`);
    if (!t.closedAt) {
      // Menutup tiket tidak mengubah hasil pengalihan.
      await tx.update(tickets).set({ closedAt: nowTs(), ...(t.outcome === 'Dialihkan' ? {} : { outcome: 'Ditutup' }) }).where(eq(tickets.id, t.id));
      await audit(tx, t.id, actor, 'TIKET_DITUTUP');
    }
    return { ticket: await ticketSummary(tx, t.id) };
  });
}
