import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { categoryPhases } from '~/server/utils/category-phases';
import { successResponse } from '~/server/utils/response';

export default defineEventHandler(async event => {
  await requireClaim(event, CLAIM.MANAGE_MASTER);
  return successResponse(await categoryPhases(getRouterParam(event, 'id')!, true));
});
