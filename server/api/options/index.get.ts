import { requireAuth, requireClaim } from '~/server/utils/authorize';
import { successResponse } from '~/server/utils/response';
import { getOptions, getOptionEditor } from '~/server/services/option-master';
import { CLAIM } from '~/utils/permissions';

export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const { category_id, editor } = getQuery(event);
  if (editor === '1') {
    await requireClaim(event, CLAIM.MANAGE_MASTER);
    return successResponse(await getOptionEditor(typeof category_id === 'string' && category_id ? category_id : null));
  }
  return successResponse(await getOptions(typeof category_id === 'string' && category_id ? category_id : null));
});
