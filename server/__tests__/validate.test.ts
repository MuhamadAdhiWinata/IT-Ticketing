import { describe, it, expect } from 'vitest';
import { validate, LoginSchema, CreateTicketSchema, CompleteStageSchema } from '../utils/validate';

describe('Validation', () => {
  describe('LoginSchema', () => {
    it('accepts valid login', () => {
      const result = validate(LoginSchema, { email: 'test@company.co.id', password: 'pass' });
      expect(result.success).toBe(true);
    });

    it('rejects missing email', () => {
      const result = validate(LoginSchema, { password: 'pass' });
      expect(result.success).toBe(false);
    });

    it('rejects invalid email', () => {
      const result = validate(LoginSchema, { email: 'not-email', password: 'pass' });
      expect(result.success).toBe(false);
    });

    it('rejects empty password', () => {
      const result = validate(LoginSchema, { email: 'test@company.co.id', password: '' });
      expect(result.success).toBe(false);
    });
  });

  describe('CreateTicketSchema', () => {
    const base = {
      title: 'Test',
      description: 'Terjadi error',
      expected_behavior: 'Seharusnya normal',
      contact: '08123456789',
      category_id: 'CAT-SW',
      project_kendala: 'Aplikasi A',
      priority: 'MEDIUM',
      since_at: '2026-11-06T09:00',
      affected_scope: 'SATU_PENGGUNA',
      work_status: 'DAPAT_MENUNGGU',
      evidence_steps: '1. buka halaman',
    };
    const err = (o: object) => {
      const r = validate(CreateTicketSchema, { ...base, ...o });
      return r.success ? null : r.error;
    };

    it('accepts valid ticket', () => expect(err({})).toBeNull());
    it('accepts service ID with location', () => expect(err({ category_id: 'CAT-SP', location: 'L1' })).toBeNull());
    it('leaves master/profile requirements to business validation', () => {
      expect(err({ category: undefined, category_id: 'CAT-CUSTOM', project_kendala: undefined, expected_behavior: undefined, since_at: undefined, affected_scope: undefined, work_status: undefined })).toBeNull();
    });
    it('rejects missing title', () => expect(err({ title: '' })).not.toBeNull());
    it('rejects title over 120 chars', () => expect(err({ title: 'x'.repeat(121) })).toContain('120'));
    it('accepts title of 120 chars', () => expect(err({ title: 'x'.repeat(120) })).toBeNull());
    it('accepts structural dropdown strings for dynamic masters', () => expect(err({ category_id: 'Custom', unit: 'CUSTOM', affected_scope: 'CUSTOM', work_status: 'CUSTOM', channel: 'CUSTOM' })).toBeNull());
    it('rejects missing service ID and legacy category name', () => {
      expect(err({ category_id: undefined })).not.toBeNull();
      expect(err({ category: 'IT Programmer' })).not.toBeNull();
    });
    it('rejects invalid priority', () => expect(err({ priority: 'URGENT' })).not.toBeNull());
    it('validates phone digits, optional email, and attachment count', () => {
      for (const contact of ['1234567', '1'.repeat(21), 'wa 08123456789', 'a@example.com']) expect(err({ contact })).not.toBeNull();
      for (const contact of ['12345678', '1'.repeat(20), '+62 812-3456-7890']) expect(err({ contact })).toBeNull();
      expect(err({ contact_email: 'bad' })).not.toBeNull();
      expect(err({ contact_email: '' })).toBeNull();
      expect(err({ contact_email: 'a@example.com' })).toBeNull();
      expect(err({ attachmentCount: -1 })).not.toBeNull();
      expect(err({ attachmentCount: 0.5 })).not.toBeNull();
      expect(err({ since_at: 'bad' })).not.toBeNull();
    });
  });

  describe('aksi tiket', () => {
    it('menerima kelima aksi', () => {
      for (const action of ['NEXT_PHASE', 'FINISH', 'REOPEN', 'DELEGATE', 'RETURN_DELEGATION']) {
      const result = validate(CompleteStageSchema, { action });
      expect(result.success).toBe(true);
      }
    });

    it('menolak aksi tidak dikenal', () => {
      const result = validate(CompleteStageSchema, { action: 'CLOSED' });
      expect(result.success).toBe(false);
    });
  });

  describe('CompleteStageSchema', () => {
    it('accepts valid stage completion', () => {
      const result = validate(CompleteStageSchema, {
        action: 'NEXT_PHASE',
        notes: 'Starting work',
      });
      expect(result.success).toBe(true);
    });

    it('accepts delegation', () => {
      const result = validate(CompleteStageSchema, {
        action: 'DELEGATE',
        notes: 'Delegating',
        delegation: {
          type: 'DELEGASI_VENDOR',
          vendor_name: 'PT Test',
        },
      });
      expect(result.success).toBe(true);
    });

    it('rejects invalid action', () => {
      const result = validate(CompleteStageSchema, {
        action: 'INVALID',
      });
      expect(result.success).toBe(false);
    });
  });
});
