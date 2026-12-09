import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categories, categoryPhases, phaseActions, ticketPhaseLog, tickets, userLayanan } from '~/server/database/schema';
import { canTriageRole } from '~/utils/roles';
import type { ActionKey, ActionRole, PhaseDef, PhaseTicketRef } from '~/types';
import { type Actor, type DbExec, fail, isIT, lockTicket, newId, nowTs } from './ticketing/common';

// ── Fase per Divisi Layanan (cache memori 5 detik; clearPhaseCache() setelah admin mengubah fase/aksi) ──
let cache = new Map<string, { at: number; phases: PhaseDef[] }>();
export const clearPhaseCache = () => { cache = new Map(); };

export async function loadPhases(categoryId: string): Promise<PhaseDef[]> {
  const hit = cache.get(categoryId);
  if (hit && Date.now() - hit.at < 5000) return hit.phases;
  const rows = await db.select().from(categoryPhases).where(eq(categoryPhases.categoryId, categoryId))
    .orderBy(asc(categoryPhases.sortOrder), asc(categoryPhases.id));
  const acts = rows.length ? await db.select().from(phaseActions).where(inArray(phaseActions.phaseId, rows.map(r => r.id))) : [];
  const phases: PhaseDef[] = rows.map(r => ({
    id: r.id, categoryId: r.categoryId, name: r.name, sortOrder: r.sortOrder,
    isInitial: !!r.isInitial, isFinal: !!r.isFinal, pausesSla: !!r.pausesSla, isActive: !!r.isActive,
    actions: acts.filter(a => a.phaseId === r.id).map(a => ({ key: a.actionKey as ActionKey, roles: a.allowedRoles, required: !!a.required })),
  }));
  cache.set(categoryId, { at: Date.now(), phases });
  return phases;
}

// Fase aktif divisi, urut sort_order.
export async function getPhases(categoryId: string): Promise<PhaseDef[]> {
  return (await loadPhases(categoryId)).filter(p => p.isActive);
}

// Fase tiket menurut tickets.phase_id (fase yang sudah dinonaktifkan tetap dikenali untuk tiket lama).
export async function phaseOf(ticket: Pick<PhaseTicketRef, 'categoryId' | 'phaseId'>): Promise<PhaseDef | null> {
  if (!ticket.categoryId || !ticket.phaseId) return null;
  return (await loadPhases(ticket.categoryId)).find(p => p.id === ticket.phaseId) ?? null;
}

export async function initialPhase(categoryId: string): Promise<PhaseDef> {
  return (await getPhases(categoryId)).find(p => p.isInitial) ?? fail(409, 'Divisi layanan belum punya fase awal');
}

export async function finalPhase(categoryId: string): Promise<PhaseDef> {
  return (await getPhases(categoryId)).find(p => p.isFinal) ?? fail(409, 'Divisi layanan belum punya fase akhir');
}

// Fase aktif berikutnya menurut sort_order; null bila sudah yang terakhir.
export async function nextPhase(phaseId: string): Promise<PhaseDef | null> {
  const [row] = await db.select({ categoryId: categoryPhases.categoryId }).from(categoryPhases).where(eq(categoryPhases.id, phaseId));
  if (!row) return null;
  const list = await getPhases(row.categoryId);
  const cur = (await loadPhases(row.categoryId)).find(p => p.id === phaseId)!;
  return list.find(p => p.sortOrder > cur.sortOrder) ?? null;
}

// Fase penjeda SLA pertama (pauses_sla); null bila divisi tidak punya.
export async function pausePhase(categoryId: string): Promise<PhaseDef | null> {
  return (await getPhases(categoryId)).find(p => p.pausesSla) ?? null;
}

// Fase non-final dengan sort_order tertinggi: tujuan REOPEN.
export async function lastWorkPhase(categoryId: string): Promise<PhaseDef> {
  return (await getPhases(categoryId)).filter(p => !p.isFinal).at(-1) ?? fail(409, 'Divisi layanan belum punya fase kerja');
}

// ── Peran dan izin aksi ──
// ADMIN = PM (klaim ticket.triage, sama dengan canTriageRole di permissions.ts) atau user_layanan.is_admin=1 di divisi tiket.
// MEMBER = peran IT (klaim it.access), tanpa wajib baris user_layanan: semua worker melihat semua tiket (rencana,
// keputusan terkunci). REQUESTER = pemohon tiket. Satu aktor bisa memegang beberapa peran sekaligus.
export async function rolesOf(actor: Actor, ticket: Pick<PhaseTicketRef, 'categoryId' | 'requestedBy'>, exec: DbExec = db): Promise<ActionRole[]> {
  const roles: ActionRole[] = [];
  let admin = canTriageRole(actor.role, actor.dutyActive);
  if (!admin && ticket.categoryId) {
    const [row] = await exec.select({ a: userLayanan.isAdmin }).from(userLayanan)
      .where(and(eq(userLayanan.userId, actor.id), eq(userLayanan.categoryId, ticket.categoryId)));
    admin = !!row?.a;
  }
  if (admin) roles.push('ADMIN');
  if (isIT(actor)) roles.push('MEMBER');
  if (ticket.requestedBy === actor.id) roles.push('REQUESTER');
  return roles;
}

export async function can(actor: Actor, ticket: PhaseTicketRef, key: ActionKey, exec: DbExec = db): Promise<boolean> {
  const action = (await phaseOf(ticket))?.actions.find(a => a.key === key);
  if (!action) return false;
  const mine = await rolesOf(actor, ticket, exec);
  return action.roles.some(r => mine.includes(r));
}

// 409 bila aksi tidak aktif di fase tiket; 403 bila aktor tidak memegang peran yang diizinkan.
export async function assertCan(actor: Actor, ticket: PhaseTicketRef, key: ActionKey, exec: DbExec = db): Promise<PhaseDef> {
  const phase = await phaseOf(ticket);
  if (!phase) fail(409, 'Tiket belum punya fase');
  const action = phase.actions.find(a => a.key === key);
  if (!action) fail(409, `Aksi ${key} tidak tersedia di fase "${phase.name}"`);
  const mine = await rolesOf(actor, ticket, exec);
  if (!action.roles.some(r => mine.includes(r))) fail(403, `Anda tidak berhak melakukan aksi ${key} di fase "${phase.name}"`);
  return phase;
}

export async function allowedActions(actor: Actor, ticket: PhaseTicketRef, exec: DbExec = db): Promise<ActionKey[]> {
  const phase = await phaseOf(ticket);
  if (!phase) return [];
  const mine = await rolesOf(actor, ticket, exec);
  return phase.actions.filter(a => a.roles.some(r => mine.includes(r))).map(a => a.key);
}

// Aksi required yang belum terpenuhi. Bukti per kunci ada di EVIDENCE; kunci tanpa bukti yang dikenal dianggap belum
// terpenuhi (aman: menahan "lanjut fase"). Tambah entri di sini saat L2b memberi bukti baru (kolom/audit) per aksi.
const EVIDENCE: Partial<Record<ActionKey, (t: PhaseTicketRef) => boolean>> = {
  TRIAGE_FORM: t => !!t.ticketType,
};
export function requiredPending(ticket: PhaseTicketRef, phase: PhaseDef): ActionKey[] {
  return phase.actions.filter(a => a.required && !EVIDENCE[a.key]?.(ticket)).map(a => a.key);
}

// ── Perpindahan fase ──
// Satu log terbuka per tiket: log terbuka ditutup (left_at) lalu log baru dibuka pada waktu yang sama; waktu dijepit
// agar tidak mundur dari entered_at log sebelumnya. Pemanggil memegang transaksi dan kunci baris tiket.
export async function enterPhase(tx: DbExec, ticket: { id: string }, phaseId: string, actorId: string | null, opts: { outcome?: string | null } = {}) {
  const current = await lockTicket(tx, ticket.id);
  const from = await phaseOf(current);
  const to = await phaseOf({ categoryId: current.categoryId, phaseId });
  if (!to) fail(409, 'Fase tujuan tidak tersedia di divisi tiket');
  if (from && to.sortOrder > from.sortOrder) {
    const pending = requiredPending(current, from);
    if (pending.length) fail(409, `Aksi wajib belum dilakukan: ${pending.join(', ')}`);
  }
  const open = await tx.select().from(ticketPhaseLog).where(and(eq(ticketPhaseLog.ticketId, ticket.id), isNull(ticketPhaseLog.leftAt)));
  const at = [nowTs(), ...open.map(r => r.enteredAt)].sort().at(-1)!;
  if (open.length) {
    await tx.update(ticketPhaseLog).set({ leftAt: at }).where(inArray(ticketPhaseLog.id, open.map(r => r.id)));
  }
  await tx.insert(ticketPhaseLog).values({ id: newId('TPL'), ticketId: ticket.id, phaseId, enteredAt: at, leftAt: null, by: actorId });
  await tx.update(tickets).set({ phaseId, ...(opts.outcome !== undefined ? { outcome: opts.outcome } : {}) }).where(eq(tickets.id, ticket.id));
  return at;
}

// Tiket baru: buka log di fase awal divisi. Mengembalikan fase awal agar pemanggil mengisi tickets.phase_id.
export async function initialPhaseLog(tx: DbExec, ticketId: string, categoryId: string, actorId: string | null): Promise<PhaseDef> {
  const phase = await initialPhase(categoryId);
  await tx.insert(ticketPhaseLog).values({ id: newId('TPL'), ticketId, phaseId: phase.id, enteredAt: nowTs(), leftAt: null, by: actorId });
  return phase;
}

