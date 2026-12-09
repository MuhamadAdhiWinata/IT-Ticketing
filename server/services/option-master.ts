import { createHash } from 'crypto';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '~/server/database/client';
import { categories, optionMaster, tickets } from '~/server/database/schema';
import {
  AFFECTED_SCOPES, BLOCKED_BY, CATALOG_ITEMS, SOLUTION_TYPES, TICKET_TYPES, TRANSFER_TARGETS, UNITS, WORK_STATUSES,
  type Opt,
} from '~/utils/ticketSpec';
import type { OptionGroupKey, OptionItem, OptionMap, OptionEditorData } from '~/types';
import { fail, parse } from './ticketing/common';

export const OPTION_GROUPS: [OptionGroupKey, ...OptionGroupKey[]] = [
  'UNIT', 'CHANNEL', 'AFFECTED_SCOPE', 'WORK_STATUS', 'TICKET_TYPE', 'CATALOG_ITEM', 'TRANSFER_TARGET', 'BLOCKED_BY',
  'SOLUTION_TYPE', 'REQUEST_KIND', 'REQUEST_NATURE',
];

// Kolom tiket yang menyimpan nilai tiap grup (dipakai cek "masih dipakai tiket") dan panjang kolomnya (batas value baru).
const TICKET_COLUMN = {
  UNIT: [tickets.unit, 20], CHANNEL: [tickets.channel, 20], AFFECTED_SCOPE: [tickets.affectedScope, 30],
  WORK_STATUS: [tickets.workStatus, 30], TICKET_TYPE: [tickets.ticketType, 30], CATALOG_ITEM: [tickets.catalogItem, 10],
  TRANSFER_TARGET: [tickets.transferTarget, 40], BLOCKED_BY: [tickets.blockedBy, 20], SOLUTION_TYPE: [tickets.solutionType, 20],
  REQUEST_KIND: [tickets.requestKind, 50], REQUEST_NATURE: [tickets.requestNature, 50],
} as const;

interface SeedGroup { group: OptionGroupKey; items: Opt[]; locked?: boolean; layananCode?: string }
const plain = (v: string): Opt => ({ value: v, label: v });
// Nilai awal. Grup berlogika (locked) = nilai yang dirujuk kode. CHANNEL sengaja tanpa PERCAKAPAN/INTERNAL (nilai lama
// hanya untuk tiket lama; label fallback = value). REQUEST_* khusus divisi Pengadaan (categories.code 'PD').
const SEED: SeedGroup[] = [
  { group: 'UNIT', items: UNITS.map(plain) },
  { group: 'CHANNEL', items: [{ value: 'FORM', label: 'Formulir' }, { value: 'DM', label: 'Direct Message' }, { value: 'KOORDINASI', label: 'Koordinasi' }] },
  { group: 'AFFECTED_SCOPE', items: AFFECTED_SCOPES },
  { group: 'WORK_STATUS', items: WORK_STATUSES, locked: true },
  { group: 'TICKET_TYPE', items: TICKET_TYPES, locked: true },
  { group: 'CATALOG_ITEM', items: CATALOG_ITEMS },
  { group: 'TRANSFER_TARGET', items: TRANSFER_TARGETS, locked: true },
  { group: 'BLOCKED_BY', items: BLOCKED_BY, locked: true },
  { group: 'SOLUTION_TYPE', items: SOLUTION_TYPES, locked: true },
  { group: 'REQUEST_KIND', items: [{ value: 'PREFERENSI', label: 'Preferensi' }, { value: 'PENGADAAN', label: 'Pengadaan' }], layananCode: 'PD' },
  { group: 'REQUEST_NATURE', items: [{ value: 'BARU', label: 'Baru' }, { value: 'PENGGANTI', label: 'Pengganti' }], layananCode: 'PD' },
];

// ID deterministik dari (grup, layanan, value). Unique (group_key, category_id, value) tidak menangkap duplikat
// opsi umum karena NULL tidak bentrok di MariaDB; dengan ID turunan, duplikat umum menabrak PK.
const optionId = (group: string, categoryId: string | null, value: string) =>
  'OPT-' + createHash('sha1').update(`${group}|${categoryId ?? ''}|${value}`).digest('hex').slice(0, 32);

const noop = { set: { id: sql`id` } };
// Tombstone dihitung seed, tetapi bukan opsi: override kosong tetap memakai opsi umum.
const EMPTY_OVERRIDE = '__EMPTY_OVERRIDE__';
let warnedNoLayanan = false;

// Isi hanya grup yang masih kosong (tidak menimpa perubahan admin). Mengembalikan false bila divisi khusus
// (Pengadaan) belum ada, supaya dicoba lagi nanti.
export async function seedOptionMaster(): Promise<boolean> {
  const rows: (typeof optionMaster.$inferInsert)[] = [];
  const have = async (categoryId: string | null) => new Set((await db.selectDistinct({ g: optionMaster.groupKey }).from(optionMaster)
    .where(categoryId ? eq(optionMaster.categoryId, categoryId) : isNull(optionMaster.categoryId))).map(r => r.g));
  const add = (s: SeedGroup, categoryId: string | null) => s.items.forEach((o, i) => rows.push({
    id: optionId(s.group, categoryId, o.value), groupKey: s.group, value: o.value, label: o.label, sortOrder: i + 1,
    isActive: 1, isLocked: s.locked ? 1 : 0, categoryId,
  }));

  const general = await have(null);
  for (const s of SEED.filter(x => !x.layananCode && !general.has(x.group))) add(s, null);

  let complete = true;
  const scoped = SEED.filter(x => x.layananCode);
  if (scoped.length) {
    const [pd] = await db.select({ id: categories.id }).from(categories).where(eq(categories.code, 'PD'));
    if (!pd) {
      complete = false;
      if (!warnedNoLayanan) { console.warn("[option-master] divisi Pengadaan (code 'PD') belum ada, opsi REQUEST_* dilewati dan dicoba lagi."); warnedNoLayanan = true; }
    } else {
      const own = await have(pd.id);
      for (const s of scoped.filter(x => !own.has(x.group))) add(s, pd.id);
    }
  }
  if (rows.length) { await db.insert(optionMaster).values(rows).onDuplicateKeyUpdate(noop); cache = null; }
  return complete;
}

// Cache memori singkat; penulisan lewat saveOptions membersihkannya seketika.
type Row = typeof optionMaster.$inferSelect;
let cache: { at: number; rows: Row[] } | null = null;
let seeded = false;

// Hanya cache; tombstone menyimpan penghapusan override lintas proses.
export function clearOptionCache() { cache = null; }

async function loadRows(): Promise<Row[]> {
  if (cache && Date.now() - cache.at < 5000) return cache.rows;
  if (!seeded) seeded = await seedOptionMaster();
  const rows = await db.select().from(optionMaster).orderBy(asc(optionMaster.sortOrder), asc(optionMaster.value));
  cache = { at: Date.now(), rows };
  return rows;
}

const toItem = (r: Row): OptionItem => ({ value: r.value, label: r.label, is_active: !!r.isActive, is_locked: !!r.isLocked });

// Opsi per grup untuk satu layanan (tanpa categoryId: hanya opsi umum). Opsi khusus layanan MENGGANTI opsi umum
// untuk grup yang sama bila layanan itu punya minimal satu opsi di grup itu. Opsi nonaktif ikut (is_active=false).
export async function getOptions(categoryId?: string | null): Promise<OptionMap> {
  const rows = await loadRows();
  const out: OptionMap = {};
  for (const r of rows) if (!r.categoryId && r.value !== EMPTY_OVERRIDE) (out[r.groupKey] ??= []).push(toItem(r));
  if (categoryId) {
    const own: OptionMap = {};
    for (const r of rows) if (r.categoryId === categoryId) {
      if (r.value !== EMPTY_OVERRIDE) (own[r.groupKey] ??= []).push(toItem(r));
      else if (r.label === 'EMPTY') own[r.groupKey] ??= [];
    }
    Object.assign(out, own);
  }
  return out;
}

export async function getOptionEditor(categoryId?: string | null): Promise<OptionEditorData> {
  const options = await getOptions(categoryId);
  const rows = await loadRows();
  return { options, overrides: categoryId ? [...new Set(rows.filter(r => r.categoryId === categoryId
    && (r.value !== EMPTY_OVERRIDE || r.label === 'EMPTY')).map(r => r.groupKey as OptionGroupKey))] : [] };
}

export async function activeValues(group: OptionGroupKey, categoryId?: string | null): Promise<string[]> {
  return ((await getOptions(categoryId))[group] ?? []).filter(o => o.is_active).map(o => o.value);
}

// Untuk tiket baru: nilai harus ada dan aktif. Tiket lama dengan nilai nonaktif/hilang tetap tampil (label = value).
export async function isValidOption(group: OptionGroupKey, value: string | null | undefined, categoryId?: string | null): Promise<boolean> {
  return !!value && (await activeValues(group, categoryId)).includes(value);
}

const NEW_VALUE = /^[A-Z0-9][A-Z0-9_-]{0,49}$/;
const Item = z.object({
  value: z.string().trim().min(1, 'Nilai wajib diisi').max(50),
  label: z.string().trim().min(1, 'Label wajib diisi').max(100),
  is_active: z.boolean().optional(),
});
const SaveSchema = z.object({
  group: z.enum(OPTION_GROUPS),
  category_id: z.string().trim().min(1).max(50).nullish(),
  options: z.array(Item).max(200),
  empty_override: z.boolean().optional(),
});

// Simpan satu grup untuk satu cakupan (umum, atau khusus layanan) dalam satu transaksi. Urutan input = urutan tampil.
// Baris terkunci tidak bisa dihapus (label, urutan, aktif boleh diubah); value yang dipakai tiket tidak bisa dihapus.
// Cakupan layanan dengan options kosong = hapus override (kembali ke opsi umum).
export async function saveOptions(input: unknown): Promise<OptionMap> {
  const v = parse(SaveSchema, input);
  const group = v.group;
  const categoryId = v.category_id || null;
  if (v.empty_override && (!categoryId || v.options.length)) fail(400, 'Kosongkan hanya untuk layanan dengan daftar opsi kosong');
  const [col, maxLen] = TICKET_COLUMN[group];
  await loadRows(); // pastikan benih terisi sebelum membandingkan

  if (categoryId) {
    const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
    if (!c) fail(404, `Divisi Layanan ${categoryId} tidak ditemukan`);
  } else if (!v.options.length) fail(400, 'Opsi umum minimal satu');

  const scope = (cid: string | null) => and(eq(optionMaster.groupKey, group), cid ? eq(optionMaster.categoryId, cid) : isNull(optionMaster.categoryId));
  const existing = await db.select().from(optionMaster).where(and(scope(categoryId), ne(optionMaster.value, EMPTY_OVERRIDE)));
  const byValue = new Map(existing.map(r => [r.value, r]));
  const general = categoryId ? await db.select().from(optionMaster).where(scope(null)) : existing;
  const generalLocked = new Set(general.filter(r => r.isLocked).map(r => r.value));

  const seen = new Set<string>();
  for (const o of v.options) {
    if (o.value.toUpperCase() === EMPTY_OVERRIDE) fail(400, 'Nilai opsi dicadangkan untuk penggunaan internal');
    const key = o.value.toUpperCase();
    if (seen.has(key)) fail(400, `Nilai ${o.value} dipakai dua kali`);
    seen.add(key);
    // Nilai bawaan lama (mis. 'Holding') tetap boleh; hanya nilai baru yang dibatasi hurufbesar/angka/_/-.
    if (!byValue.has(o.value) && !general.some(r => r.value === o.value) && !NEW_VALUE.test(o.value)) fail(400, `Nilai ${o.value}: huruf besar, angka, underscore, strip (1-50 karakter)`);
    if (o.value.length > maxLen) fail(400, `Nilai ${o.value} melebihi ${maxLen} karakter (batas kolom tiket untuk ${group})`);
  }

  const next = new Set(v.options.map(o => o.value));
  const removed = existing.filter(r => !next.has(r.value));
  // Mengosongkan override layanan (options kosong) boleh: opsi umum yang terkunci tetap ada.
  const lockedGone = categoryId ? [] : removed.filter(r => r.isLocked).map(r => r.value);
  if (lockedGone.length) fail(409, `Nilai ${lockedGone.join(', ')} dirujuk kode dan tidak bisa dihapus atau diganti; ubah label atau nonaktifkan saja`);
  // Override layanan untuk grup berlogika wajib memuat semua nilai terkunci, kalau tidak kode kehilangan rujukannya.
  if (categoryId && (v.options.length || v.empty_override)) {
    const missing = [...generalLocked].filter(x => !next.has(x));
    if (missing.length) fail(400, `Opsi khusus layanan harus memuat nilai terkunci: ${missing.join(', ')}`);
  }

  if (removed.length) {
    const generalValues = new Set(general.map(r => r.value));
    // Di cakupan layanan, nilai yang tetap ada di opsi umum tidak jadi yatim (kembali ke opsi umum), jadi tidak perlu dicek.
    const check = categoryId && !v.options.length && !v.empty_override ? removed.filter(r => !generalValues.has(r.value)) : removed;
    if (check.length) {
      const [used] = await db.select({ n: count() }).from(tickets)
        .where(and(inArray(col, check.map(r => r.value)), categoryId ? eq(tickets.categoryId, categoryId) : undefined));
      if (used?.n) fail(409, `Nilai ${check.map(r => r.value).join(', ')} masih dipakai ${used.n} tiket; nonaktifkan saja, jangan dihapus`);
    }
  }

  await db.transaction(async (tx) => {
    if (categoryId && v.options.length) await tx.delete(optionMaster).where(and(scope(categoryId), eq(optionMaster.value, EMPTY_OVERRIDE)));
    if (removed.length) await tx.delete(optionMaster).where(inArray(optionMaster.id, removed.map(r => r.id)));
    if (categoryId && !v.options.length) await tx.insert(optionMaster).values({
      id: optionId(group, categoryId, EMPTY_OVERRIDE), groupKey: group, categoryId, value: EMPTY_OVERRIDE,
      label: v.empty_override ? 'EMPTY' : EMPTY_OVERRIDE, isActive: 0, isLocked: 0, sortOrder: 0,
    }).onDuplicateKeyUpdate({ set: { label: v.empty_override ? 'EMPTY' : EMPTY_OVERRIDE } });
    const fresh: (typeof optionMaster.$inferInsert)[] = [];
    for (const [i, o] of v.options.entries()) {
      const active = o.is_active === false ? 0 : 1;
      const row = byValue.get(o.value);
      if (row) await tx.update(optionMaster).set({ label: o.label, sortOrder: i + 1, isActive: active }).where(eq(optionMaster.id, row.id));
      else fresh.push({
        id: optionId(group, categoryId, o.value), groupKey: group, value: o.value, label: o.label, sortOrder: i + 1,
        isActive: active, isLocked: categoryId && generalLocked.has(o.value) ? 1 : 0, categoryId,
      });
    }
    if (fresh.length) await tx.insert(optionMaster).values(fresh);
  });
  clearOptionCache();
  return getOptions(categoryId);
}
