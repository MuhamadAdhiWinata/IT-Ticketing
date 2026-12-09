import { comments, internalNotes } from '~/server/database/schema';
import { serializeComment, serializeInternalNote } from '~/server/utils/serialize';
import { createNotification } from '~/server/utils/notifications';
import { CommentSchema, NoteSchema } from '~/server/utils/validate';
import { type Actor, type DbExec, type UploadInput, fail, inTx, lockTicket, newId, nowTs, parse, requireIT, withFileCleanup } from './common';
import { canViewTicket } from './permissions';
import { uploadFiles, linkFilesToComment } from './files';
import type { FileRecord } from '~/types';

export async function addComment(
  actor: Actor,
  input: { ticketId: string; message: string; files?: UploadInput[] },
  exec?: DbExec
) {
  const v = parse(CommentSchema, { message: input.message });
  const files = input.files ?? [];
  
  return withFileCleanup(track => inTx(exec, async (tx) => {
    const ticket = await lockTicket(tx, input.ticketId);
    if (!canViewTicket(ticket, actor)) fail(403, 'Forbidden: bukan pihak tiket ini');

    const row = {
      id: newId('CMT'),
      ticketId: input.ticketId,
      userId: actor.id,
      userName: actor.name,
      userRole: actor.role,
      message: v.message,
      createdAt: nowTs(),
    };
    await tx.insert(comments).values(row);

    // Upload files and link to comment
    let fileRecords: FileRecord[] = [];
    if (files.length > 0) {
      fileRecords = await uploadFiles(actor, input.ticketId, files, 'USER_VISIBLE', track, tx);
      await linkFilesToComment(row.id, fileRecords.map(f => f.id), tx);
    }

    const notifyId = actor.id === ticket.requestedBy ? ticket.assignedTo : ticket.requestedBy;
    if (notifyId) {
      await createNotification({
        userId: notifyId,
        ticketId: input.ticketId,
        type: 'COMMENT',
        title: 'Komentar Baru',
        message: `${actor.name} mengomentari tiket ${ticket.ticketNumber || ticket.id}: "${row.message.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50)}..."`,
      }, tx);
    }
    return { comment: serializeComment(row), files: fileRecords };
  }));
}

export async function addInternalNote(actor: Actor, input: { ticketId: string; note: string }, exec?: DbExec) {
  requireIT(actor);
  const v = parse(NoteSchema, { note: input.note });
  return inTx(exec, async (tx) => {
    await lockTicket(tx, input.ticketId);
    const row = {
      id: newId('NOTE'),
      ticketId: input.ticketId,
      authorId: actor.id,
      authorName: actor.name,
      note: v.note,
      createdAt: nowTs(),
    };
    await tx.insert(internalNotes).values(row);
    return { note: serializeInternalNote(row) };
  });
}
