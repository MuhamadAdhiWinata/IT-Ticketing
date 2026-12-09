import { db } from '~/server/database/client';
import { categories } from '~/server/database/schema';
import { successResponse } from '~/server/utils/response';
import { requireClaim } from '~/server/utils/authorize';
import { CLAIM } from '~/utils/permissions';
import { eq } from 'drizzle-orm';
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
    const body = await readBody(event);
    if (!body.name) throw createError({ statusCode: 400, statusMessage: 'Nama kategori wajib diisi' });

    const id = body.id || `CAT-${Date.now()}`;
    const idTaken = await db.query.categories.findFirst({ where: (c, { eq: e }) => e(c.id, id) });
    if (idTaken) throw createError({ statusCode: 409, statusMessage: 'ID kategori sudah dipakai' });
    await db.insert(categories).values({
      id,
      name: body.name,
    }).execute();

    const created = (await db.select().from(categories).where(eq(categories.id, id)))[0]!;
    return successResponse({ ...created, ...serializeCategory(created) });
  }
});
