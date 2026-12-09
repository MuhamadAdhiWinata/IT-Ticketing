import { describe, expect, it } from 'vitest';
import { defaultWorkOwnership, matchesWorkOwnership } from '~/utils/workOwnership';
import type { Ticket } from '~/types';
import { CLAIM, getRbacMatrix, setRbacMatrix } from '~/utils/permissions';

describe('cakupan pekerjaan', () => {
  it('default worker dan duty milik sendiri; PM/admin semua', () => {
    expect(defaultWorkOwnership('IT_WORKER')).toBe('MINE');
    expect(defaultWorkOwnership('DUTY_ENGINEER')).toBe('MINE');
    expect(defaultWorkOwnership('PM')).toBe('ALL');
    expect(defaultWorkOwnership('SYSTEM_ADMIN')).toBe('ALL');
    expect(defaultWorkOwnership()).toBe('ALL');
  });

  it('mencocokkan assignee atau anggota saja, termasuk anggota tanpa assignee', () => {
    const ticket = { assignedTo: 'A', members: [{ user_id: 'B' }], requestedBy: 'C', worklogs: [{ worker_id: 'D' }] } as Ticket;
    expect(matchesWorkOwnership(ticket, 'A', 'MINE')).toBe(true);
    expect(matchesWorkOwnership(ticket, 'B', 'MINE')).toBe(true);
    expect(matchesWorkOwnership({ ...ticket, assignedTo: null }, 'B', 'MINE')).toBe(true);
    expect(matchesWorkOwnership(ticket, 'C', 'MINE')).toBe(false);
    expect(matchesWorkOwnership(ticket, 'D', 'MINE')).toBe(false);
    expect(matchesWorkOwnership(ticket, undefined, 'MINE')).toBe(false);
    expect(matchesWorkOwnership(ticket, 'C', 'ALL')).toBe(true);
  });

  it('peran triase dinamis mendapat default semua', () => {
    const matrix = getRbacMatrix();
    try {
      setRbacMatrix({ ...matrix, CUSTOM_MANAGER: [CLAIM.IT, CLAIM.TRIAGE] });
      expect(defaultWorkOwnership('CUSTOM_MANAGER')).toBe('ALL');
    } finally {
      setRbacMatrix(matrix);
    }
  });

});
