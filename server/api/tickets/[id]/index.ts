import { CLAIM } from '~/utils/permissions';
import { eq, and, count } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { tickets, files, ticketMembers, worklogs, auditLogs, comments, internalNotes, ticketPhaseLog } from '~/server/database/schema';
import { successResponse } from '~/server/utils/response';
import { getTicketById } from '~/server/utils/tickets';
import { requireClaim } from '~/server/utils/authorize';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id');
  const method = event.method;

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Ticket ID required' });
  }

  if (method === 'GET') {
    const ticket = await getTicketById(id);

    if (!ticket) {
      throw createError({ statusCode: 404, statusMessage: 'Ticket not found' });
    }

    return successResponse(ticket);
  }

  if (method === 'PUT' || method === 'PATCH') {
    await requireClaim(event, CLAIM.IT);
    const body = await readBody(event);
    if (body && ('category' in body || 'category_id' in body)) throw createError({ statusCode: 400, statusMessage: 'Divisi Layanan tiket tidak dapat diubah; jangan kirim category atau category_id.' });

    const existing = await db.query.tickets.findFirst({
      where: (t, { eq: e }) => e(t.id, id),
    });
    if (!existing) {
      throw createError({ statusCode: 404, statusMessage: 'Ticket not found' });
    }

    const newPriority = body.priority ?? existing.priority;
    if (newPriority === 'CRITICAL' && existing.priority !== 'CRITICAL') {
      const rows = await db
        .select({ cnt: count() })
        .from(files)
        .where(eq(files.ticketId, id));
      const cnt = rows[0]?.cnt ?? 0;
      if (cnt === 0) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Ticket CRITICAL membutuhkan minimal 1 lampiran dokumen pendukung.',
        });
      }
    }

    await db.update(tickets).set({
      title: body.title ?? existing.title,
      description: body.description ?? existing.description,
      projectKendala: body.project_kendala ?? existing.projectKendala,
      submodule: body.submodule ?? existing.submodule,
      location: body.location ?? existing.location,
      priority: body.priority ?? existing.priority,
    }).where(eq(tickets.id, id)).execute();

    const result = await getTicketById(id);

    return successResponse(result);
  }

  if (method === 'DELETE') {
    await requireClaim(event, CLAIM.DELETE_TICKET);
    const existing = await db.query.tickets.findFirst({
      where: (t, { eq: e }) => e(t.id, id),
    });
    if (!existing) {
      throw createError({ statusCode: 404, statusMessage: 'Ticket not found' });
    }

    // Anak tiket memakai FK ON DELETE NO ACTION, jadi dihapus lebih dulu.
    await db.transaction(async (tx) => {
      await tx.delete(ticketMembers).where(eq(ticketMembers.ticketId, id)).execute();
      await tx.delete(worklogs).where(eq(worklogs.ticketId, id)).execute();
      await tx.delete(auditLogs).where(eq(auditLogs.ticketId, id)).execute();
      await tx.delete(files).where(eq(files.ticketId, id)).execute();
      await tx.delete(comments).where(eq(comments.ticketId, id)).execute();
      await tx.delete(internalNotes).where(eq(internalNotes.ticketId, id)).execute();
      await tx.delete(ticketPhaseLog).where(eq(ticketPhaseLog.ticketId, id)).execute();
      await tx.delete(tickets).where(eq(tickets.id, id)).execute();
    });

    return successResponse({ id, deleted: true });
  }

  throw createError({ statusCode: 405, statusMessage: 'Method not allowed' });
});
