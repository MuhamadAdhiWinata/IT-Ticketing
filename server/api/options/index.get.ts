import { requireAuth } from '~/server/utils/authorize';
import { successResponse } from '~/server/utils/response';
import { getOptions } from '~/server/services/option-master';

export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const { category_id } = getQuery(event);
  return successResponse(await getOptions(typeof category_id === 'string' && category_id ? category_id : null));
});
