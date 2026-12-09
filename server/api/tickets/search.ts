import { isITRole } from '~/utils/roles';
import { serializeTicket } from '~/server/utils/serialize';
import { loadTicketPhases, loadTicketCategories } from '~/server/utils/tickets';
import { or, and, like, eq, sql } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { tickets, users } from '~/server/database/schema';
import { successResponse } from '~/server/utils/response';
import { getCurrentUserId, getCurrentUser } from '~/server/utils/user-context';
import { loadOrgMaps, resolveCompanyOf, resolveDivisionOf } from '~/server/utils/org';

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const q = (query.q as string || '').trim();
  const limit = Math.min(parseInt(query.limit as string) || 8, 20);
  const user = getCurrentUser(event);
  const userId = getCurrentUserId(event);

  const userRole = user?.role;
  const categoryId = (query.category_id as string || '').trim();
  const byCategory = categoryId ? eq(tickets.categoryId, categoryId) : undefined;

  if (!q) {
    const whereClause = !isITRole(userRole, user?.dutyActive)
      ? eq(tickets.requestedBy, userId)
      : undefined;

    const results = await db.query.tickets.findMany({
      where: and(whereClause, byCategory),
      orderBy: (t, { desc }) => desc(t.createdAt),
      limit,
    });
    return successResponse(await enrichTickets(results));
  }

  // Find user IDs matching name
  const matchingUsers = await db.query.users.findMany({
    where: (u, { like: l }) => l(u.name, `%${q}%`),
    columns: { id: true },
  });
  const matchingUserIds = matchingUsers.map(u => u.id);

  const searchPattern = `%${q}%`;

  // Build OR conditions: ticket id, title, or requester in matching users
  const conditions: any[] = [
    like(tickets.id, searchPattern),
    like(tickets.title, searchPattern),
  ];
  if (matchingUserIds.length > 0) {
    conditions.push(
      sql`${tickets.requestedBy} IN (${sql.join(matchingUserIds.map(id => sql`${id}`), sql`, `)})`
    );
  }

  let baseWhere = or(...conditions);
  if (!isITRole(userRole, user?.dutyActive)) {
    baseWhere = or(
      and(baseWhere, eq(tickets.requestedBy, userId)),
      eq(tickets.requestedBy, userId),
    );
  }

  const results = await db.query.tickets.findMany({
    where: and(baseWhere, byCategory),
    orderBy: (t, { desc }) => desc(t.createdAt),
    limit,
  });

  return successResponse(await enrichTickets(results));
});

async function enrichTickets(ticketList: any[]) {
  if (ticketList.length === 0) return [];
  const phases = await loadTicketPhases(ticketList);
  const categoryNames = await loadTicketCategories(ticketList);
  const summary = (t: any) => {
    const s = serializeTicket({ ...t, phase: phases.get(t.phaseId) });
    return { phase: s.phase, outcome: s.outcome, status_label: s.status_label, category: categoryNames.get(t.categoryId) ?? '', category_id: t.categoryId };
  };

  const userIds = [
    ...new Set(
      ticketList.map(t => t.requestedBy).filter(Boolean)
    ),
  ];

  if (userIds.length === 0) {
    return ticketList.map(t => ({
      id: t.id,
      title: t.title,
      ...summary(t),
      priority: t.priority,
      requestedByName: '',
      requestedByDept: t.requestedByDept || '',
    }));
  }

  const userList = await db.query.users.findMany({
    where: (u, { inArray: i }) => i(u.id, userIds),
  });
  const maps = await loadOrgMaps(userList.map(u => u.companyId), userList.map(u => u.divisionId));
  const userMap = new Map(userList.map(u => [u.id, u]));

  return ticketList.map(t => {
    const requester = userMap.get(t.requestedBy);
    return {
      id: t.id,
      title: t.title,
      ...summary(t),
      priority: t.priority,
      requestedByName: requester?.name || '',
      requestedByDept: t.requestedByDept || '',
      requested_by_company: requester ? (resolveCompanyOf(requester, maps) || '') : '',
      requested_by_division: requester ? (resolveDivisionOf(requester, maps) || '') : '',
    };
  });
}
