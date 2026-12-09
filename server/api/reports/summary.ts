import { eq, and, or, like } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { tickets } from '~/server/database/schema';
import { successResponse } from '~/server/utils/response';
import { getTicketsWithRelations, ticketStateCondition } from '~/server/utils/tickets';

export default defineEventHandler(async (event) => {
  const query = getQuery(event);

  const results = await getTicketsWithRelations((t: any, { eq: e, or: o, like: l, and: a }: any) => {
    const conditions: any[] = [];
    if (query.state) conditions.push(ticketStateCondition(query.state as string));
    if (query.category_id) conditions.push(e(t.categoryId, query.category_id as string));
    if (query.priority) conditions.push(e(t.priority, query.priority as string));
    return conditions.length === 0 ? undefined : (conditions.length === 1 ? conditions[0] : a(...conditions));
  });

  let totalTickets = results.length;
  let completedCount = results.filter(t => t.phase?.is_final).length;
  let inProgressCount = results.filter(t => t.phase && !t.phase.is_initial && !t.phase.is_final).length;
  let totalWorklogHours = 0;
  results.forEach(t => {
    t.worklogs?.forEach((wl: any) => {
      totalWorklogHours += (wl.duration_minutes || 0) / 60;
    });
  });

  return successResponse({
    totalTickets,
    completedCount,
    inProgressCount,
    totalWorklogHours: totalWorklogHours.toFixed(2),
  });
});
