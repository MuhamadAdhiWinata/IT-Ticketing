import { describe, it, expect } from 'vitest';
import { priorityFromMatrix, priorityToP, needsDutyConfirm, matchesStateFilter, ticketState } from '../../utils/ticketSpec';
import { serializeTicket } from '../utils/serialize';

describe('ticketSpec', () => {
  it('matrix maps impact x urgency to P1-P4', () => {
    expect(priorityFromMatrix('LUAS', 'TINGGI')).toBe('P1');
    expect(priorityFromMatrix('SEDANG', 'SEDANG')).toBe('P3');
    expect(priorityFromMatrix('TERBATAS', 'RENDAH')).toBe('P4');
    expect(priorityFromMatrix(null, 'TINGGI')).toBeNull();
  });
  it('priority <-> P level', () => {
    expect(priorityToP('CRITICAL')).toBe('P1');
    expect(priorityToP('LOW')).toBe('P4');
  });
  it('duty confirm needed only for Insiden P1/P2', () => {
    expect(needsDutyConfirm('INSIDEN', 'CRITICAL')).toBe(true);
    expect(needsDutyConfirm('INSIDEN', 'HIGH')).toBe(true);
    expect(needsDutyConfirm('INSIDEN', 'MEDIUM')).toBe(false);
    expect(needsDutyConfirm('PL_DATA', 'CRITICAL')).toBe(false);
  });
  it('label mengikuti fase termasuk nama dinamis', () => {
    for (const name of ['Pemeriksaan', 'Pengadaan Barang']) {
      const t = serializeTicket({ phase: { name } });
      expect(t.status_label).toBe(name);
      expect(matchesStateFilter(t, 'BERJALAN')).toBe(true);
      expect(matchesStateFilter(t, 'ALL')).toBe(true);
      expect(matchesStateFilter(t, 'tidak ada')).toBe(false);
    }
  });
  it('fase akhir tunggal dengan tiga hasil', () => {
    for (const outcome of ['Selesai', 'Ditutup', 'Dialihkan']) {
      const t = serializeTicket({ phase: { name: 'Selesai', isFinal: true }, outcome });
      expect(t.status_phase).toBe('Selesai');
      expect(t.status_outcome).toBe(outcome);
      expect(t.status_label).toBe(outcome);
      expect(ticketState(t)).toBe('AKHIR');
      expect(matchesStateFilter(t, outcome)).toBe(true);
    }
    expect(serializeTicket({}).status_outcome).toBeNull();
    expect(ticketState({ phase: null })).toBeNull();
    expect(ticketState({ phase: { is_initial: true, is_final: false } })).toBe('AWAL');
  });
});
