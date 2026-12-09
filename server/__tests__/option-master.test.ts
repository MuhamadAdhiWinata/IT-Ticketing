import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { db } from '~/server/database/client';
import { categories, optionMaster, tickets, users } from '~/server/database/schema';
import { seedLayanan } from '~/server/services/layanan-seed';
import {
  activeValues, clearOptionCache, getOptions, getOptionEditor, isValidOption, saveOptions, seedOptionMaster,
} from '~/server/services/option-master';
import { CHANNELS, WORK_STATUSES, labelOf } from '~/utils/ticketSpec';

const U = 'T-OPT-USER';
let sw = '';
let pd = '';

// Simpan grup umum apa adanya (label/aktif dari keadaan sekarang) lalu terapkan perubahan.
const general = async (group: string) => (await getOptions())[group]!;
const asInput = (o: { value: string; label: string; is_active: boolean }) => ({ value: o.value, label: o.label, is_active: o.is_active });
const ticket = (id: string, v: Partial<typeof tickets.$inferInsert>) => db.insert(tickets).values({
  id, title: id, description: 'd', location: 'L1', priority: 'MEDIUM',
  createdBy: U, createdByDept: 'T', requestedBy: U, requestedByDept: 'T', createdAt: '2026-10-01 08:00:00', ...v,
});

beforeAll(async () => {
  await db.insert(users).values({ id: U, name: 'Opt', email: 'opt@test.local', role: 'USER_NON_IT', department: 'T' })
    .onDuplicateKeyUpdate({ set: { role: 'USER_NON_IT' } });
  const ids = await seedLayanan();
  sw = ids.SW!; pd = ids.PD!;
  await db.delete(optionMaster);
  clearOptionCache();
});

afterAll(async () => {
  await db.delete(tickets).where(like(tickets.id, 'TCK-OPT-%'));
  await db.delete(optionMaster);
  await db.delete(users).where(eq(users.id, U));
});

describe('benih option_master', () => {
  it('mengisi grup umum dan REQUEST_* khusus Pengadaan; CHANNEL tanpa nilai lama', async () => {
    const o = await getOptions();
    expect(o.UNIT!.map(x => x.value)).toEqual(['LNY', 'IIE', 'REN', 'Holding']);
    expect(o.CHANNEL!.map(x => x.value)).toEqual(['FORM', 'DM', 'KOORDINASI']);
    expect(o.CHANNEL!.map(x => x.label)).toEqual(['Formulir', 'Direct Message', 'Koordinasi']);
    expect(o.WORK_STATUS!.map(x => x.value)).toEqual(WORK_STATUSES.map(x => x.value));
    expect(o.CATALOG_ITEM).toHaveLength(5);
    // grup berlogika terkunci, grup bebas tidak
    for (const g of ['WORK_STATUS', 'TICKET_TYPE', 'TRANSFER_TARGET', 'BLOCKED_BY', 'SOLUTION_TYPE']) expect(o[g]!.every(x => x.is_locked), g).toBe(true);
    for (const g of ['UNIT', 'CHANNEL', 'AFFECTED_SCOPE', 'CATALOG_ITEM']) expect(o[g]!.some(x => x.is_locked), g).toBe(false);
    // REQUEST_* hanya terlihat di divisi Pengadaan
    expect(o.REQUEST_KIND).toBeUndefined();
    const p = await getOptions(pd);
    expect(p.REQUEST_KIND!.map(x => x.value)).toEqual(['PREFERENSI', 'PENGADAAN']);
    expect(p.REQUEST_NATURE!.map(x => x.value)).toEqual(['BARU', 'PENGGANTI']);
    expect((await getOptions(sw)).REQUEST_KIND).toBeUndefined();
  });

  it('idempoten dan tidak menimpa label yang diubah admin', async () => {
    const before = (await db.select().from(optionMaster)).length;
    await saveOptions({ group: 'UNIT', options: (await general('UNIT')).map(o => o.value === 'LNY' ? { ...asInput(o), label: 'Lini Niaga' } : asInput(o)) });
    await seedOptionMaster();
    await seedOptionMaster();
    expect((await db.select().from(optionMaster)).length).toBe(before);
    expect((await getOptions()).UNIT!.find(x => x.value === 'LNY')!.label).toBe('Lini Niaga');
  });

  it('grup yang sudah diisi admin tidak diisi ulang bila nilai bawaannya dihapus', async () => {
    await saveOptions({ group: 'CHANNEL', options: [{ value: 'FORM', label: 'Formulir' }, { value: 'WA', label: 'WhatsApp' }] });
    await seedOptionMaster();
    expect((await activeValues('CHANNEL')).sort()).toEqual(['FORM', 'WA']);
  });

  it('opsi umum ganda ditolak (ID turunan menabrak PK, bukan unique NULL)', async () => {
    const [row] = await db.select().from(optionMaster).where(eq(optionMaster.groupKey, 'UNIT'));
    await expect(db.insert(optionMaster).values({ ...row!, label: 'Duplikat' })).rejects.toThrow();
    await expect(saveOptions({ group: 'UNIT', options: [{ value: 'AAA', label: 'a' }, { value: 'AAA', label: 'b' }] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('override per layanan', () => {
  it('editor membedakan warisan, override kosong, dan kembali global; seed mempertahankan kosong', async () => {
    expect((await getOptionEditor(sw)).overrides).not.toContain('UNIT');
    await saveOptions({ group: 'UNIT', category_id: sw, options: [], empty_override: true });
    await seedOptionMaster();
    clearOptionCache();
    expect((await getOptions(sw)).UNIT).toEqual([]);
    expect(await activeValues('UNIT', sw)).toEqual([]);
    expect((await getOptionEditor(sw)).overrides).toContain('UNIT');
    expect(JSON.stringify(await getOptionEditor(sw))).not.toContain('__EMPTY_OVERRIDE__');
    await saveOptions({ group: 'UNIT', category_id: sw, options: [] });
    expect((await getOptionEditor(sw)).overrides).not.toContain('UNIT');
    expect((await getOptions(sw)).UNIT).toHaveLength(4);
  });

  it('menyalin nilai global lama ke override dan menolak kosong untuk grup terkunci', async () => {
    await saveOptions({ group: 'UNIT', category_id: sw, options: (await general('UNIT')).map(asInput) });
    expect((await getOptions(sw)).UNIT!.some(o => o.value === 'Holding')).toBe(true);
    await saveOptions({ group: 'UNIT', category_id: sw, options: [] });
    await expect(saveOptions({ group: 'WORK_STATUS', category_id: sw, options: [], empty_override: true })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', options: [], empty_override: true })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', category_id: sw, options: [{ value: 'X', label: 'X' }], empty_override: true })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('opsi layanan menimpa opsi umum untuk grup itu saja', async () => {
    await saveOptions({ group: 'UNIT', category_id: sw, options: [{ value: 'LNY', label: 'LNY' }, { value: 'SWONLY', label: 'Khusus SW' }] });
    expect((await getOptions(sw)).UNIT!.map(x => x.value)).toEqual(['LNY', 'SWONLY']);
    expect((await getOptions()).UNIT!.map(x => x.value)).toEqual(['LNY', 'IIE', 'REN', 'Holding']);
    expect((await getOptions(pd)).UNIT!.map(x => x.value)).toEqual(['LNY', 'IIE', 'REN', 'Holding']);
    expect((await getOptions(sw)).AFFECTED_SCOPE).toHaveLength(3);
    expect(await isValidOption('UNIT', 'SWONLY', sw)).toBe(true);
    expect(await isValidOption('UNIT', 'IIE', sw)).toBe(false);
    expect(await isValidOption('UNIT', 'SWONLY')).toBe(false);
  });

  it('mengosongkan override mengembalikan opsi umum', async () => {
    await saveOptions({ group: 'UNIT', category_id: sw, options: [] });
    expect((await getOptions(sw)).UNIT).toHaveLength(4);
  });

  it('REQUEST_* kosong tetap kosong setelah reseed; tombstone tidak bocor dan save berikutnya aman', async () => {
    for (const group of ['REQUEST_KIND', 'REQUEST_NATURE'] as const) {
      const original = (await getOptions(pd))[group]!.map(asInput);
      try {
        await saveOptions({ group, category_id: pd, options: [] });
        await saveOptions({ group, category_id: pd, options: [] });
        await seedOptionMaster();
        clearOptionCache();
        expect((await getOptions(pd))[group]).toBeUndefined();
        expect(await activeValues(group, pd)).toEqual([]);
        const rows = await db.select().from(optionMaster).where(eq(optionMaster.groupKey, group));
        expect(rows).toHaveLength(1);
        expect(rows[0]!.isActive).toBe(0);
        await expect(db.insert(optionMaster).values({ ...rows[0]!, id: 'T-OPT-DUPLICATE' })).rejects.toThrow();
        await expect(saveOptions({ group, category_id: pd, options: [{ value: rows[0]!.value, label: 'Leak' }] })).rejects.toMatchObject({ statusCode: 400 });
        await saveOptions({ group, options: [{ value: 'UMUM', label: 'Umum' }] });
        await seedOptionMaster();
        expect(await activeValues(group, pd)).toEqual(['UMUM']);
        expect(JSON.stringify(await getOptions(pd))).not.toContain(rows[0]!.value);
      } finally {
        await saveOptions({ group, category_id: pd, options: original });
        await db.delete(optionMaster).where(eq(optionMaster.value, 'UMUM'));
        clearOptionCache();
      }
      await seedOptionMaster();
      expect((await getOptions(pd))[group]!.map(asInput)).toEqual(original);
    }
  });

  it('override grup berlogika wajib memuat semua nilai terkunci; layanan tak dikenal 404', async () => {
    const keep = WORK_STATUSES.slice(1).map(o => ({ value: o.value, label: o.label }));
    await expect(saveOptions({ group: 'WORK_STATUS', category_id: sw, options: keep })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', category_id: 'CAT-NOPE', options: [{ value: 'X1', label: 'x' }] })).rejects.toMatchObject({ statusCode: 404 });
    const ok = [...WORK_STATUSES.map(o => ({ value: o.value, label: o.label })), { value: 'KHUSUS', label: 'Khusus' }];
    await saveOptions({ group: 'WORK_STATUS', category_id: sw, options: ok });
    expect((await getOptions(sw)).WORK_STATUS!.find(x => x.value === 'KHUSUS')!.is_locked).toBe(false);
    expect((await getOptions(sw)).WORK_STATUS!.find(x => x.value === 'BELUM_TAHU')!.is_locked).toBe(true);
    await saveOptions({ group: 'WORK_STATUS', category_id: sw, options: [] });
  });
});

describe('nilai terkunci', () => {
  it('label, urutan, dan aktif boleh diubah', async () => {
    const cur = await general('WORK_STATUS');
    await saveOptions({ group: 'WORK_STATUS', options: [...cur].reverse().map(o => ({ value: o.value, label: o.value === 'BELUM_TAHU' ? 'Belum jelas' : o.label, is_active: o.value !== 'DAPAT_MENUNGGU' })) });
    const after = (await getOptions()).WORK_STATUS!;
    expect(after[0]!.value).toBe('BELUM_TAHU');
    expect(after[0]!.label).toBe('Belum jelas');
    expect(after.find(x => x.value === 'DAPAT_MENUNGGU')!.is_active).toBe(false);
    expect(after.every(x => x.is_locked)).toBe(true);
    // kembalikan
    await saveOptions({ group: 'WORK_STATUS', options: WORK_STATUSES.map(o => ({ value: o.value, label: o.label })) });
  });

  it('hapus atau ganti value ditolak 409', async () => {
    const cur = (await general('WORK_STATUS')).map(asInput);
    await expect(saveOptions({ group: 'WORK_STATUS', options: cur.filter(o => o.value !== 'BELUM_TAHU') })).rejects.toMatchObject({ statusCode: 409 });
    await expect(saveOptions({ group: 'WORK_STATUS', options: cur.map(o => o.value === 'BERHENTI_TOTAL' ? { ...o, value: 'BERHENTI_X' } : o) })).rejects.toMatchObject({ statusCode: 409 });
    expect((await activeValues('WORK_STATUS')).sort()).toEqual(WORK_STATUSES.map(x => x.value).sort());
  });

  it('nilai tambahan buatan admin di grup berlogika boleh dihapus', async () => {
    const cur = (await general('BLOCKED_BY')).map(asInput);
    await saveOptions({ group: 'BLOCKED_BY', options: [...cur, { value: 'VENDOR_X', label: 'Vendor X', is_active: true }] });
    expect((await getOptions()).BLOCKED_BY!.find(x => x.value === 'VENDOR_X')!.is_locked).toBe(false);
    await saveOptions({ group: 'BLOCKED_BY', options: cur });
    expect(await isValidOption('BLOCKED_BY', 'VENDOR_X')).toBe(false);
  });
});

describe('nilai dipakai tiket', () => {
  it('hapus parsial override menolak nilai terpakai; kosong total boleh kembali ke umum', async () => {
    await saveOptions({ group: 'UNIT', category_id: sw, options: [{ value: 'LNY', label: 'LNY' }, { value: 'IIE', label: 'IIE' }] });
    await ticket('TCK-OPT-OVERRIDE', { categoryId: sw, unit: 'LNY' });
    try {
      await expect(saveOptions({ group: 'UNIT', category_id: sw, options: [{ value: 'IIE', label: 'IIE' }] })).rejects.toMatchObject({ statusCode: 409 });
      await expect(saveOptions({ group: 'UNIT', category_id: sw, options: [], empty_override: true })).rejects.toMatchObject({ statusCode: 409 });
      expect(await isValidOption('UNIT', 'LNY', sw)).toBe(true);
      await saveOptions({ group: 'UNIT', category_id: sw, options: [] });
      expect(await isValidOption('UNIT', 'LNY', sw)).toBe(true);
    } finally {
      await db.delete(tickets).where(eq(tickets.id, 'TCK-OPT-OVERRIDE'));
      await saveOptions({ group: 'UNIT', category_id: sw, options: [] });
    }
  });

  it('hapus ditolak 409; nonaktifkan boleh dan tiket lama tetap punya nilainya', async () => {
    const cur = (await general('UNIT')).map(asInput);
    await saveOptions({ group: 'UNIT', options: [...cur, { value: 'UNIT_BARU', label: 'Unit Baru', is_active: true }] });
    await ticket('TCK-OPT-1', { unit: 'UNIT_BARU' });
    await expect(saveOptions({ group: 'UNIT', options: cur })).rejects.toMatchObject({ statusCode: 409 });
    expect(await isValidOption('UNIT', 'UNIT_BARU')).toBe(true);

    await saveOptions({ group: 'UNIT', options: [...cur, { value: 'UNIT_BARU', label: 'Unit Baru', is_active: false }] });
    expect(await isValidOption('UNIT', 'UNIT_BARU')).toBe(false);
    expect((await getOptions()).UNIT!.find(x => x.value === 'UNIT_BARU')!.is_active).toBe(false);
    const [t] = await db.select({ unit: tickets.unit }).from(tickets).where(eq(tickets.id, 'TCK-OPT-1'));
    expect(t!.unit).toBe('UNIT_BARU');
  });

  it('kolom Pengadaan (request_kind) ikut dicek', async () => {
    const cur = (await getOptions(pd)).REQUEST_KIND!.map(asInput);
    await ticket('TCK-OPT-2', { categoryId: pd, requestKind: 'PREFERENSI' });
    await expect(saveOptions({ group: 'REQUEST_KIND', category_id: pd, options: cur.filter(o => o.value !== 'PREFERENSI') })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('tiket lama dengan kanal lama tetap tampil: label fallback = value', async () => {
    await ticket('TCK-OPT-3', { channel: 'PERCAKAPAN' });
    expect(await isValidOption('CHANNEL', 'PERCAKAPAN')).toBe(false);
    expect(labelOf(CHANNELS.filter(o => o.value === 'FORM'), 'PERCAKAPAN')).toBe('PERCAKAPAN');
  });
});

describe('validasi', () => {
  it('isValidOption: nilai ada dan aktif saja', async () => {
    expect(await isValidOption('UNIT', 'LNY')).toBe(true);
    expect(await isValidOption('UNIT', 'ZZZ')).toBe(false);
    expect(await isValidOption('UNIT', '')).toBe(false);
    expect(await isValidOption('UNIT', null)).toBe(false);
    expect(await isValidOption('REQUEST_KIND', 'PREFERENSI')).toBe(false);
    expect(await isValidOption('REQUEST_KIND', 'PREFERENSI', pd)).toBe(true);
  });

  it('skema simpan: grup tak dikenal, value tak sah, label kosong, nilai baru melebihi kolom tiket', async () => {
    const cur = (await general('UNIT')).map(asInput);
    await expect(saveOptions({ group: 'NOPE', options: cur })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', options: [...cur, { value: 'huruf kecil', label: 'x' }] })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', options: [...cur, { value: 'OK', label: ' ' }] })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', options: [...cur, { value: 'A'.repeat(21), label: 'x' }] })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveOptions({ group: 'UNIT', options: [] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('divisi Pengadaan belum ada', () => {
  it('benih REQUEST_* dilewati lalu terisi setelah divisi dibuat', async () => {
    await db.delete(optionMaster);
    const [row] = await db.select().from(categories).where(eq(categories.id, pd));
    await db.update(categories).set({ code: null }).where(eq(categories.id, pd));
    try {
      expect(await seedOptionMaster()).toBe(false);
      expect((await db.select().from(optionMaster).where(eq(optionMaster.groupKey, 'REQUEST_KIND')))).toHaveLength(0);
      expect((await db.select().from(optionMaster).where(eq(optionMaster.groupKey, 'UNIT'))).length).toBeGreaterThan(0);
    } finally {
      await db.update(categories).set({ code: row!.code }).where(eq(categories.id, pd));
    }
    clearOptionCache();
    expect(await seedOptionMaster()).toBe(true);
    expect((await db.select().from(optionMaster).where(eq(optionMaster.groupKey, 'REQUEST_KIND')))).toHaveLength(2);
  });
});
