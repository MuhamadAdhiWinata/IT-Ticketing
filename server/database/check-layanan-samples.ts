import assert from 'node:assert/strict';
import { eq, like } from 'drizzle-orm';
import mysql from 'mysql2/promise';
import { assertSampleEnvironment, seedLayananSamples } from './seed-layanan-samples';
import * as s from './schema';

assertSampleEnvironment();
assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/ticket_db_test_seedlayanan', 'Check hanya boleh pada DB uji khusus ticket_db_test_seedlayanan.');
const { db } = await import('./client');
const { fileStorage } = await import('../services/storage/index');
const conn = await mysql.createConnection(process.env.DATABASE_URL!);
const snapshot = async () => {
  const [tables] = await conn.query<mysql.RowDataPacket[]>('SHOW TABLES');
  const result = new Map<string, string[]>();
  for (const row of tables) {
    const name = String(Object.values(row)[0]);
    const [rows] = await conn.query(`SELECT * FROM \`${name.replaceAll('`', '``')}\``);
    result.set(name, (rows as mysql.RowDataPacket[]).map(r => JSON.stringify(r)).sort());
  }
  return result;
};

try {
  assert.equal((await db.select().from(s.tickets).where(like(s.tickets.externalRef, 'DEMO-LAYANAN-V1-%'))).length, 0, 'Jalankan check pada hasil seed:demo yang belum diberi sampel.');
  const [software] = await db.select().from(s.categories).where(eq(s.categories.code, 'SW'));
  assert.ok(software);
  await db.update(s.categories).set({ prefix: 'DEMSW' }).where(eq(s.categories.id, software.id));
  const before = await snapshot();
  const [old] = await db.select().from(s.tickets).limit(1);
  assert.ok(old, 'Prasyarat seed:demo belum ada.');
  await db.update(s.tickets).set({ ticketNumber: 'TIKPD-202612820' }).where(eq(s.tickets.id, old.id));
  await assert.rejects(seedLayananSamples(), /Bentrok nomor/);
  await db.update(s.tickets).set({ ticketNumber: old.ticketNumber }).where(eq(s.tickets.id, old.id));
  assert.deepEqual(await snapshot(), before, 'Bentrok nomor harus rollback seluruh penambahan.');
  assert.deepEqual(await seedLayananSamples(), { inserted: 20, skipped: 0, files: 6 });
  const after = await snapshot();
  for (const [table, rows] of before) for (const row of rows) assert.ok(after.get(table)!.includes(row), `Baris lama berubah: ${table}`);

  const samples = await db.select().from(s.tickets).where(like(s.tickets.externalRef, 'DEMO-LAYANAN-V1-%'));
  const phases = await db.select().from(s.categoryPhases);
  const categories = await db.select().from(s.categories);
  const counts = { SW: 0, SP: 0, PD: 0 };
  const combinations = new Set<string>();
  for (const ticket of samples) {
    const category = categories.find(c => c.id === ticket.categoryId)!;
    const phase = phases.find(p => p.id === ticket.phaseId)!;
    counts[category.code as keyof typeof counts]++;
    assert.equal(phase.categoryId, category.id);
    assert.match(ticket.id, /^TCK-\d{6}-\d{3}$/);
    assert.ok(ticket.ticketNumber!.startsWith(`${category.prefix}-`));
    assert.match(ticket.contact!, /^\+?[\d -]+$/);
    assert.ok(ticket.contact!.replace(/\D/g, '').length >= 8 && ticket.contact!.replace(/\D/g, '').length <= 20);
    assert.ok(['FORM', 'DM', 'KOORDINASI'].includes(ticket.channel));
    assert.equal(!!ticket.outcome, !!phase.isFinal);
    assert.equal(!!ticket.transferTarget, ticket.outcome === 'Dialihkan');
    const logs = (await db.select().from(s.ticketPhaseLog).where(eq(s.ticketPhaseLog.ticketId, ticket.id))).sort((a, b) => a.enteredAt.localeCompare(b.enteredAt));
    assert.equal(logs.filter(l => !l.leftAt).length, 1);
    assert.equal(logs.at(-1)!.phaseId, phase.id);
    assert.equal(logs[0]!.enteredAt, ticket.createdAt);
    for (const [i, log] of logs.entries()) {
      assert.equal(phases.find(p => p.id === log.phaseId)!.categoryId, category.id);
      if (i < logs.length - 1) { assert.equal(log.leftAt, logs[i + 1]!.enteredAt); assert.ok(log.leftAt! >= log.enteredAt); }
    }
    const worklogs = await db.select().from(s.worklogs).where(eq(s.worklogs.ticketId, ticket.id));
    const files = await db.select().from(s.files).where(eq(s.files.ticketId, ticket.id));
    if (category.code !== 'PD') {
      const evidence = ticket.evidenceSteps?.replace(/<[^>]+>/g, '').trim();
      const physicalFiles = await Promise.all(files.map(f => f.filePath ? fileStorage.read(f.filePath.replace('/api/uploads/', '')) : null));
      assert.ok(evidence || physicalFiles.some(f => f && f.size > 0), `${ticket.id}: bukti non-PD wajib terisi atau punya berkas nyata.`);
    }
    if (category.code === 'SW') assert.ok(ticket.ticketNumber!.startsWith('DEMSW-'), 'Nomor harus mengikuti prefix master yang diubah admin.');
    if (phase.isInitial) {
      assert.equal(worklogs.length, 0);
      assert.equal((await db.select().from(s.auditLogs).where(eq(s.auditLogs.ticketId, ticket.id))).length, 0);
      assert.ok(files.every(f => f.stage === null && f.visibility === 'USER_VISIBLE'));
    }
    if (ticket.processStartedAt) {
      assert.equal(worklogs.length, 1);
      assert.ok(worklogs[0]!.createdAt >= ticket.processStartedAt);
      const finalVisit = logs.find(l => phases.find(p => p.id === l.phaseId)?.isFinal);
      assert.ok(!finalVisit || worklogs[0]!.createdAt <= finalVisit.enteredAt);
      assert.equal((await db.select().from(s.ticketMembers).where(eq(s.ticketMembers.ticketId, ticket.id))).length, 1);
    }
    if (category.code === 'PD') {
      combinations.add(`${ticket.requestKind}/${ticket.requestNature}`);
      assert.equal(files.length, 1);
      const stored = await fileStorage.read(files[0]!.filePath!.replace('/api/uploads/', ''));
      assert.ok(stored && stored.size > 0);
      assert.match(stored.data.toString(), /DATA DEMO/);
      assert.match(ticket.description, /Perangkat:.*Spesifikasi:.*Jumlah kebutuhan:/);
    } else if (category.code === 'SP') {
      assert.ok(logs.every(l => !phases.find(p => p.id === l.phaseId)?.pausesSla));
    }
  }
  assert.deepEqual(counts, { SW: 8, SP: 6, PD: 6 });
  assert.equal(combinations.size, 4);
  for (const code of Object.keys(counts)) assert.deepEqual(new Set(samples.filter(t => t.externalRef!.includes(`-${code}-`) && t.outcome).map(t => t.outcome)), new Set(['Selesai', 'Ditutup', 'Dialihkan']));
  await db.update(s.tickets).set({ title: '[DEMO] Judul diedit pengguna' }).where(eq(s.tickets.id, samples[0]!.id));
  const edited = await snapshot();
  assert.deepEqual(await seedLayananSamples(), { inserted: 0, skipped: 20, files: 0 });
  assert.deepEqual(await snapshot(), edited, 'Rerun harus mempertahankan semua data, termasuk edit pengguna.');
  console.log('PASS: 20 tiket, collision rollback, baris lama utuh, rerun idempotent, edit pengguna utuh, fase/log, 6 berkas PD, 4 kombinasi PD, bukti non-PD, prefix master custom, fase awal tanpa proses.');
  await conn.end();
  process.exit(0);
} catch (error) {
  console.error(error);
  await conn.end();
  process.exit(1);
}
