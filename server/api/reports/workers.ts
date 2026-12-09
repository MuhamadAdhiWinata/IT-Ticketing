import { eq, and, or, like, between, sql, inArray } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { tickets, worklogs, users } from '~/server/database/schema';
import { itRoles } from '~/utils/roles';
import { successResponse } from '~/server/utils/response';
import { getTicketsWithRelations } from '~/server/utils/tickets';

export default defineEventHandler(async (event) => {
  const usersRes = await db.query.users.findMany({
    where: (u) => inArray(u.role, itRoles().filter(r => r !== 'SYSTEM_ADMIN')),
  });

  const ticketsRes = await getTicketsWithRelations();

  const workerMap: Record<string, any> = {};
  usersRes.forEach(u => {
    workerMap[u.id] = { user: u, totalContributed: 0, completedCount: 0, inProgressCount: 0, totalHours: 0, durations: [] };
  });

  ticketsRes.forEach(ticket => {
    const workersOnTicket = new Set<string>();
    if (ticket.assignedTo && workerMap[ticket.assignedTo]) workersOnTicket.add(ticket.assignedTo);

    ticket.worklogs?.forEach((wl: any) => {
      if (workerMap[wl.worker_id]) {
        workersOnTicket.add(wl.worker_id);
        workerMap[wl.worker_id].totalHours += (wl.duration_minutes || 0) / 60;
        workerMap[wl.worker_id].durations.push(wl.duration_minutes || 0);
      }
    });

    workersOnTicket.forEach(workerId => {
      workerMap[workerId].totalContributed++;
      if (ticket.phase?.is_final) workerMap[workerId].completedCount++;
      if (ticket.phase && !ticket.phase.is_initial && !ticket.phase.is_final) workerMap[workerId].inProgressCount++;
    });
  });

  const results = Object.entries(workerMap).map(([workerId, stats]) => {
    const avgDuration = stats.durations.length > 0
      ? Math.round(stats.durations.reduce((a: number, b: number) => a + b, 0) / stats.durations.length)
      : 0;

    return {
      user: stats.user,
      totalContributed: stats.totalContributed,
      completedCount: stats.completedCount,
      inProgressCount: stats.inProgressCount,
      totalHours: stats.totalHours.toFixed(1),
      avgDuration,
    };
  });

  return successResponse(results);
});
