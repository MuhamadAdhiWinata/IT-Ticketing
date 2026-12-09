import { requireClaim } from '~/server/utils/authorize';
import { successResponse } from '~/server/utils/response';
import { saveOptions } from '~/server/services/option-master';
import { CLAIM } from '~/utils/permissions';

export default defineEventHandler(async (event) => {
  await requireClaim(event, CLAIM.MANAGE_MASTER);
  return successResponse(await saveOptions(await readBody(event)));
});
