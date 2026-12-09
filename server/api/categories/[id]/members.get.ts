import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { getCategoryMembers } from '~/server/services/layanan-master';
import { successResponse } from '~/server/utils/response';

export default defineEventHandler(async event => {
  await requireClaim(event, CLAIM.MANAGE_MASTER);
  return successResponse(await getCategoryMembers(getRouterParam(event, 'id')!));
});
