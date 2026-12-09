import { db } from '~/server/database/client';
import { requireAuth } from '~/server/utils/authorize';
import { successResponse } from '~/server/utils/response';
import { toActor } from '~/server/services/ticketing/common';
import { getAllowedActions } from '~/server/services/ticketing/permissions';

export default defineEventHandler(async (event) => {
  const actor = toActor(await requireAuth(event));
  const id = getRouterParam(event, 'id');
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Ticket ID required' });
  return successResponse(await getAllowedActions(db, actor, id));
});
