import { createError } from 'h3';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '~/server/database/client';
import { tickets, ticketMembers, categoryPhases } from '~/server/database/schema';
import { serializeTicket } from '~/server/utils/serialize';
import { fileStorage } from '~/server/services/storage';
import { sanitizeFilename } from '~/server/utils/upload';
import { isITRole, itRoles } from '~/utils/roles';

export type DbExec = typeof db;

export interface Actor {
  id: string;
  name: string;
  role: string;
  // Pemilik jadwal duty aktif: klaim DUTY_ENGINEER digabung, dan log yang ditulisnya ditandai on_duty.
  dutyActive?: boolean;
}

export { isITRole, itRoles };
export const isIT = (a: Actor) => isITRole(a.role, a.dutyActive);

export function toActor(user: { id: string; name: string; role: string; dutyActive?: boolean }): Actor {
  return { id: user.id, name: user.name, role: user.role, dutyActive: !!user.dutyActive };
}

export function fail(status: number, message: string, data?: Record<string, unknown>): never {
  throw createError({ statusCode: status, statusMessage: message, data });
}

export function requireIT(actor: Actor) {
  if (!isIT(actor)) fail(403, 'Forbidden: butuh klaim it.access (tim IT)');
}

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  fail(400, r.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
}

export function nowTs(): string {
  return new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);
}

export function hm(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ms dipaksa naik monoton supaya urutan leksikografis ID = urutan pembuatan.
let lastMs = 0;
export function newId(prefix: string): string {
  const ms = Math.max(Date.now(), lastMs + 1);
  lastMs = ms;
  return `${prefix}-${ms}-${Math.random().toString(36).slice(2, 6)}`;
}

// Memakai transaksi yang diberikan pemanggil (savepoint) atau membuka yang baru.
export function inTx<T>(exec: DbExec | undefined, fn: (tx: DbExec) => Promise<T>): Promise<T> {
  return (exec ?? db).transaction(tx => fn(tx as unknown as DbExec));
}

export async function lockTicket(tx: DbExec, id: string) {
  const rows = await tx.select().from(tickets).where(eq(tickets.id, id)).for('update');
  if (!rows[0]) fail(404, 'Ticket not found');
  return rows[0];
}

export async function getTicketRow(exec: DbExec, id: string) {
  const rows = await exec.select().from(tickets).where(eq(tickets.id, id));
  if (!rows[0]) fail(404, 'Ticket not found');
  return rows[0];
}

export async function getMemberIds(exec: DbExec, ticketId: string): Promise<string[]> {
  const rows = await exec.select({ userId: ticketMembers.userId }).from(ticketMembers).where(eq(ticketMembers.ticketId, ticketId));
  return rows.map(r => r.userId);
}

export async function ticketSummary(exec: DbExec, id: string) {
  const t = await getTicketRow(exec, id);
  const [phase] = t.phaseId ? await exec.select().from(categoryPhases).where(eq(categoryPhases.id, t.phaseId)) : [];
  const serialized = serializeTicket({ ...t, phase });
  return {
    id: t.id,
    ticket_number: t.ticketNumber,
    phase: serialized.phase,
    outcome: serialized.outcome,
    status_label: serialized.status_label,
    assigned_to: t.assignedTo,
    process_started_at: t.processStartedAt,
  };
}

// ── File ──
export const VISIBILITIES = ['USER_VISIBLE', 'INTERNAL_ONLY'] as const;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface UploadInput {
  fileName: string;
  data: Buffer;
  visibility?: (typeof VISIBILITIES)[number];
}

// File yang sudah tertulis ke storage dihapus bila langkah DB sesudahnya gagal.
export async function withFileCleanup<T>(fn: (track: string[]) => Promise<T>): Promise<T> {
  const stored: string[] = [];
  try {
    return await fn(stored);
  } catch (e) {
    await Promise.all(stored.map(p => fileStorage.delete(p)));
    throw e;
  }
}

export async function storeFile(track: string[], ticketId: string, file: UploadInput) {
  if (file.data.length === 0) fail(400, `File kosong: ${file.fileName}`);
  if (file.data.length > MAX_FILE_BYTES) fail(400, `File melebihi 50 MB: ${file.fileName}`);
  const fileName = sanitizeFilename(file.fileName || 'file');
  const safeId = ticketId.replace(/[^a-zA-Z0-9-_]/g, '_');
  const relPath = `uploads/${safeId}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${fileName}`;
  const uploaded = await fileStorage.upload({ name: fileName, size: file.data.length, data: file.data }, relPath);
  track.push(relPath);
  return { fileName, url: uploaded.url, fileSize: `${(file.data.length / 1024).toFixed(1)} KB` };
}
