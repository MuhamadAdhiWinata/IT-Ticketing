import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../database/client';
import { categories, categoryPhases, phaseActions, type ticketPhaseLog } from '../database/schema';
import { LAYANAN_PRESETS, presetPhaseId } from '../../utils/phaseSpec';
import type { ActionKey, LayananPreset } from '../../types';

// Cari baris divisi untuk preset: code yang sama, lalu id preset, lalu nama. Baris yang ditemukan dipakai apa adanya
// (id aslinya jadi category_id fase/aksi/SLA); hanya kolom pengenal yang masih kosong (code, prefix, item_label) diisi.
// Bentrok yang tak terselesaikan aman (id/nama dipegang baris ber-code lain) dilewati dengan log, tidak melempar.
async function resolveLayananRow(p: LayananPreset): Promise<string | null> {
  const find = async () => {
    const [byCode] = await db.select().from(categories).where(eq(categories.code, p.code));
    if (byCode) return byCode;
    const [byId] = await db.select().from(categories).where(eq(categories.id, p.id));
    if (byId) return byId;
    return (await db.select().from(categories).where(eq(categories.name, p.name)))[0];
  };
  let row = await find();
  if (!row) {
    await db.insert(categories).values({
      id: p.id, name: p.name, code: p.code, prefix: p.prefix, itemLabel: p.itemLabel,
      requireLocation: p.requireLocation ? 1 : 0, allowGuest: p.allowGuest ? 1 : 0, sortOrder: p.sortOrder,
    }).onDuplicateKeyUpdate({ set: { id: sql`id` } });
    row = await find();
  }
  if (!row || (row.code && row.code !== p.code)) {
    console.warn(`[seed-layanan] ${p.code}: id "${p.id}" atau nama "${p.name}" dipakai divisi lain (code ${row?.code ?? '-'}), dilewati.`);
    return null;
  }
  await db.update(categories).set({
    code: sql`coalesce(code, ${p.code})`, prefix: sql`coalesce(prefix, ${p.prefix})`, itemLabel: sql`coalesce(item_label, ${p.itemLabel})`,
  }).where(and(eq(categories.id, row.id), isNull(categories.code)));
  return row.id;
}

// Kunci aksi yang diperkenalkan setelah seed awal L1 (TRANSFER di L2). Divisi yang sudah ter-seed menerima baris
// preset-nya sekali. ponytail: tanpa tabel penanda, "sekali" = divisi tidak punya satu pun baris kunci itu di fase mana
// pun. Batas: admin yang menghapus kunci itu dari SEMUA fase divisinya akan mendapatkannya kembali saat seed berikut;
// tambahkan kolom/tabel penanda bila ini mengganggu.
const ACTIONS_ADDED_LATER: ActionKey[] = ['TRANSFER'];

async function addLaterActions(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], p: LayananPreset, categoryId: string) {
  const phaseIds = (await tx.select({ id: categoryPhases.id }).from(categoryPhases).where(eq(categoryPhases.categoryId, categoryId))).map(r => r.id);
  for (const key of ACTIONS_ADDED_LATER) {
    const [have] = await tx.select({ n: count() }).from(phaseActions).where(and(inArray(phaseActions.phaseId, phaseIds), eq(phaseActions.actionKey, key)));
    if (have?.n) continue;
    const rows = p.phases.flatMap((ph, i) => ph.actions.filter(a => a.key === key)
      .map(a => ({ phaseId: presetPhaseId(p, i), actionKey: a.key, required: a.required ? 1 : 0, allowedRoles: a.roles })))
      .filter(r => phaseIds.includes(r.phaseId));
    if (rows.length) await tx.insert(phaseActions).values(rows).onDuplicateKeyUpdate({ set: { phaseId: sql`phase_id` } });
  }
}

// 3 Divisi Layanan + fase + aksi. Aman diulang dan aman dipanggil bersamaan: fase dibuat per divisi dalam satu
// transaksi hanya untuk divisi yang belum punya fase; insert PK ganda dari proses lain menjadi no-op.
// Mengembalikan id kategori per code (SW, SP, PD); divisi yang dilewati tidak ada di peta.
export async function seedLayanan(): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const p of LAYANAN_PRESETS) {
    const categoryId = await resolveLayananRow(p);
    if (!categoryId) continue;
    ids[p.code] = categoryId;
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ n: count() }).from(categoryPhases).where(eq(categoryPhases.categoryId, categoryId));
      if (row?.n) return addLaterActions(tx, p, categoryId);
      await tx.insert(categoryPhases).values(p.phases.map((ph, i) => ({
        id: presetPhaseId(p, i), categoryId, name: ph.name, sortOrder: i + 1,
        isInitial: ph.isInitial ? 1 : 0, isFinal: ph.isFinal ? 1 : 0, pausesSla: ph.pausesSla ? 1 : 0,
      }))).onDuplicateKeyUpdate({ set: { id: sql`id` } });
      await tx.insert(phaseActions).values(p.phases.flatMap((ph, i) => ph.actions.map(a => ({
        phaseId: presetPhaseId(p, i), actionKey: a.key, required: a.required ? 1 : 0, allowedRoles: a.roles,
      })))).onDuplicateKeyUpdate({ set: { phaseId: sql`phase_id` } });
    });
  }
  return ids;
}

export function seedPhaseHistory(ticketId: string, category: string, visits: [string, string][], ids?: Record<string, string>) {
  const preset = LAYANAN_PRESETS.find(p => p.name === category);
  if (!preset || !visits.length) throw new Error(`Riwayat seed ${ticketId} tidak valid`);
  let previous = visits[0]![1];
  const logs: (typeof ticketPhaseLog.$inferInsert)[] = visits.map(([name, at], i) => {
    const index = preset.phases.findIndex(p => p.name === name);
    if (index < 0) throw new Error(`Fase seed ${category}/${name} tidak ditemukan`);
    previous = at > previous ? at : previous;
    return { id: `TPL-${ticketId}-${i}`, ticketId, phaseId: presetPhaseId(preset, index), enteredAt: previous, leftAt: null, by: null };
  });
  logs.forEach((log, i) => { log.leftAt = logs[i + 1]?.enteredAt ?? null; });
  return { categoryId: ids?.[preset.code] ?? preset.id, phaseId: logs.at(-1)!.phaseId, logs };
}
