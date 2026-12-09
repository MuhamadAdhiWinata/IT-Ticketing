# Sampel Divisi Layanan

Seeder menambah 20 tiket bertanda `[DEMO]`: Software 8, Support 6, Pengadaan 6. Data contoh bukan laporan atau permintaan pembelian nyata. Sumber: `server/database/seed-layanan-samples.ts` (High).

## Menjalankan

Prasyarat: migrasi sampai `0015`, master kategori/fase/opsi sesuai preset, serta user demo Rina, Maria (PM), Andi, Budi, dan Rizal sudah tersedia. Seeder memakai user existing, termasuk password dan hak PM lintas layanan. Master yang tidak cocok menghasilkan error; tidak direset.

```bash
DATABASE_URL='mysql://root:testpass@127.0.0.1:3390/ticket_db_test_preview' \
UPLOAD_DIR='/tmp/opencode/preview-uploads' S3_ENDPOINT='' \
pnpm seed:layanan
```

Gunakan `UPLOAD_DIR` yang sama dengan server preview agar lampiran dapat diunduh. Seeder tidak membaca `.env`; URL DB dan direktori upload harus eksplisit. Hanya host loopback dan DB bernama `ticket_db_test_*` diterima. Storage S3 ditolak untuk sampel lokal.

Jangan menjalankan `seed:demo` pada preview existing: seed lama menghapus data. `seed:layanan` bersifat aditif.

## Skenario

| Layanan | ID `TCK-202612-…` | Fase/hasil |
|---|---|---|
| Software | 801–806 | Baru, Diakui, Ditriase, Dikerjakan, Menunggu Pemohon, Selesai |
| Software | 807–808 | Selesai dengan hasil Ditutup, Dialihkan ke IT_SUPPORT |
| Support | 809–812 | Baru (hardware), Diakui (server), Dikerjakan (jaringan), Selesai (printer) |
| Support | 813–814 | Selesai dengan hasil Ditutup, Dialihkan ke PIMPINAN_HO |
| Pengadaan | 815–818 | Baru, Diakui, Dikerjakan, Selesai |
| Pengadaan | 819–820 | Selesai dengan hasil Ditutup, Dialihkan ke PIMPINAN_HO |

Pengadaan mencakup empat kombinasi `PREFERENSI`/`PENGADAAN` dengan `BARU`/`PENGGANTI`. Setiap tiket punya catatan HTML berisi perangkat, spesifikasi, jumlah, serta satu lampiran `.txt` nonkosong bertanda `DATA DEMO`. Lampiran tersimpan lewat `server/services/storage/index.ts`, URL `/api/uploads/demo-layanan/...`.

Nomor menggunakan `categories.prefix` aktif dari master (bawaan `TIKSW`, `TIKSP`, `TIKPD`), diikuti `-202612` dan urutan 801–820. Prefix custom berupa 1–10 huruf besar/angka diterima. ID tetap, `externalRef` memakai `DEMO-LAYANAN-V1-*`. ID/nomor yang bentrok menyebabkan error. Rerun melewati sampel existing tanpa menimpa edit pengguna atau memulihkan berkas yang sengaja dihapus. Seluruh tiket baru dan relasinya dalam satu transaksi; berkas baru dibersihkan jika transaksi gagal.

Tiket Software dan Support memiliki `evidenceSteps` HTML nonkosong bertanda `DATA DEMO`, berisi langkah pemeriksaan dan gejala simulasi.

Riwayat menggunakan `buildPhaseLog`, dipetakan ke ID fase DB. Support/Pengadaan tidak diberi fase triase atau menunggu pemohon. Tiap tiket punya satu log fase terbuka. Tiket yang pernah dikerjakan memiliki anggota dan worklog 30 menit; fase Baru tanpa worklog/aktivitas/lampiran proses. Lampiran awal Pengadaan merupakan bukti publik.

## Check runnable

Pada DB khusus `ticket_db_test_seedlayanan` yang sudah dimigrasi dan diisi seed demo:

```bash
DATABASE_URL='mysql://root:testpass@127.0.0.1:3390/ticket_db_test_seedlayanan' \
UPLOAD_DIR='/tmp/opencode/seed-layanan-test' S3_ENDPOINT='' \
pnpm exec tsx server/database/check-layanan-samples.ts
```

Check menguji bentrok nomor dan rollback, baris lama tetap utuh, 20 skenario, konsistensi fase/log/outcome, file PD fisik, empat kombinasi PD, bukti non-PD, prefix Software custom `DEMSW`, dan rerun setelah judul sampel diedit. Check hanya menerima nama DB khusus tersebut. Tiket menyimpan `category_id`; nama `category` pada respons berasal dari master, bukan salinan di tabel tiket. Sumber perilaku/check: script di `server/database/` dan `server/utils/tickets.ts` (High).
