import type { PhaseTicketRef } from '~/types';
import { eq } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { ticketPhaseLog } from '~/server/database/schema';
import { allowedActions, can, getPhases, nextPhase, phaseOf, requiredPending } from '~/server/services/phases';
import { type Actor, type DbExec, fail, getMemberIds, getTicketRow, isIT } from './common';
import { isDutyRole } from '~/utils/roles';

export async function activityStagesFor(t: PhaseTicketRef, exec: DbExec = db): Promise<string[]> {
  const phase = await phaseOf(t);
  if (!phase || phase.isInitial) return [];
  const log = await exec.select({ phaseId: ticketPhaseLog.phaseId }).from(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, t.id));
  const visited = new Set([phase.id, ...log.map(row => row.phaseId)]);
  return (await getPhases(phase.categoryId)).filter(p => !p.isInitial && visited.has(p.id)).map(p => p.name);
}

export async function defaultActivityStage(t: PhaseTicketRef) {
  const phase = await phaseOf(t);
  if (!phase || phase.isInitial) fail(409, 'Proses belum tersedia: tiket masih di fase awal');
  return phase.name;
}

export const isLocked = async (t: PhaseTicketRef) => !!(await phaseOf(t))?.isFinal;
export const isDelegated = (t: { delegatedAt?: string | null; returnedAt?: string | null }) => !!t.delegatedAt && (!t.returnedAt || t.returnedAt < t.delegatedAt);
export const isRequesterSide = (t: { requestedBy: string; createdBy: string }, a: Actor) => t.requestedBy === a.id || t.createdBy === a.id;
export const canViewTicket = (t: { requestedBy: string; createdBy: string }, a: Actor) => isIT(a) || isRequesterSide(t, a);
export async function isWorkPhase(t: PhaseTicketRef) {
  const phase = await phaseOf(t);
  return !!phase && !phase.isInitial && !phase.isFinal && phase.actions.some(a => a.key === 'CLAIM' || a.key === 'ASSIGN');
}
export const canAssign = async (t: PhaseTicketRef, a: Actor, exec?: DbExec) =>
  !(await isLocked(t)) && ((await can(a, t, 'ASSIGN', exec)) || (await can(a, t, 'CLAIM', exec)));
export const canAddMembers = canAssign;

export async function getAllowedActions(exec: DbExec, actor: Actor, ticketId: string) {
  const t = await getTicketRow(exec, ticketId);
  if (!canViewTicket(t, actor)) fail(403, 'Forbidden: bukan pihak tiket ini');
  const members = await getMemberIds(exec, ticketId);
  const phase = await phaseOf(t);
  const delegated = isDelegated(t);
  const blocked = new Set<string>([
    ...(isDutyRole(actor.role, actor.dutyActive) ? [] : ['DUTY_CONFIRM']),
    ...(delegated ? ['SEND_TO_REQUESTER', 'TRANSFER', 'FINISH'] : []),
  ]);
  const keys = (await allowedActions(actor, t, exec)).filter(k => !blocked.has(k));
  const it = isIT(actor);
  const process = it && !!phase && !phase.isInitial;
  const initialEvidence = !!phase?.isInitial && isRequesterSide(t, actor);
  const need = (ok: boolean, reason: string) => ok ? { allowed: true } : { allowed: false, reason };
  const stages = await activityStagesFor(t, exec);
  const next = phase && !phase.isFinal ? await nextPhase(phase.id) : null;
  const pending = phase ? requiredPending(t, phase) : [];
  // FINISH membawa solusi baru, jadi solusi tersimpan hanya menentukan NEXT_PHASE ke fase final.
  const finish = keys.includes('FINISH') && !phase?.isFinal && !pending.length && (!phase?.actions.some(a => a.key === 'REQUESTER_REVIEW') || !!t.verifiedAt);
  const advance = it && !!next && !pending.length && (!phase?.isInitial || keys.includes('ACKNOWLEDGE')) && (!next.isFinal || (finish && (t.solutionType !== 'SEMENTARA' || !!t.techDebtUrl)));
  const transitions: { action: string; tool: 'run_ticket_action'; note?: string }[] = [];
  if (it && keys.includes('REOPEN') && phase?.isFinal) transitions.push({ action: 'REOPEN', tool: 'run_ticket_action' });
  if (!delegated && advance && next) transitions.push({ action: 'NEXT_PHASE', tool: 'run_ticket_action', note: `Fase berikutnya: ${next.name}` });
  if (!delegated && it && (finish || (phase?.isFinal && keys.includes('FINISH')))) transitions.push({ action: 'FINISH', tool: 'run_ticket_action' });
  if (it && keys.includes('DELEGATE') && !phase?.isFinal) {
    if (delegated) transitions.push({ action: 'RETURN_DELEGATION', tool: 'run_ticket_action' });
    else transitions.push({ action: 'DELEGATE', tool: 'run_ticket_action', note: 'delegation wajib untuk DELEGATE' });
  }
  return {
    ticket_id: t.id, phase_id: t.phaseId, phase: phase?.name ?? '', outcome: t.outcome, allowed_actions: keys,
    next_phase: next ? { id: next.id, name: next.name, allowed: !delegated && advance } : null,
    required_pending: pending, is_assignee: t.assignedTo === actor.id, is_member: members.includes(actor.id), transitions,
    actions: {
      add_ticket_activity: { ...need(process, 'Hanya IT setelah fase awal'), stages },
      log_work_time: { ...need(process, 'Hanya IT setelah fase awal'), stages },
      add_attachment: {
        ...need(process || initialEvidence, 'Lampiran proses hanya setelah fase awal; bukti awal hanya pemilik'), stages,
        initialEvidence: { allowed: initialEvidence, stage: initialEvidence ? phase!.name : null, visibility: 'USER_VISIBLE' },
      },
      add_comment: need(canViewTicket(t, actor), 'Bukan pihak tiket ini'),
      add_internal_note: need(it, 'Hanya tim IT'),
      assign_ticket: need(await canAssign(t, actor, exec), 'Aksi CLAIM/ASSIGN tidak tersedia'),
      add_ticket_members: need(await canAddMembers(t, actor, exec), 'Aksi CLAIM/ASSIGN tidak tersedia'),
      run_ticket_action: need(transitions.length > 0, 'Tidak ada aksi tiket yang tersedia'),
    },
    rules: ['ASSIGN tidak memindahkan fase.', 'Lanjut fase mengikuti urutan dan aksi required.', 'Assignment dan member terkunci di fase final.'],
  };
}
