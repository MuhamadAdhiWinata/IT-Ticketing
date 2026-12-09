import { isITRole } from '~/utils/roles';
import { desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '~/server/database/client';
import { files } from '~/server/database/schema';
import { successResponse } from '~/server/utils/response';
import { getCurrentUser } from '~/server/utils/user-context';
import { attachmentStage } from '~/server/services/ticketing/attachments';
import { inTx, lockTicket, newId, nowTs, parse, toActor, VISIBILITIES } from '~/server/services/ticketing/common';

const MetadataSchema = z.object({
  stage: z.string().trim().min(1).max(50).optional(),
  visibility: z.enum(VISIBILITIES).default('USER_VISIBLE'),
  file_name: z.string().trim().min(1).max(255),
  file_size: z.string().max(50).nullish(),
  file_path: z.string().max(500).nullish(),
});

export default defineEventHandler(async (event) => {
  const method = event.method;
  const id = getRouterParam(event, 'id');

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Ticket ID required' });
  }

  if (method === 'GET') {
    const user = getCurrentUser(event);
    
    if (!user) {
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    }

    const ticket = await db.query.tickets.findFirst({
      where: (t, { eq: e }) => e(t.id, id),
    });
    if (!ticket) {
      throw createError({ statusCode: 404, statusMessage: 'Ticket not found' });
    }

    // Filter visibility: USER_VISIBLE untuk semua, INTERNAL_ONLY hanya untuk IT_WORKER/SYSTEM_ADMIN
    const isIT = isITRole(user.role, user.dutyActive);

    const results = await db.query.files.findMany({
      where: (a, { eq: e, and: aOp }) => {
        const conditions = [e(a.ticketId, id)];
        if (!isIT) {
          conditions.push(e(a.visibility, 'USER_VISIBLE'));
        }
        return aOp(...conditions);
      },
      orderBy: [desc(files.uploadedAt)],
    });

    return successResponse(results.map(a => ({
      id: a.id,
      stage: a.stage,
      visibility: a.visibility,
      file_name: a.fileName,
      file_size: a.fileSize,
      file_path: a.filePath,
      uploaded_by: a.uploadedBy,
      uploaded_by_name: a.uploadedBy,
      uploaded_at: a.uploadedAt,
    })));
  }

  const user = getCurrentUser(event);
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
  const body = parse(MetadataSchema, await readBody(event));
  await inTx(undefined, async tx => {
    const ticket = await lockTicket(tx, id);
    const stage = await attachmentStage(toActor(user), ticket, body.stage, body.visibility, true);
    await tx.insert(files).values({
      id: newId('ATT'), ticketId: id, stage, visibility: body.visibility,
      fileName: body.file_name, fileSize: body.file_size, filePath: body.file_path,
      uploadedBy: user.id, uploadedAt: nowTs(),
    });
  });

  const { getTicketById } = await import('~/server/utils/tickets');
  const result = await getTicketById(id);
  return successResponse(result);
});
