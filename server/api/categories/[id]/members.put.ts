import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { saveCategoryMembers } from '~/server/services/layanan-master';
import { successResponse } from '~/server/utils/response';

export default defineEventHandler(async event => {
  await requireClaim(event, CLAIM.MANAGE_MASTER);
  return successResponse(await saveCategoryMembers(getRouterParam(event, 'id')!, await readBody(event)));
});
