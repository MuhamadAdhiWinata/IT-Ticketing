import { db } from '~/server/database/client';
import { successResponse } from '~/server/utils/response';
import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { saveCategory } from '~/server/services/layanan-master';
import { serializeCategory } from '~/server/utils/serialize';
import { categoryPhases } from '~/server/utils/category-phases';

export default defineEventHandler(async (event) => {
  const method = event.method;

  if (method === 'GET') {
    const results = await db.query.categories.findMany({
      orderBy: (c, { asc }) => [asc(c.sortOrder), asc(c.name)],
    });
    return successResponse(await Promise.all(results.map(async c => ({ ...c, ...serializeCategory(c), phases: await categoryPhases(c.id) }))));
  }

  if (method === 'POST') {
    await requireClaim(event, CLAIM.MANAGE_MASTER);
    const created = await saveCategory(await readBody(event));
    return successResponse({ ...created, ...serializeCategory(created), phases: await categoryPhases(created.id) });
  }
});
