import { db } from '~/server/database/client';
import { successResponse } from '~/server/utils/response';
import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { saveCategory, deleteCategory } from '~/server/services/layanan-master';
import { serializeCategory } from '~/server/utils/serialize';
import { categoryPhases } from '~/server/utils/category-phases';

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id');
  const method = event.method;

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Category ID required' });
  }

  if (method === 'GET') {
    const category = await db.query.categories.findFirst({
      where: (c, { eq: e }) => e(c.id, id),
    });
    if (!category) {
      throw createError({ statusCode: 404, statusMessage: 'Category not found' });
    }
    return successResponse({ ...category, ...serializeCategory(category), phases: await categoryPhases(category.id) });
  }

  if (method === 'PUT') {
    await requireClaim(event, CLAIM.MANAGE_MASTER);
    const updatedCategory = await saveCategory(await readBody(event), id);
    return successResponse({ ...updatedCategory, ...serializeCategory(updatedCategory), phases: await categoryPhases(id) });
  }

  if (method === 'DELETE') {
    await requireClaim(event, CLAIM.MANAGE_MASTER);
    await deleteCategory(id);
    return successResponse({ id, deleted: true });
  }

  throw createError({ statusCode: 405, statusMessage: 'Method not allowed' });
});
