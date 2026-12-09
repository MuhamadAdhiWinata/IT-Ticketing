import { describe, it, expect } from 'vitest';
import {
  serializeTicket,
  serializeWorklog,
  serializeAuditLog,
  serializeAttachment,
  serializeProjectKendala,
  serializeSubmodule,
  serializeTicketMember,
} from '../utils/serialize';

describe('Serializers', () => {
  describe('serializeTicket', () => {
    it('waktu turunan memakai log; kontrak lama tidak dikirim', () => {
      const visit = (phaseName: string, enteredAt: string, leftAt: string | null, flags = {}) => ({ phaseId: phaseName, phaseName, enteredAt, leftAt, isInitial: false, isFinal: false, pausesSla: false, ...flags });
      const result = serializeTicket({ delegatedAt: '2026-12-01 09:00:00', returnedAt: '2026-12-01 08:00:00', phaseLog: [
        visit('Selesai', '2026-12-01 11:00:00', '2026-12-01 12:00:00', { isFinal: true }),
        visit('Baru', '2026-12-01 08:00:00', '2026-12-01 09:00:00', { isInitial: true }),
        visit('Menunggu', '2026-12-01 12:00:00', null, { pausesSla: true }),
      ] });
      expect(result).toMatchObject({ acknowledged_at: '2026-12-01 09:00:00', waiting_started_at: '2026-12-01 12:00:00', completed_at: null, delegated: true });
      expect(result.phase_log.map(p => p.phase_name)).toEqual(['Baru', 'Selesai', 'Menunggu']);
      for (const key of ['status', 'triaged_at', 'waiting_ended_at', 'first_completed_at']) expect(result).not.toHaveProperty(key);
      expect(serializeTicket({ delegatedAt: '2026-12-01 09:00:00', returnedAt: '2026-12-01 09:00:00' }).delegated).toBe(false);
    });
    it('memakai fase DB dan outcome', () => {
      const result = serializeTicket({ categoryId: 'CAT-X', outcome: 'Ditutup', phase: { id: 'PH-X', name: 'Arsip', isInitial: 0, isFinal: 1, pausesSla: 0 } });
      expect(result).toMatchObject({ category_id: 'CAT-X', phase: { id: 'PH-X', name: 'Arsip', is_initial: false, is_final: true, pauses_sla: false }, outcome: 'Ditutup', status_phase: 'Arsip', status_label: 'Ditutup' });
    });
    it('maps camelCase DB fields to snake_case frontend fields', () => {
      const dbTicket = {
        id: 'TCK-001',
        title: 'Test',
        description: 'Desc',
        category: 'Support IT',
        projectKendala: 'Printer',
        submodule: 'Modul Printer',
        location: 'L1',
        priority: 'MEDIUM',
        createdBy: 'USR-001',
        createdByName: 'Rina',
        createdByDept: 'Finance',
        createdByAdminId: null,
        createdByAdminName: null,
        requestedBy: 'USR-001',
        requestedByName: 'Rina',
        requestedByDept: 'Finance',
        assignedTo: 'IT-001',
        assignedToName: 'Budi',
        members: [],
        delegationType: null,
        vendorId: null,
        vendorName: null,
        technicianId: null,
        technicianName: null,
        referenceNo: null,
        delegationNotes: null,
        delegatedAt: null,
        returnedAt: null,
        returnedNotes: null,
        referencedTicketId: null,
        attachments: [],
        worklogs: [],
        comments: [],
        internal_notes: [],
        auditLogs: [],
        createdAt: '2026-09-21 10:00:00',
        ticketNumber: 'TIKSP-123456',
        issuedAt: null,
        processStartedAt: null,
        resolutionSummary: null,
        confirmedByUser: 0,
      };

      const result = serializeTicket(dbTicket);

      expect(result.id).toBe('TCK-001');
      expect(result.created_by).toBe('USR-001');
      expect(result.project_kendala).toBe('Printer');
      expect(result.submodule).toBe('Modul Printer');
      expect(result.created_at).toBe('2026-09-21 10:00:00');
      expect(result.ticket_number).toBe('TIKSP-123456');
      expect(result.members).toEqual([]);
      expect(result).not.toHaveProperty('supporting_members');
      expect(result).not.toHaveProperty('audit_trail');
    });

    it('reconstructs delegation from flat columns', () => {
      const dbTicket = {
        id: 'TCK-002',
        title: 'Test',
        description: 'Desc',
        category: 'Support IT',
        projectKendala: 'Printer',
        submodule: 'Modul Printer',
        location: 'L1',
        priority: 'MEDIUM',
        createdBy: 'USR-001',
        createdByName: 'Rina',
        createdByDept: 'Finance',
        createdByAdminId: null,
        createdByAdminName: null,
        requestedBy: 'USR-001',
        requestedByName: 'Rina',
        requestedByDept: 'Finance',
        assignedTo: 'IT-001',
        assignedToName: 'Budi',
        members: [],
        delegationType: 'DELEGASI_VENDOR',
        vendorId: 'VND-01',
        vendorName: 'PT Mitra',
        technicianId: null,
        technicianName: null,
        referenceNo: 'REF-001',
        delegationNotes: 'Test delegation',
        delegatedAt: '2026-09-21 10:00:00',
        returnedAt: null,
        returnedNotes: null,
        referencedTicketId: null,
        attachments: [],
        worklogs: [],
        auditLogs: [],
        createdAt: '2026-09-21 10:00:00',
        ticketNumber: 'TIKSP-123456',
        issuedAt: null,
        processStartedAt: null,
      };

      const result = serializeTicket(dbTicket);
      expect(result.delegation).toEqual({
        type: 'DELEGASI_VENDOR',
        vendor_id: 'VND-01',
        vendor_name: 'PT Mitra',
        technician_id: null,
        technician_name: null,
        reference_no: 'REF-001',
        notes: 'Test delegation',
        delegated_at: '2026-09-21 10:00:00',
        returned_at: null,
        returned_notes: null,
      });
    });

    it('memetakan identitas perusahaan & divisi pelapor', () => {
      const result = serializeTicket({
        id: 'TCK-003',
        title: 'Test',
        description: 'Desc',
        category: 'Support IT',
        projectKendala: 'Printer',
        location: 'L1',
        priority: 'MEDIUM',
        createdBy: 'USR-001',
        createdByDept: 'Finance',
        creator: { name: 'Rina', companyName: 'PT IONS', divisionName: 'Finance' },
        requestedBy: 'USR-001',
        requestedByDept: 'Finance',
        requester: { name: 'Rina', companyName: 'PT IONS', divisionName: 'Finance' },
        assignedTo: null,
        members: [],
        attachments: [],
        worklogs: [],
        auditLogs: [],
        createdAt: '2026-09-21 10:00:00',
      });

      expect(result.requested_by_company).toBe('PT IONS');
      expect(result.requested_by_division).toBe('Finance');
      expect(result.created_by_company).toBe('PT IONS');
      expect(result.created_by_division).toBe('Finance');
      expect(result.requestedByName).toBe('Rina');
    });

    it('string kosong saat user belum punya perusahaan/divisi', () => {
      const result = serializeTicket({
        id: 'TCK-004',
        title: 'Test',
        description: 'Desc',
        category: 'Support IT',
        projectKendala: 'Printer',
        location: 'L1',
        priority: 'MEDIUM',
        createdBy: 'USR-001',
        createdByDept: 'Finance',
        creator: { name: 'Rina' },
        requestedBy: 'USR-001',
        requestedByDept: 'Finance',
        requester: { name: 'Rina' },
        assignedTo: null,
        members: [],
        attachments: [],
        worklogs: [],
        auditLogs: [],
        createdAt: '2026-09-21 10:00:00',
      });

      expect(result.requested_by_company).toBe('');
      expect(result.requested_by_division).toBe('');
    });
  });

  describe('serializeProjectKendala', () => {
    it('maps categoryId to category_id', () => {
      const result = serializeProjectKendala({ id: 'SUB-001', categoryId: 'CAT-01', name: 'Printer' });
      expect(result).toEqual({ id: 'SUB-001', category_id: 'CAT-01', name: 'Printer' });
    });
  });

  describe('serializeSubmodule', () => {
    it('maps projectKendalaId to project_kendala_id', () => {
      const result = serializeSubmodule({ id: 'SMOD-001', projectKendalaId: 'SUB-015', name: 'Modul Payroll' });
      expect(result).toEqual({ id: 'SMOD-001', project_kendala_id: 'SUB-015', name: 'Modul Payroll' });
    });
  });

  describe('serializeWorklog', () => {
    it('maps all fields correctly', () => {
      const result = serializeWorklog({
        id: 'WL-001', ticketId: 'TCK-001', stageKey: 'Dikerjakan',
        workerId: 'IT-001', workerName: 'Budi', date: '2026-09-21',
        startAt: '09:00', finishAt: '10:00', durationMinutes: 60,
        description: 'Working', createdAt: '2026-09-21 10:00:00',
      });
      expect(result.worker_id).toBe('IT-001');
      expect(result.worker_name).toBe('Budi');
      expect(result.start_at).toBe('09:00');
      expect(result.duration_minutes).toBe(60);
    });
  });

  describe('serializeTicketMember', () => {
    it('maps fields correctly', () => {
      const result = serializeTicketMember({
        id: 'TM-001', ticketId: 'TCK-001', userId: 'IT-001', userName: 'Budi', createdAt: '2026-09-21',
      });
      expect(result.user_id).toBe('IT-001');
      expect(result.user_name).toBe('Budi');
      expect(result.created_at).toBe('2026-09-21');
    });
  });
});
