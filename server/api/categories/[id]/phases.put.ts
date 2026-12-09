import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { saveCategoryPhases } from '~/server/services/layanan-master';
import { categoryPhases } from '~/server/utils/category-phases';
import { successResponse } from '~/server/utils/response';

export default defineEventHandler(async event => {
  await requireClaim(event, CLAIM.MANAGE_MASTER);
  const id = getRouterParam(event, 'id')!;
  await saveCategoryPhases(id, await readBody(event));
  return successResponse(await categoryPhases(id, true));
});
