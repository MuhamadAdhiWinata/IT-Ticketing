# Rencana: Divisi Layanan dan Fase Dinamis

Branch: `feat/layanan-dinamis`. Tanpa commit/push sebelum konfirmasi user. Aplikasi belum dipakai: tidak ada migrasi data (satu pengecualian: backfill kecil `sla_targets.category_id` di 0014, ke divisi Software), tidak ada alias MCP, cukup reseed.

## Istilah
| Istilah | Arti |
|---|---|
| Divisi Layanan | Pengganti "Kategori" di UI (tabel `categories`). Software, Support, Pengadaan, bisa ditambah. Tanpa awalan "IT". |
| Divisi Pemohon | Divisi organisasi pemohon (`divisions`, mis. Finance). Label lama "Divisi" di UI diganti ini. |
| Tiket | Sejak dibuat sampai fase `is_initial`. |
| Pekerjaan | Tiket yang sudah Diakui (keluar dari fase `is_initial`). |

## Keputusan terkunci
- `tickets.status` (DRAFT/PROCESS/DELEGASI/SELESAI) dibuang total. Fase = satu-satunya sumber kebenaran.
- Fase per Divisi Layanan, bebas jumlah. Flag: `is_initial`, `is_final`, `pauses_sla`.
- Aksi per fase: katalog 12 kunci tetap di kode; admin memilih yang aktif per fase.
- Delegasi = aksi `DELEGATE` di fase kerja, bukan status/fase.
- Hasil akhir: satu fase final, `tickets.outcome` = Selesai | Ditutup | Dialihkan.
- SLA dihitung dari `ticket_phase_log`. Kunci target tetap P1-P4 + DEFAULT, satu set per Divisi Layanan (`sla_targets` kunci `(category_id, priority_id)`). Jam kerja global. Target P1-P4 hanya untuk jenis Insiden hasil triase; tiket tanpa triase (Support, Pengadaan) memakai DEFAULT milik divisinya.
- Kolom `categories.sla_critical/high/medium/low` dihapus (tidak dipakai).
- Prefix nomor: `TIKSW` Software, `TIKSP` Support, `TIKPD` Pengadaan.
- Admin per divisi: `user_layanan(user_id, category_id, is_admin)`. PM = admin semua divisi. Izin Akui = PM atau `is_admin` di divisi tiket.
- Semua worker lihat semua tiket; filter default "Pekerjaan saya".
- "Lanjut ke fase berikutnya" boleh worker.
- Tamu (tanpa login): hanya buat tiket + lihat status lewat kartu digital; diskusi wajib login. Tiket masuk fase awal, diakui admin divisi. `categories.allow_guest` per divisi.
- Pengadaan: lihat "Keputusan form dan master opsi".

## Skema
**`categories`** (tambah): `code`, `prefix`, `item_label`, `require_location`, `allow_guest`, `is_active`, `sort_order`. Hapus di akhir L4: `sla_critical/high/medium/low`.

**`category_phases`**: `id`, `category_id`, `name`, `sort_order`, `is_initial`, `is_final`, `pauses_sla`, `is_active`.
Validasi susunan: tepat 1 initial (pertama), tepat 1 final (terakhir), minimal 1 fase di antaranya; fase yang dipakai tiket tidak boleh dihapus.

**`phase_actions`**: `phase_id`, `action_key`, `required`, `allowed_roles` (ADMIN, MEMBER, REQUESTER).

**`ticket_phase_log`**: `id`, `ticket_id`, `phase_id`, `entered_at`, `left_at`, `by_user` (field Drizzle `by`; `by` kata cadangan SQL).

**`tickets`**: tambah `category_id` (FK), `phase_id` (FK), `outcome`, `guest_name`, `guest_contact`, `track_token_hash`. Hapus: `category` (string; akhir L4), `status`, `acknowledgedAt`, `triagedAt`, `waitingStartedAt`, `waitingEndedAt`, `completedAt`, `firstCompletedAt`, `idx_tickets_status`. Kolom waktu fase, `status`, dan indeksnya dihapus di akhir L3. Tetap: `acceptedAt`, `reviewStartedAt`, `verifiedAt`, kolom delegasi, `closedAt`, `transferTarget`.

**`user_layanan`**: `user_id`, `category_id`, `is_admin`.

**`sla_targets`**: tambah `category_id`; PK `(category_id, priority_id)`.

## Katalog aksi (kode)
`ACKNOWLEDGE`, `TRIAGE_FORM`, `DUTY_CONFIRM`, `CLAIM`, `ASSIGN`, `ACCEPT`, `EXECUTION_FORM`, `DELEGATE`, `SEND_TO_REQUESTER`, `REQUESTER_REVIEW`, `FINISH`, `REOPEN`, `TRANSFER`.
`TRANSFER` ditambahkan di L2 (lihat Keputusan L2); kode L1 masih memuat 12 kunci.
Lintas fase (tidak terikat fase): komentar, catatan internal, lampiran, worklog.

Preset seed:
| Divisi | Fase | Aksi |
|---|---|---|
| Software | Baru, Diakui, Ditriase, Dikerjakan, Menunggu Pemohon (`pauses_sla`), Selesai | seperti perilaku sekarang; `DELEGATE` di Dikerjakan; `FINISH` (Tutup Tiket PM) dan `REOPEN` di Selesai |
| Support | Baru, Diakui, Dikerjakan, Selesai | ACKNOWLEDGE, ASSIGN (Diakui); CLAIM, ASSIGN, EXECUTION_FORM, DELEGATE, FINISH (Dikerjakan); FINISH (Tutup Tiket PM), REOPEN (Selesai) |
| Pengadaan | Baru, Diakui, Dikerjakan, Selesai | sama dengan Support tanpa DELEGATE |

CLAIM hanya di fase kerja (Dikerjakan); fase Diakui hanya ASSIGN oleh admin.

Peran per aksi preset Software (sumber: `utils/phaseSpec.ts`; ADMIN = PM atau admin divisi, MEMBER = pelaksana anggota divisi, REQUESTER = pemohon):
| Fase | Aksi (peran) |
|---|---|
| Baru | ACKNOWLEDGE (ADMIN) |
| Diakui | TRIAGE_FORM (ADMIN) |
| Ditriase | TRIAGE_FORM (ADMIN, required); DUTY_CONFIRM (ADMIN, MEMBER) |
| Dikerjakan | CLAIM (MEMBER); ASSIGN (ADMIN); ACCEPT (MEMBER); EXECUTION_FORM, DELEGATE, SEND_TO_REQUESTER (ADMIN, MEMBER) |
| Menunggu Pemohon | REQUESTER_REVIEW (REQUESTER); FINISH (ADMIN) |
| Selesai | FINISH (ADMIN); REOPEN (ADMIN, MEMBER) |

Support dan Pengadaan: ACKNOWLEDGE (ADMIN) di Baru; ASSIGN (ADMIN) di Diakui; CLAIM (MEMBER), ASSIGN (ADMIN), EXECUTION_FORM (ADMIN, MEMBER), DELEGATE (ADMIN, MEMBER; hanya Support), FINISH (ADMIN, MEMBER) di Dikerjakan; FINISH (ADMIN), REOPEN (ADMIN, MEMBER) di Selesai.

## Keputusan L2
- `FINISH` bermakna menurut fase asal. Dari fase non-final: pindah ke fase final dengan outcome Selesai / Ditutup / Dialihkan. Dari fase final: Tutup Tiket.
- "Lanjut ke fase berikutnya" bukan kunci aksi. Selalu ada untuk worker IT, mengikuti `sort_order`, tertahan bila ada aksi `required` di fase itu yang belum dilakukan.
- `required` = aksi harus sudah dilakukan sebelum keluar fase ke arah maju.
- `ASSIGN` tidak memindahkan fase. Satu tombol UI = satu kunci aksi.
- Aturan bersyarat tetap di kode, terikat pada aksinya: CRITICAL wajib lampiran, Insiden P1/P2 wajib konfirmasi duty, SEMENTARA wajib tautan utang teknis. `DUTY_CONFIRM` tetap mengecek klaim duty.
- `updateExecution waiting:true` ditolak di divisi yang fasenya tidak punya aksi `SEND_TO_REQUESTER`.
- `REQUESTER_REVIEW` hanya pemohon. "Lewati pengecekan" oleh admin termasuk `FINISH`.
- `REOPEN` (diputuskan user): tiket kembali ke fase terakhir sebelum fase final (urutan `sort_order` tertinggi di antara fase non-final). Software: Menunggu Pemohon; Support dan Pengadaan: Dikerjakan. `reopenCount` naik 1, `outcome` dan `closedAt` dikosongkan.
- Kunci aksi `TRANSFER` (Alihkan/Duplikat) ditambahkan (diputuskan user), jadi katalog menjadi 13 kunci. `TRANSFER` memindahkan tiket ke fase final dengan outcome Dialihkan; Duplikat wajib `duplicate_of`. Aksi ini tidak lagi bagian dari `TRIAGE_FORM`.
  - Preset Software: `TRANSFER` (ADMIN) di Diakui, Ditriase, Dikerjakan, dan Menunggu Pemohon (di sana wajib sudah lolos atau dilewati pengecekan, sama seperti sekarang).
  - Preset Support dan Pengadaan: `TRANSFER` (ADMIN) di Diakui dan Dikerjakan.
  - Dikerjakan oleh L2 (kunci, preset, seed, tes, `triage.ts`). `utils/phaseSpec.ts` dan tes preset L1 diperbarui di awal L2.
- Peran aksi (L2a): ADMIN = klaim `ticket.triage` (PM/Duty) atau `user_layanan.is_admin` di divisi tiket. MEMBER = peran IT (klaim `it.access`), tanpa wajib baris `user_layanan`. REQUESTER = `requestedBy`. Satu aktor bisa punya beberapa peran. SYSTEM_ADMIN tidak otomatis ADMIN/MEMBER.
- Bukti `required`: `TRIAGE_FORM` = `ticketType` terisi. Kunci lain yang ditandai `required` tanpa bukti dianggap belum terpenuhi (peta `EVIDENCE` di `phases.ts`).
- Aksi yang ditambah rilis baru (`TRANSFER`) dimasukkan ke divisi lama hanya bila divisi belum punya baris kunci itu sama sekali.
- L2 wajib menyertakan backfill `category_id`, `phase_id`, dan `ticket_phase_log` untuk tiket yang sudah ada (pakai `buildPhaseLog` di `server/services/layanan-seed.ts`), dan `create.ts` mengisi kolom baru itu.

## Keputusan form dan master opsi (user, 2026-12-03)
- Layanan aktif: Software, Support (jaringan, server, hardware), Pengadaan. Experience belum dibuat.
- **Semua opsi dropdown punya master** yang bisa diubah admin kapan saja. Satu tabel `option_master(id, group_key, value, label, sort_order, is_active, category_id NULL)`; `category_id` NULL = berlaku semua layanan, terisi = khusus layanan itu (menimpa opsi umum untuk grup yang sama). Seed dari konstanta sekarang, tidak menimpa perubahan admin.
  - Grup: `UNIT`, `CHANNEL`, `AFFECTED_SCOPE`, `WORK_STATUS`, `TICKET_TYPE`, `CATALOG_ITEM`, `TRANSFER_TARGET`, `BLOCKED_BY`, `SOLUTION_TYPE`, `REQUEST_KIND` (Pengadaan), `REQUEST_NATURE` (Pengadaan).
  - Grup berlogika (`WORK_STATUS`, `TICKET_TYPE`, `TRANSFER_TARGET`, `BLOCKED_BY`, `SOLUTION_TYPE`): nilai yang dirujuk kode terkunci (label, urutan, aktif boleh diubah; tidak bisa dihapus). Nilai tambahan buatan admin bebas.
  - Validasi server membaca tabel (bukan `z.enum`); `get_ticket_form_schema` dan UI membaca sumber yang sama. Opsi nonaktif ditolak untuk tiket baru, tetap tampil di tiket lama.
  - Dampak/Urgensi/Prioritas, Divisi Pemohon, Aplikasi/Modul sudah punya master sendiri, tidak dipindah.
- **Kanal Asal** (grup `CHANNEL`, semua layanan): seed Formulir, Direct Message, Koordinasi (ganti Percakapan/Internal).
- **Kontak** semua layanan: dua field. `contact` = nomor telepon (wajib, angka/`+`/spasi/`-`, 8-20 digit). `contact_email` = email (opsional). Placeholder contoh dihapus.
- **Profil form per layanan** (kode, `utils/formProfile.ts`, kunci `categories.code`):
  - SW: sama dengan sekarang.
  - SP: Kanal Asal, Unit, Kontak, Email, Judul Kendala/Permintaan, `expected_behavior` OPSIONAL, sisanya sama dengan sekarang (Kendala, lokasi wajib, sejak, terdampak, status kerja, bukti).
  - PD: sampai Judul sama dengan sekarang; lalu `request_kind` (master `REQUEST_KIND`: Preferensi, Pengadaan) wajib, `request_nature` (master `REQUEST_NATURE`: Baru, Pengganti) wajib, `description` = Catatan rich text (perangkat, spesifikasi, jumlah kebutuhan) wajib, lampiran WAJIB minimal 1. Field Software/Support lain (sejak, terdampak, status kerja, expected, bukti) tidak dipakai.
  - Kolom baru `tickets`: `contact_email`, `request_kind`, `request_nature` (nullable).
- **Proses ditolak di fase awal**: worklog, aktivitas, dan lampiran proses ditolak (409) bila fase tiket `is_initial`, semua layanan. Komentar dan catatan internal tetap boleh. Dikerjakan di L2.
- **PROSES dan ROLE AKSES Support**: pakai preset rencana (koreksi saat review L5).
- Multi master SLA per layanan dan akses PM multi layanan: sudah tercakup (L1 skema, L3 hitung, L6 editor; PM admin semua divisi lewat klaim).

## Loop kerja
- Prioritas user terbaru: lanjut seeder contoh aditif per layanan dan perbaiki form agar mengikuti master Kategori Induk/Divisi Layanan. Bagian form L4 dikerjakan lebih dulu; keputusan SLA Dialihkan di L3 tetap tertunda. Terapkan sampel hanya ke DB preview lokal `ticket_db_test_preview`, pertahankan data yang sudah ada.
- Develop dan review lewat subagent model `9router/ho/gpt-6-astra` (pilihan user terbaru, menggantikan Sonnet lalu Opus; skill `looping-engineer`).
- Setelah tiap langkah lolos gerbang, review memakai skill `review-ticketing` (19 kolom). Hasil: `ticketing-agent/hasil/review-feat-layanan-dinamis.xlsx` (+ `.json`), di-ignore git lewat `.git/info/exclude`. Temuan Open diperbaiki di putaran Develop berikutnya lalu Status jadi `Fix`.
- Progres per langkah dicatat di `ticketing-agent/hasil/progress-feat-layanan-dinamis.xlsx` (ignore juga).

## Langkah
Tiap langkah: tes hijau (`vitest run` dengan `DATABASE_URL_TEST`) + typecheck sebelum lanjut.

### L1. Skema dan seed (aditif)
- Hanya MENAMBAH tabel dan kolom (plus backfill `sla_targets.category_id`: id `CAT-02`, lalu nama 'IT Programmer', lalu kategori pertama menurut id). Kolom lama (`status`, kolom waktu fase, `tickets.category`, `categories.sla_*`) tetap sampai kode yang memakainya dihapus: kolom waktu + `status` di akhir L3, `tickets.category` + `categories.sla_*` di akhir L4 (migrasi drop terpisah).
- `server/database/schema.ts`, migrasi drizzle baru (`drizzle/0014_*.sql`) lewat `drizzle-kit generate`, `seed.ts`, `seed-production.ts`, `run-seed.ts`.
- Seed 3 Divisi Layanan + fase + aksi + SLA per divisi. Tiket seed mendapat `category_id`, `phase_id`, dan baris `ticket_phase_log` yang konsisten dengan fase turunan lama.
- `sla_targets`: tambah `category_id` dan ubah PK ke `(category_id, priority_id)`; `sla-master.ts` sementara memakai divisi Software agar perilaku lama tetap.

### L2. Mesin fase (server)
- `utils/ticketSpec.ts`: buang `PHASES` konstan, `derivePhase`; ganti pembacaan fase dari data.
- Service baru `server/services/phases.ts`: daftar fase per divisi, aksi aktif, validasi susunan.
- `workflow.ts`: `moveTicketPhase` berbasis `category_phases`; tulis `ticket_phase_log`; `outcome`.
- `triage.ts`, `permissions.ts`, `activities.ts`, `attachments.ts`: cek aksi aktif di fase tiket, bukan nama fase literal; izin Akui per divisi.
- Kunci `TRANSFER` (13 kunci), backfill fase tiket lama, `create.ts` mengisi `category_id`/`phase_id`/log.
- Worklog, aktivitas, lampiran proses ditolak di fase `is_initial`.

### L3. Hapus `status`
- **Keputusan SLA (user, 2026-12-08):** semua masuk fase final mengakhiri SLA, termasuk outcome Dialihkan. Hitungan memakai `ticket_phase_log` saja: waktu resolusi = `entered_at` kunjungan final pertama (`firstCompletedAt` lama), jeda = durasi di fase `pauses_sla`. Setelah REOPEN, kunjungan final berikutnya tidak mengubah resolusi pertama. Tanpa kolom outcome di log.
- Respon SLA = `left_at` kunjungan pertama fase `is_initial` (pengganti `acknowledgedAt`).
- Hapus `server/utils/ticket-lifecycle.ts` + `lifecycle.test.ts`, `transitionStatus`, `StatusUpdateSchema`, MCP `transition_ticket_status` dan `reopen_ticket`.
- **Pengganti MCP (user, 2026-12-08):** satu tool `run_ticket_action` {`ticket_id`, `action`: `NEXT_PHASE` | `FINISH` | `REOPEN` | `DELEGATE` | `RETURN_DELEGATION`, `notes?`, `solution?`, `delegation?`}. Validasi memakai aksi fase yang sama dengan UI; `get_allowed_actions.transitions` menunjuk tool ini. Endpoint `stages/complete` memakai service yang sama; `status.ts` dan `recall.ts` dihapus.
- Status delegasi = `delegatedAt` terisi dan (`returnedAt` kosong atau lebih lama dari `delegatedAt`).
- Perbaikan review L3 (#10-#12): `run_ticket_action` dan `stages/complete` wajib `from_phase` (id fase yang dilihat caller); beda dengan fase sekarang = 409, sehingga retry/klik ganda tidak memajukan dua fase atau menutup tiket yang baru diselesaikan. Selama delegasi aktif: DELEGATE kedua ditolak 409, dan semua jalan keluar fase (NEXT_PHASE, FINISH, SEND_TO_REQUESTER, TRANSFER) ditolak 409 "kembalikan delegasi dulu". `get_allowed_actions` mengikuti aturan yang sama.
- Filter `status` di API/MCP diganti `state`: `AWAL` (fase `is_initial`), `BERJALAN`, `AKHIR` (fase `is_final`).
- Serialisasi tiket: buang `status`, `triaged_at`, `waiting_ended_at`, `first_completed_at`; tambah `phase_log: { phase_id, phase_name, entered_at, left_at }[]` (urut `entered_at`). `acknowledged_at` (= `left_at` kunjungan pertama fase awal), `waiting_started_at` (= `entered_at` kunjungan fase `pauses_sla` yang masih terbuka, atau null), `completed_at` (= `entered_at` kunjungan final terbuka, atau null) tetap ada sebagai nilai turunan. `status_label`, `status_phase`, `status_outcome`, `phase`, `outcome` tetap. Ringkasan daftar (`search`, `incoming-log`, MCP `brief`) membawa `phase` + `outcome` + `status_label`, tanpa `status`.
- Klien L3 hanya mengganti pemakaian `status` dengan `phase.is_initial/is_final` dan `status_phase`; stepper/filter dinamis tetap L5.
- Migrasi `0016` (drizzle-kit generate) membuang `status`, kolom waktu fase, dan `idx_tickets_status`. Backfill fase dari kolom lama ikut dihapus. Seed menyusun log fase dari data seed sendiri.
  - Urutan deploy: build L2 (backfill saat start) harus sudah jalan sebelum `0016`; `0016` dijalankan hanya bila `SELECT COUNT(*) FROM tickets WHERE phase_id IS NULL` = 0.
- `recall.ts`, `kpis.ts`, `reports/summary.ts`, `reports/workers.ts`, `types/index.ts`, `UiStatusBadge.vue`.
- `utils/slaCalc.ts`: `computeSla` menerima interval fase; `sla-master.ts` per `category_id`.

### L4. Hapus hardcode kategori
- `validate.ts`, `mcp/server.ts`, `ticket-id.ts`, `create.ts`, `queries.ts`, `utils/ticketHelpers.ts`, `CreateTicketView.vue`, `AdminMasterView.vue`, `importSpec.ts`, `api/categories/*`.
- `get_ticket_form_schema` dan `create_ticket` membaca dari tabel. `tickets.category` -> `category_id`.
- Tabel `option_master` + seed + service `server/services/option-master.ts`; semua dropdown (server dan UI) membaca dari sana. Kolom `tickets.contact_email`, `request_kind`, `request_nature`.
- Profil form per layanan (`utils/formProfile.ts`), validasi `CreateTicketSchema` per profil, `CreateTicketView.vue` merender per profil.
- Form dan kontrak create sudah memakai layanan aktif dari master melalui `category_id`; `getFormSchema` tidak lagi membatasi dua nama lama. Label master existing dipertahankan. Legacy `category` sementara menerima nama master persis untuk caller lama; penghapusan kolom lama tetap tahap berikutnya.
- Dropdown form membaca opsi aktif per layanan. Pengadaan tanpa master aplikasi boleh tidak memilih aplikasi; bila master aplikasi tersedia, pilihan wajib sesuai layanan.
- Sampel aditif: `pnpm seed:layanan`, petunjuk `docs/sample-layanan.md`. Preview lokal berisi tambahan 20 tiket: Software 8, Support 6, Pengadaan 6, dengan enam lampiran Pengadaan fisik. Seed ulang mempertahankan edit pengguna.

- **Sisa L4 (2026-12-08):** migrasi `0017` membuang `tickets.category` dan `categories.sla_critical/high/medium/low`. Respons API tetap punya `category` (nama dari master lewat `category_id`), jadi klien tidak berubah. Input legacy `category` (nama) di create/MCP/validate dihapus: `category_id` wajib. PATCH tiket tidak lagi mengubah layanan. Filter `category` di laporan/search/MCP diganti `category_id`. `getProjectKendalaLabel` (hardcode nama) dihapus; label item dari `categories.item_label`. Teks impor menyebut Divisi Layanan. Seed demo memakai prefix master (bukan `TIKPG`).

### L5. UI
- `TicketTriagePanel.vue` dipecah per aksi (`components/features/Triage/actions/*`); panel merender aksi aktif fase tiket.
- Stepper `TicketDetailView.vue`, `TrackingView.vue`, badge, kanban, filter: fase dinamis. Filter global memakai flag fase (awal / berjalan / akhir).
- Istilah UI: Divisi Layanan, Divisi Pemohon, Pekerjaan.
- **Rincian L5 (orkestrator, 2026-12-08):**
  - API baca: `GET /api/categories` membawa `phases` (id, name, sort_order, flag, actions) per layanan; store memuatnya sekali. `GET /api/tickets/:id/allowed-actions` memakai `getAllowedActions` yang sama dengan MCP. UI tidak menebak izin; tombol tampil bila aksi ada di `allowed_actions`/`transitions`.
  - Panel: `TicketTriagePanel.vue` jadi perakit; tiap aksi satu komponen di `components/features/Triage/actions/` (Acknowledge, TriageForm, DutyConfirm, Assign/Claim/Accept, Execution, Delegate/ReturnDelegation, SendToRequester, RequesterReview, Finish/Close, Reopen, Transfer, NextPhase). Tidak ada `phase === 'Ditriase'` atau nama fase literal lain.
  - Stepper (`TicketDetailView`, `TrackingView`): satu komponen `components/common/PhaseStepper.vue` dari fase layanan tiket + `phase_log`.
  - Kanban `ITDashboard`: filter Divisi Layanan; satu layanan terpilih = kolom fase layanan itu (drag ke fase berikutnya saja, kirim `from_phase`); semua layanan = kolom Awal / Berjalan / Akhir tanpa drag.
  - Filter status semua daftar: Awal / Berjalan / Akhir, plus hasil akhir Selesai / Ditutup / Dialihkan. `PHASES`, `STATUS_FILTERS`, `matchesStatusFilter` lama dihapus.
  - Pilihan tahap worklog (`DailyWorkView`, detail): fase layanan tiket yang sudah dilewati, bukan fase awal.
- L5 selesai 2026-12-09 (review #15-#16 Fix). User (2026-12-09): lanjut L6 dan L7 tanpa berhenti; commit/push tetap menunggu konfirmasi.

### L6. Admin
- Editor Divisi Layanan + fase + aksi + SLA per divisi (`components/features/Master/`).
- Editor master opsi dropdown per grup (dan per layanan).
- `user_layanan` (anggota + admin) di halaman master. Filter default "Pekerjaan saya" (store Pinia).
- DELETE Divisi Layanan yang masih punya tiket (FK `tickets.category_id`) harus 409 dengan pesan jelas, bukan 500.
- Durasi fase bisa 0 (waktu mundur dijepit saat backfill/seed), jadi laporan harus tahan durasi 0.

### L7. Tamu dan kartu tiket digital
- Halaman publik `/buat-tiket` (layout `flat`), endpoint publik `POST /api/public/tickets` dan `GET /api/public/tickets/:nomor?k=<token>` dikecualikan di `server/middleware/auth.ts`.
- User sistem `GUEST` untuk memenuhi FK; token pelacakan disimpan sebagai hash.
- Pengaman: rate limit per IP, honeypot, tanpa prioritas CRITICAL, batas lampiran.
- Kartu: nomor, judul, tanggal, QR, tautan; unduh PNG (canvas) + salin tautan; daftar tiket di store Pinia.

## Catatan
- Pengadaan sudah tersedia pada form, API create, dan schema form MCP; editor konfigurasi layanan lengkap tetap L6.
- `notifications.ticket_id` tidak ikut terhapus saat DELETE tiket (FK NO ACTION, sudah ada sebelum L1; di luar cakupan).

## Tes
Ditulis ulang berbasis fase: `ticketSpec`, `slaCalc`, `validate`, `serialize`, `ticketHelpers`, `mcp/*` (`move-phase`, `triage`, `review`, `intake`, `rbac`, `duty`, `create-ticket`, `mcp.integration`). `lifecycle.test.ts` dihapus. Tambah: `phases` (validasi susunan), `ticket_phase_log`, SLA per divisi, izin Akui per divisi, endpoint tamu.

## Verifikasi
- `DATABASE_URL_TEST=... ./node_modules/.bin/vitest run`
- `pnpm typecheck`
- Telusur manual UI 3 divisi (login), lalu tamu (L7).
