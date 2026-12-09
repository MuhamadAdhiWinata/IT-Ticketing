import { requireAuth } from '~/server/utils/authorize';
import { successResponse } from '~/server/utils/response';
import { getSlaMaster } from '~/server/services/sla-master';
import { z } from 'zod';
import { parse } from '~/server/services/ticketing/common';

const QuerySchema = z.object({ category_id: z.string().min(1).optional() });

export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const query = parse(QuerySchema, getQuery(event));
  return successResponse(await getSlaMaster(query.category_id));
});
