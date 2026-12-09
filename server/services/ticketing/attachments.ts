import { z } from 'zod';
import { files, tickets } from '~/server/database/schema';
import { activityStagesFor, canViewTicket, defaultActivityStage, isRequesterSide } from './permissions';
import { phaseOf } from '~/server/services/phases';
import { serializeAttachment } from '~/server/utils/serialize';
import {
  type Actor, type DbExec, type UploadInput, VISIBILITIES,
  fail, lockTicket, inTx, newId, nowTs, parse, requireIT, storeFile, withFileCleanup,
} from './common';

const Schema = z.object({
  ticketId: z.string().min(1),
  stage: z.string().min(1).max(50).optional(),
  visibility: z.enum(VISIBILITIES).default('USER_VISIBLE'),
});

export async function attachmentStage(actor: Actor, ticket: typeof tickets.$inferSelect, stage: string | undefined, visibility: string, allowInitialEvidence: boolean, exec?: DbExec) {
  if (!canViewTicket(ticket, actor)) fail(403, 'Forbidden: bukan pihak tiket ini');
  const phase = await phaseOf(ticket);
  if (allowInitialEvidence && phase?.isInitial && isRequesterSide(ticket, actor) && stage === phase.name && visibility === 'USER_VISIBLE') return phase.name;
  requireIT(actor);
  const current = await defaultActivityStage(ticket);
  const selected = stage ?? current;
  if (!(await activityStagesFor(ticket, exec)).includes(selected)) fail(409, 'Tahap lampiran belum tercapai');
  return selected;
}

// Insert baris attachment untuk file yang sudah disimpan; dipakai ulang oleh aktivitas & workflow.
export async function insertAttachments(
  tx: DbExec, track: string[], actor: Actor, ticketId: string, stage: string,
  defaultVisibility: string, ts: string, uploads: UploadInput[],
) {
  const out: ReturnType<typeof serializeAttachment>[] = [];
  for (const f of uploads) {
    const stored = await storeFile(track, ticketId, f);
    const row = {
      id: newId('ATT'),
      ticketId,
      stage,
      visibility: f.visibility ?? defaultVisibility,
      fileName: stored.fileName,
      fileSize: stored.fileSize,
      filePath: stored.url,
      uploadedBy: actor.id,
      uploadedAt: ts,
    };
    await tx.insert(files).values(row);
    out.push(serializeAttachment({ ...row, uploadedByName: actor.name }));
  }
  return out;
}

export async function addAttachments(
  actor: Actor,
  input: { ticketId: string; stage?: string; visibility?: string; files: UploadInput[] },
  exec?: DbExec,
  allowInitialEvidence = false,
) {
  const v = parse(Schema, input);
  if (input.files.length === 0) fail(400, 'files: minimal 1 file');
  return withFileCleanup(track => inTx(exec, async (tx) => {
    const ticket = await lockTicket(tx, v.ticketId);
    const stage = await attachmentStage(actor, ticket, v.stage, v.visibility,
      allowInitialEvidence && input.files.every(f => !f.visibility || f.visibility === 'USER_VISIBLE'), tx);
    const created = await insertAttachments(tx, track, actor, v.ticketId, stage, v.visibility, nowTs(), input.files);
    return { attachments: created };
  }));
}
