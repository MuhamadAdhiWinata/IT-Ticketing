import { successResponse } from '~/server/utils/response';
import { getTicketById } from '~/server/utils/tickets';
import { requireAuth } from '~/server/utils/authorize';
import { parseMultipart, cleanupTempFiles, readUploads } from '~/server/utils/upload';
import { toActor } from '~/server/services/ticketing/common';
import { runTicketAction, TICKET_ACTIONS } from '~/server/services/ticketing/workflow';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id');
  const user = await requireAuth(event);
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Ticket ID required' });

  let action = 'NEXT_PHASE';
  let fromPhase = '';
  let notes = '';
  let delegation: any;
  let solution: any;
  let parsed: Awaited<ReturnType<typeof parseMultipart>> | null = null;

  const ct = event.node.req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data')) {
    parsed = await parseMultipart(event.node.req, process.env.UPLOAD_DIR || './server/uploads');
    action = parsed.fields.action || action;
    fromPhase = parsed.fields.from_phase || '';
    notes = parsed.fields.notes || '';
    if (parsed.fields.delegation) {
      try { delegation = JSON.parse(parsed.fields.delegation); } catch {
        await cleanupTempFiles(parsed.files);
        throw createError({ statusCode: 400, statusMessage: 'delegation bukan JSON valid' });
      }
    }
    if (parsed.fields.solution) {
      try { solution = JSON.parse(parsed.fields.solution); } catch {
        await cleanupTempFiles(parsed.files);
        throw createError({ statusCode: 400, statusMessage: 'solution bukan JSON valid' });
      }
    }
  } else {
    const body = await readBody(event);
    action = body?.action || action;
    fromPhase = body?.from_phase;
    notes = body?.notes || '';
    delegation = body?.delegation;
    solution = body?.solution;
  }

  try {
    await runTicketAction(toActor(user), {
      ticketId: id,
      fromPhase,
      action: action as (typeof TICKET_ACTIONS)[number],
      notes,
      delegation: delegation ?? undefined,
      solution: solution ?? undefined,
      files: parsed ? await readUploads(parsed.files) : [],
    });
  } finally {
    if (parsed) await cleanupTempFiles(parsed.files);
  }

  return successResponse(await getTicketById(id));
});
