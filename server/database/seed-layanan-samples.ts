import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { and, asc, eq } from 'drizzle-orm';
import * as s from './schema';
import { LAYANAN_PRESETS } from '../../utils/phaseSpec';

export function assertSampleEnvironment() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib disetel eksplisit; seed:layanan tidak membaca .env.');
  const url = new URL(process.env.DATABASE_URL);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !/^\/ticket_db_test_[a-z0-9_]+$/.test(url.pathname)) {
    throw new Error('Seed demo hanya untuk DB lokal ticket_db_test_*; DB produksi/Sanji ditolak.');
  }
  if (!process.env.UPLOAD_DIR || process.env.S3_ENDPOINT) throw new Error('Set UPLOAD_DIR eksplisit dan kosongkan S3_ENDPOINT; lampiran demo memakai storage lokal.');
}

const subjects = {
  SW: ['Ekspor invoice kosong', 'Rekap absensi tidak tampil', 'Format tanggal laporan salah', 'Filter stok gudang gagal', 'Cetak slip gaji terpotong', 'Akses laporan kembali normal', 'Permintaan kolom dibatalkan', 'Printer label dilaporkan ke Software'],
  SP: ['Monitor meja kasir bergaris', 'Server berkas tidak dapat diakses', 'Jaringan ruang rapat terputus', 'Printer invoice kembali normal', 'Pemeriksaan laptop dibatalkan', 'Kebutuhan server baru perlu keputusan HO'],
  PD: ['Preferensi laptop staf baru', 'Preferensi monitor pengganti', 'Pengadaan laptop staf baru', 'Pengadaan monitor pengganti selesai', 'Pengadaan printer dibatalkan', 'Preferensi server diteruskan ke HO'],
};
const devices = ['Laptop', 'Monitor', 'Laptop', 'Monitor', 'Printer', 'Server'];
const specs = ['RAM 16 GB, SSD 512 GB', 'IPS 24 inci, HDMI', 'RAM 16 GB, SSD 512 GB', 'IPS 24 inci, HDMI', 'Laser monokrom, duplex, LAN', 'RAM 64 GB ECC, SSD RAID 1'];
const at = (hour: number) => `2026-12-01 ${String(hour).padStart(2, '0')}:00:00`;

export async function seedLayananSamples() {
  assertSampleEnvironment();
  const { db } = await import('./client');
  const { fileStorage } = await import('../services/storage/index');
  const uploaded: string[] = [];
  try {
    return await db.transaction(async tx => {
      const categories = await tx.select().from(s.categories).orderBy(asc(s.categories.id)).for('update');
      const phases = await tx.select().from(s.categoryPhases).orderBy(asc(s.categoryPhases.sortOrder));
      const options = await tx.select().from(s.optionMaster);
      const items = await tx.select().from(s.projectKendala);
      const users = await tx.select().from(s.users);
      const requireUser = (email: string) => {
        const user = users.find(u => u.email === email);
        if (!user) throw new Error(`Prasyarat user demo belum ada: ${email}. Siapkan master/demo pada DB uji terlebih dahulu.`);
        return user;
      };
      const pm = requireUser('maria.anggraini@it.company.co.id');
      if (pm.role !== 'PM') throw new Error('Maria harus memiliki peran PM; seeder tidak mengubah peran/password.');
      const requester = requireUser('rina.wulandari@company.co.id');
      const workers = {
        SW: requireUser('andi.pratama@it.company.co.id'),
        SP: requireUser('budi.santoso@it.company.co.id'),
        PD: requireUser('rizal.siregar@it.company.co.id'),
      };
      const pending = [];
      let sequence = 800;
      let skipped = 0;
      for (const preset of LAYANAN_PRESETS) {
        const code = preset.code as keyof typeof subjects;
        const category = categories.find(c => c.code === code && c.isActive);
        if (!category || !category.prefix || !/^[A-Z0-9]{1,10}$/.test(category.prefix)) throw new Error(`Preset ${code} aktif dengan prefix master valid (1–10 huruf besar/angka) wajib tersedia; master tidak direset.`);
        const ownPhases = phases.filter(p => p.categoryId === category.id && p.isActive);
        if (ownPhases.length !== preset.phases.length || ownPhases.some((p, i) => {
          const expected = preset.phases[i]!;
          return p.name !== expected.name || !!p.isInitial !== !!expected.isInitial || !!p.isFinal !== !!expected.isFinal || !!p.pausesSla !== !!expected.pausesSla;
        })) throw new Error(`Fase ${code} tidak sesuai preset. Siapkan preset terlebih dahulu; seeder tidak mengubah master.`);
        const option = (group: string, value: string) => {
          const rows = options.filter(o => o.groupKey === group && o.value !== '__EMPTY_OVERRIDE__');
          const own = rows.filter(o => o.categoryId === category.id);
          if (!(own.length ? own : rows.filter(o => !o.categoryId)).some(o => o.value === value && o.isActive)) {
            throw new Error(`Opsi aktif ${code}/${group}/${value} belum tersedia.`);
          }
          return value;
        };
        for (const [i, subject] of subjects[code].entries()) {
          const id = `TCK-202612-${++sequence}`;
          const externalRef = `DEMO-LAYANAN-V1-${code}-${i + 1}`;
          const [existing] = await tx.select().from(s.tickets).where(eq(s.tickets.id, id));
          if (existing) {
            if (existing.externalRef !== externalRef) throw new Error(`Bentrok ID ${id}; tiket existing tidak diubah.`);
            skipped++;
            continue;
          }
          const [moved] = await tx.select().from(s.tickets).where(eq(s.tickets.externalRef, externalRef));
          if (moved) throw new Error(`Penanda ${externalRef} sudah dipakai ${moved.id}; periksa perubahan ID.`);
          const ticketNumber = `${category.prefix}-202612${sequence}`;
          const [collision] = await tx.select({ id: s.tickets.id }).from(s.tickets).where(eq(s.tickets.ticketNumber, ticketNumber));
          if (collision) throw new Error(`Bentrok nomor ${ticketNumber} pada ${collision.id}; tidak ada tiket ditimpa.`);
          const phaseIndex = Math.min(i, ownPhases.length - 1);
          const phase = ownPhases[phaseIndex]!;
          const final = !!phase.isFinal;
          const outcome = final ? (i === ownPhases.length ? 'Ditutup' : i > ownPhases.length ? 'Dialihkan' : 'Selesai') : null;
          const workIndex = ownPhases.findIndex(p => p.name === 'Dikerjakan');
          const working = phaseIndex >= workIndex && outcome !== 'Dialihkan';
          const triaged = code === 'SW' && phaseIndex >= 2 && outcome !== 'Dialihkan';
          const worker = workers[code];
          const requestKind = code === 'PD' ? option('REQUEST_KIND', i < 2 || i === 5 ? 'PREFERENSI' : 'PENGADAAN') : null;
          const requestNature = code === 'PD' ? option('REQUEST_NATURE', i % 2 ? 'PENGGANTI' : 'BARU') : null;
          const description = code === 'PD'
            ? `<p><strong>DATA DEMO</strong>, bukan permintaan pembelian nyata.</p><ul><li>Perangkat: ${devices[i]}</li><li>Spesifikasi: ${specs[i]}</li><li>Jumlah kebutuhan: ${i === 5 ? 1 : 2} unit</li><li>Keperluan: ${subject}</li></ul>`
            : `<p><strong>DATA DEMO</strong></p><p>${subject}. Kendala dicatat di ruang Finance untuk latihan alur ${code === 'SW' ? 'aplikasi' : 'hardware, server, dan jaringan'}.</p>`;
          const itemName = code === 'PD' ? 'Pengadaan Perangkat' : code === 'SW' ? 'Maintenance ERP Web'
            : ['Hardware Laptop, PC & Monitor', 'Akses Shared Folder & Server NAS', 'Koneksi Wifi & Jaringan Kantor', 'Printer & Mesin Fotokopi', 'Hardware Laptop, PC & Monitor', 'Akses Shared Folder & Server NAS'][i]!;
          const item = items.find(item => item.categoryId === category.id && item.name === itemName);
          if (!item) throw new Error(`Master ${code}/${itemName} belum tersedia.`);
          const ticket: typeof s.tickets.$inferInsert = {
            id, externalRef, ticketNumber, title: `[DEMO] ${subject}`, description,
            categoryId: category.id, phaseId: phase.id, outcome, projectKendala: item.name,
            location: 'DATA DEMO: Gedung A, lantai 2, ruang Finance', priority: 'LOW',
            createdBy: requester.id, createdByDept: requester.department, requestedBy: requester.id, requestedByDept: requester.department,
            assignedTo: working ? worker.id : null, unit: option('UNIT', requester.unit || 'LNY'),
            channel: option('CHANNEL', ['FORM', 'DM', 'KOORDINASI'][i % 3]!), contact: '+62 812 0000 0801',
            contactEmail: i % 2 ? null : 'pemohon.demo@example.test', requestKind, requestNature,
            expectedBehavior: code === 'SW' ? 'Laporan aplikasi menampilkan data sesuai filter.' : null,
            evidenceSteps: code === 'PD' ? null : code === 'SW'
              ? `<p>DATA DEMO: ${subject}.</p><ol><li>Buka aplikasi ERP Web sebagai pemohon Finance.</li><li>Pilih laporan, isi rentang tanggal 1–30 November 2026, lalu jalankan tindakan terkait.</li><li>Catat hasil pada judul tiket: ${subject}. Ulangi setelah memuat ulang halaman untuk memastikan gejala.</li></ol>`
              : `<p>DATA DEMO: ${subject}.</p><ol><li>Periksa perangkat atau koneksi terkait di ruang Finance.</li><li>Ulangi akses dengan perangkat pembanding dan periksa kabel serta indikator daya.</li><li>Catat kondisi pengujian: ${subject}. Hasil ini merupakan simulasi untuk latihan penanganan Support.</li></ol>`,
            sinceAt: code === 'PD' ? null : at(8),
            affectedScope: code === 'PD' ? null : option('AFFECTED_SCOPE', 'SATU_PENGGUNA'),
            workStatus: code === 'PD' ? null : option('WORK_STATUS', 'DAPAT_MENUNGGU'),
            ticketType: triaged ? option('TICKET_TYPE', 'PERTANYAAN') : null,
            transferTarget: outcome === 'Dialihkan' ? option('TRANSFER_TARGET', code === 'SW' ? 'IT_SUPPORT' : 'PIMPINAN_HO') : null,
            changeReason: outcome === 'Dialihkan' ? 'DATA DEMO: diteruskan ke penanggung jawab sesuai tujuan pengalihan.' : null,
            createdAt: at(8), issuedAt: at(8), acceptedAt: working ? at(8 + workIndex) : null,
            processStartedAt: working ? at(8 + workIndex) : null,
            submittedBy: code === 'SW' && working && phaseIndex >= 4 ? worker.name : null,
            verifiedAt: code === 'SW' && final && working ? '2026-12-01 12:30:00' : null,
            verifiedBy: code === 'SW' && final && working ? requester.name : null,
            closedAt: outcome === 'Ditutup' ? at(9 + phaseIndex) : null,
            solutionType: working && (final || phase.pausesSla) ? option('SOLUTION_TYPE', code === 'SW' ? 'PANDUAN' : 'DATA_KONFIGURASI') : null,
            resolutionSummary: working && (final || phase.pausesSla) ? `DATA DEMO: ${subject}; hasil pemeriksaan dan kebutuhan telah dikonfirmasi pemohon.` : null,
          };
          const visits = ownPhases.slice(0, phaseIndex + 1).filter(p => outcome !== 'Dialihkan' || p.isInitial || p.name === 'Diakui' || p.isFinal);
          const logs = visits.map((p, n) => ({
            id: `DEMO-${id}-PH-${n}`, ticketId: id, by: n ? pm.id : requester.id, phaseId: p.id,
            enteredAt: at(8 + ownPhases.indexOf(p)),
            leftAt: visits[n + 1] ? at(8 + ownPhases.indexOf(visits[n + 1]!)) : null,
          }));
          pending.push({ ticket, logs, worker });
        }
      }
      for (const { ticket, logs, worker } of pending) {
        await tx.insert(s.tickets).values(ticket);
        await tx.insert(s.ticketPhaseLog).values(logs);
        if (ticket.assignedTo) {
          const [membership] = await tx.select().from(s.userLayanan).where(and(eq(s.userLayanan.userId, worker.id), eq(s.userLayanan.categoryId, ticket.categoryId!)));
          if (!membership) await tx.insert(s.userLayanan).values({ userId: worker.id, categoryId: ticket.categoryId!, isAdmin: 0 });
          await tx.insert(s.ticketMembers).values({ id: `DEMO-${ticket.id}-MEM`, ticketId: ticket.id, userId: worker.id, createdAt: ticket.acceptedAt! });
          const start = ticket.processStartedAt!;
          await tx.insert(s.worklogs).values({
            id: `DEMO-${ticket.id}-WL`, ticketId: ticket.id, stageKey: 'Dikerjakan', workerId: worker.id,
            date: start.slice(0, 10), startAt: start.slice(11, 16), finishAt: `${start.slice(11, 13)}:30`, durationMinutes: 30,
            description: `<p>DATA DEMO: pemeriksaan kebutuhan dan uji ${ticket.title.replace('[DEMO] ', '')}.</p>`,
            createdAt: `${start.slice(0, 13)}:30:00`,
          });
        }
        if (ticket.requestKind) {
          const name = `DATA-DEMO-${ticket.id}.txt`;
          const path = `demo-layanan/${ticket.id}/${randomUUID()}.txt`;
          const data = Buffer.from(`${ticket.title}\nDATA DEMO: bukan dokumen pembelian nyata.\nJenis: ${ticket.requestKind}\nSifat: ${ticket.requestNature}\n${ticket.description.replace(/<[^>]+>/g, '\n')}\n`);
          uploaded.push(path);
          const stored = await fileStorage.upload({ name, size: data.length, data }, path);
          await tx.insert(s.files).values({ id: `DEMO-${ticket.id}-FILE`, ticketId: ticket.id, stage: null, visibility: 'USER_VISIBLE', fileName: name, fileSize: `${data.length} B`, filePath: stored.url, uploadedBy: requester.id, uploadedAt: ticket.createdAt });
        }
      }
      return { inserted: pending.length, skipped, files: uploaded.length };
    });
  } catch (error) {
    await Promise.all(uploaded.map(path => fileStorage.delete(path)));
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedLayananSamples().then(result => { console.log('[seed:layanan]', result); process.exit(0); })
    .catch(error => { console.error('[seed:layanan]', error.message); process.exit(1); });
}
