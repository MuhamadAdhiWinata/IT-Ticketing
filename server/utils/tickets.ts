import { db } from '~/server/database/client';
import { categories, categoryPhases, ticketPhaseLog, tickets } from '~/server/database/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { createError } from 'h3';
import { serializeTicket } from './serialize';
import { loadOrgMaps, resolveCompanyOf, resolveDivisionOf } from './org';
import { computeSla } from '~/utils/slaCalc';
import { getSlaMaster } from '~/server/services/sla-master';
export function stateCondition(state?: string) {
  if (!state) return undefined;
  if (state === 'AWAL') return eq(categoryPhases.isInitial, 1);
  if (state === 'AKHIR') return eq(categoryPhases.isFinal, 1);
  if (state === 'BERJALAN') return and(eq(categoryPhases.isInitial, 0), eq(categoryPhases.isFinal, 0));
  throw createError({ statusCode: 400, statusMessage: 'state: gunakan AWAL, BERJALAN, atau AKHIR' });
}

export function ticketStateCondition(state: string) {
  return inArray(tickets.phaseId, db.select({ id: categoryPhases.id }).from(categoryPhases).where(stateCondition(state)));
}

export async function loadTicketPhases(list: { phaseId: string | null }[]) {
  const ids = [...new Set(list.flatMap(t => t.phaseId ? [t.phaseId] : []))];
  const rows = ids.length ? await db.select().from(categoryPhases).where(inArray(categoryPhases.id, ids)) : [];
  return new Map(rows.map(p => [p.id, p]));
}

export async function loadTicketCategories(list: { categoryId: string | null }[]) {
  const ids = [...new Set(list.flatMap(t => t.categoryId ? [t.categoryId] : []))];
  const rows = ids.length ? await db.select({ id: categories.id, name: categories.name }).from(categories).where(inArray(categories.id, ids)) : [];
  return new Map(rows.map(c => [c.id, c.name]));
}

export async function loadPhaseLogs(ticketIds: string[]) {
  if (!ticketIds.length) return [];
  const rows = await db.select({
    ticketId: ticketPhaseLog.ticketId, phaseId: ticketPhaseLog.phaseId, phaseName: categoryPhases.name,
    enteredAt: ticketPhaseLog.enteredAt, leftAt: ticketPhaseLog.leftAt,
    isInitial: categoryPhases.isInitial, isFinal: categoryPhases.isFinal, pausesSla: categoryPhases.pausesSla,
  }).from(ticketPhaseLog).innerJoin(categoryPhases, eq(categoryPhases.id, ticketPhaseLog.phaseId))
    .where(inArray(ticketPhaseLog.ticketId, ticketIds)).orderBy(ticketPhaseLog.enteredAt, ticketPhaseLog.id);
  return rows.map(p => ({ ...p, isInitial: !!p.isInitial, isFinal: !!p.isFinal, pausesSla: !!p.pausesSla }));
}

export interface ResolvedUser {
  name: string;
  companyName: string;
  divisionName: string;
}

async function resolveUserNames(userIds: Array<string | null | undefined>): Promise<Map<string, ResolvedUser>> {
  if (userIds.length === 0) return new Map();
  const uniqueIds = [...new Set(userIds.filter((id): id is string => !!id))];
  if (uniqueIds.length === 0) return new Map();
  const rows = await db.query.users.findMany({
    where: (u, { inArray: i }) => i(u.id, uniqueIds),
  });
  const maps = await loadOrgMaps(
    rows.map(r => r.companyId),
    rows.map(r => r.divisionId),
  );
  const map = new Map<string, ResolvedUser>();
  for (const r of rows) {
    map.set(r.id, {
      name: r.name,
      companyName: resolveCompanyOf(r, maps) || '',
      divisionName: resolveDivisionOf(r, maps) || '',
    });
  }
  return map;
}

export async function getTicketsWithRelations(whereClause?: any) {
  const ticketsList = await db.query.tickets.findMany({ where: whereClause });
  if (ticketsList.length === 0) return [];

  const ticketIds = ticketsList.map(t => t.id);
  const phaseIds = [...new Set(ticketsList.flatMap(t => t.phaseId ? [t.phaseId] : []))];
  const categoryIds = [...new Set(ticketsList.flatMap(t => t.categoryId ? [t.categoryId] : []))];

  const [worklogsList, auditLogsList, attachmentsList, membersList, slaMasters, phases, phaseLogs, categoryNames] = await Promise.all([
    db.query.worklogs.findMany({ where: (w, { inArray: i }) => i(w.ticketId, ticketIds) }),
    db.query.auditLogs.findMany({ where: (a, { inArray: i }) => i(a.ticketId, ticketIds) }),
    db.query.files.findMany({ where: (a, { inArray: i }) => i(a.ticketId, ticketIds) }),
    db.query.ticketMembers.findMany({ where: (m, { inArray: i }) => i(m.ticketId, ticketIds) }),
    Promise.all(categoryIds.map(async id => [id, await getSlaMaster(id)] as const)),
    phaseIds.length ? db.select().from(categoryPhases).where(inArray(categoryPhases.id, phaseIds)) : [],
    loadPhaseLogs(ticketIds),
    loadTicketCategories(ticketsList),
  ]);
  const phaseMap = new Map(phases.map(p => [p.id, p]));
  const slaMap = new Map(slaMasters);

  // Resolve user names
  const allUserIds = [
    ...ticketsList.map(t => t.createdBy),
    ...ticketsList.map(t => t.requestedBy),
    ...ticketsList.map(t => t.assignedTo),
    ...ticketsList.map(t => t.createdByAdminId),
    ...worklogsList.map(w => w.workerId),
    ...auditLogsList.map(a => a.performedBy),
    ...attachmentsList.map(a => a.uploadedBy),
    ...membersList.map(m => m.userId),
  ];
  const userMap = await resolveUserNames(allUserIds);

  return ticketsList.map(ticket => {
    const phaseLog = phaseLogs.filter(p => p.ticketId === ticket.id);
    return serializeTicket({
      ...ticket,
      category: categoryNames.get(ticket.categoryId!) ?? '',
      phaseLog,
      phase: ticket.phaseId ? phaseMap.get(ticket.phaseId) ?? null : null,
      sla: ticket.categoryId && slaMap.has(ticket.categoryId) ? computeSla({ ...ticket, phaseLog }, slaMap.get(ticket.categoryId)!) : null,
      worklogs: worklogsList.filter(w => w.ticketId === ticket.id).map(w => ({ ...w, workerName: userMap.get(w.workerId)?.name || '' })),
      auditLogs: auditLogsList.filter(a => a.ticketId === ticket.id).map(a => ({ ...a, performedByName: userMap.get(a.performedBy)?.name || '' })),
      attachments: attachmentsList.filter(a => a.ticketId === ticket.id).map(a => ({ ...a, uploadedByName: userMap.get(a.uploadedBy)?.name || '' })),
      members: membersList.filter(m => m.ticketId === ticket.id).map(m => ({ ...m, userName: userMap.get(m.userId)?.name || '' })),
      createdByAdminName: ticket.createdByAdminId ? userMap.get(ticket.createdByAdminId)?.name ?? null : null,
      creator: userMap.get(ticket.createdBy) || { name: '' },
      requester: userMap.get(ticket.requestedBy) || { name: '' },
      assignee: ticket.assignedTo ? (userMap.get(ticket.assignedTo) || { name: '' }) : null,
    });
  });
}

export async function getTicketById(ticketId: string) {
  const ticket = await db.query.tickets.findFirst({
    where: (t, { eq: e }) => e(t.id, ticketId),
  });
  if (!ticket) return null;

  const [worklogsList, auditLogsList, attachmentsList, membersList, slaMaster, phases, phaseLog, categoryNames] = await Promise.all([
    db.query.worklogs.findMany({ where: (w, { eq: e }) => e(w.ticketId, ticketId) }),
    db.query.auditLogs.findMany({ where: (a, { eq: e }) => e(a.ticketId, ticketId) }),
    db.query.files.findMany({ where: (a, { eq: e }) => e(a.ticketId, ticketId) }),
    db.query.ticketMembers.findMany({ where: (m, { eq: e }) => e(m.ticketId, ticketId) }),
    ticket.categoryId ? getSlaMaster(ticket.categoryId) : null,
    ticket.phaseId ? db.select().from(categoryPhases).where(eq(categoryPhases.id, ticket.phaseId)) : [],
    loadPhaseLogs([ticketId]),
    loadTicketCategories([ticket]),
  ]);

  const allUserIds = [
    ticket.createdBy,
    ticket.requestedBy,
    ticket.assignedTo,
    ticket.createdByAdminId,
    ...worklogsList.map(w => w.workerId),
    ...auditLogsList.map(a => a.performedBy),
    ...attachmentsList.map(a => a.uploadedBy),
    ...membersList.map(m => m.userId),
  ];
  const userMap = await resolveUserNames(allUserIds);

  return serializeTicket({
    ...ticket,
    category: categoryNames.get(ticket.categoryId!) ?? '',
    phaseLog,
    phase: phases[0] ?? null,
    sla: slaMaster ? computeSla({ ...ticket, phaseLog }, slaMaster) : null,
    worklogs: worklogsList.map(w => ({ ...w, workerName: userMap.get(w.workerId)?.name || '' })),
    auditLogs: auditLogsList.map(a => ({ ...a, performedByName: userMap.get(a.performedBy)?.name || '' })),
    attachments: attachmentsList.map(a => ({ ...a, uploadedByName: userMap.get(a.uploadedBy)?.name || '' })),
    members: membersList.map(m => ({ ...m, userName: userMap.get(m.userId)?.name || '' })),
    createdByAdminName: ticket.createdByAdminId ? userMap.get(ticket.createdByAdminId)?.name ?? null : null,
    creator: userMap.get(ticket.createdBy) || { name: '' },
    requester: userMap.get(ticket.requestedBy) || { name: '' },
    assignee: ticket.assignedTo ? (userMap.get(ticket.assignedTo) || { name: '' }) : null,
  });
}
