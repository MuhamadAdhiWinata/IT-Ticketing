import type { Ticket, WorkOwnershipFilter } from '~/types';
import { isITRole } from './roles';
import { CLAIM, roleHas } from './permissions';

export function defaultWorkOwnership(role?: string | null): WorkOwnershipFilter {
  return isITRole(role) && !roleHas(role, CLAIM.TRIAGE) && !roleHas(role, CLAIM.MANAGE_MASTER) ? 'MINE' : 'ALL';
}

export function matchesWorkOwnership(ticket: Pick<Ticket, 'assignedTo' | 'members'>, userId: string | undefined, filter: WorkOwnershipFilter): boolean {
  return filter === 'ALL' || !!userId && (ticket.assignedTo === userId || ticket.members?.some(member => member.user_id === userId));
}
