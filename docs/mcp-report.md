# MCP IT-Ticketing: laporan

Endpoint: `POST /mcp` (Streamable HTTP, stateless, Bearer token). Logika bisnis di `server/services/ticketing/`, dipakai bersama oleh handler web dan tool MCP.

## 1. Matriks

Role: **IT** = pemegang klaim `it.access`. `SYSTEM_ADMIN` tidak otomatis mendapat izin operasional. **Pihak tiket** = IT, atau pemohon/pembuat tiket. Sumber: `utils/roles.ts`, `server/services/phases.ts` (High).
Test = nomor poin di `server/__tests__/mcp/mcp.integration.test.ts`.

| Fitur UI existing | MCP tool | Hak akses | Test | Status |
|---|---|---|---|---|
| Daftar tiket saya / dashboard | `list_my_tickets` | Semua user login (IT: assigned + member, pemohon: miliknya) | 1 | Selesai |
| Cari tiket / tracking | `search_tickets` | Semua user login (non-IT hanya tiket miliknya). Cari juga di deskripsi, bukti, dan kode referensi; filter `category`, `project_kendala`, `submodule`, `external_ref` (persis) | 1, create-ticket | Selesai |
| Buat tiket (CreateTicketView) | `create_ticket` | Semua user login. Pemohon = pemilik token; `behalfUserId` hanya peran intake (klaim `ticket.intake`). Aplikasi dan modul harus ada di master. `parentTicketId` menautkan ke tiket induk. `external_ref` (maks 100 karakter, migrasi 0013) menyimpan kode form / ID gap | create-ticket | Selesai |
| Nilai valid form tiket | `get_ticket_form_schema` | Semua user login. Layanan aktif dari master; setiap layanan memuat `id`, metadata, `profile`, `options` aktif, `applications`, dan `required` | create-ticket | Selesai |
| Identitas dan klaim token | `whoami` | Semua user login | create-ticket | Selesai |
| Tautkan tiket induk/terkait | `link_tickets` | IT. Kolom `referenced_ticket_id` yang sama dengan "Duplikat dari" | create-ticket | Selesai |
| Detail tiket | `get_ticket` | Pihak tiket; lampiran INTERNAL_ONLY disembunyikan dari non-IT | 1, 6, 14 | Selesai |
| Daftar aktivitas | `list_ticket_activities` | Pihak tiket | 2-5 | Selesai |
| Kirim aktivitas (tombol "Kirim") | `add_ticket_activity` | IT | 2-5, 10, 11, 12 | Selesai |
| Log Harian (DailyWorkView) | `log_work_time` | IT, fase bukan initial, jam tidak tumpang tindih | 10, 11 | Selesai |
| Komentar diskusi | `list_ticket_comments`, `add_comment` | Pihak tiket | 6 | Selesai |
| Catatan internal | `list_internal_notes`, `add_internal_note` | IT | 6, 10 | Selesai |
| Audit trail / riwayat | `get_ticket_history` | Pihak tiket | 7-9, 14 | Selesai |
| Lampiran | `list_ticket_attachments`, `add_attachment` | List: pihak tiket (sesuai visibilitas). Proses: IT; bukti awal: pemilik, stage awal eksplisit, USER_VISIBLE | 10, 13 | Selesai |
| Lanjut fase, Selesaikan, Buka ulang, Delegasi, Kembali dari Delegasi | `run_ticket_action` | IT dan izin aksi fase | 7-9, 12, 13 | Selesai |
| Ambil Tiket / tugaskan | `assign_ticket` | CLAIM untuk diri sendiri, ASSIGN untuk target lain; fase final terkunci | 10 | Selesai |
| Tambah member | `add_ticket_members` | CLAIM/ASSIGN menurut fase, target IT; fase final terkunci | 10 | Selesai |
| Pilih worker / vendor | `list_workers`, `list_vendors` | IT | 10 | Selesai |
| Aksi yang boleh sekarang | `get_allowed_actions` | Semua user login | 7-9 | Selesai |
| Idempotensi semua tool tulis | parameter `idempotencyKey` | Sama dengan tool terkait | 12, 15 | Selesai |
| Rollback tanpa state parsial | semua tool tulis (transaksi) | - | 13 | Selesai |
| UI membaca data hasil MCP | - | - | 14 | Selesai |
| Daftar tool == matriks | - | - | 15 | Selesai |

Total 24 tool. Komentar dan catatan internal maksimal 20000 karakter, teks biasa atau HTML (markdown tidak dirender). Test create-ticket = `server/__tests__/mcp/create-ticket.integration.test.ts`. Tidak ada tool generik (`execute_sql`, `update_any_table`, `run_arbitrary_action`); test 15 memastikannya.

## 2. Workflow

Sumber: `server/services/phases.ts`, `server/services/ticketing/workflow.ts` (High). Status lama tetap ditulis selama L2; izin dan perpindahan memakai fase.

- `get_allowed_actions` mengembalikan `allowed_actions` dari peran aktor dan aksi fase, `next_phase`, serta `required_pending`. Field lama tetap tersedia.
- `run_ticket_action` menerima `ticket_id`, `from_phase`, dan `action`: `NEXT_PHASE`, `FINISH`, `REOPEN`, `DELEGATE`, atau `RETURN_DELEGATION`. `from_phase` wajib berisi `phase.id` dari `get_ticket` atau `phase_id` dari `get_allowed_actions`; fase berbeda saat tiket dikunci ditolak 409 dengan fase sekarang. Endpoint `stages/complete` memakai `from_phase` pada JSON maupun multipart.
- `NEXT_PHASE` mengikuti `sort_order`; `FINISH` masuk fase final, atau menutup tiket yang sudah final. Selama delegasi aktif, DELEGATE ulang dan semua jalur keluar fase ditolak 409 "Kembalikan delegasi dulu". Jalankan `RETURN_DELEGATION` terlebih dahulu; discovery hanya menawarkan pengembalian untuk delegasi aktif. Konfirmasi worker wajib sebelum aksi.
- `create_ticket` wajib `category_id`; input nama `category` ditolak. `search_tickets` dan laporan memfilter `category_id`. Field respons `category` tetap tersedia, diambil dari nama master terbaru melalui ID layanan. PATCH/PUT tiket menolak penggantian layanan.
- Filter tiket memakai `state`: `AWAL`, `BERJALAN`, atau `AKHIR`. Respons memakai `phase`, `outcome`, dan `status_label`; detail menyertakan `phase_log` dan `delegated`. SLA dihitung dari log fase, termasuk seluruh jeda dan kunjungan final pertama. Reopen mempertahankan waktu resolusi pertama; `completed_at` kembali null karena tidak ada kunjungan final terbuka.
- Keluar initial memerlukan ACKNOWLEDGE. Masuk final memerlukan FINISH. Aksi required menahan perpindahan maju sampai bukti lengkap.
- REOPEN menuju fase non-final terakhir: Software ke Menunggu Pemohon, Support/Pengadaan ke Dikerjakan. `outcome` dan `closedAt` dikosongkan; `reopenCount` naik.
- ASSIGN tidak memindahkan fase. Pass/skip pengecekan tetap tidak memindahkan fase.
- Belum ada tool eksekusi di MCP; `finish:true` tersedia melalui service `updateExecution` dan endpoint web.

Aturan yang ditegakkan server:
- Aktivitas baru selalu record baru di `worklogs`, tidak menimpa, tidak mengubah status (Rule 18).
- Tahap aktivitas memakai nama fase divisi dari DB, default fase saat ini. Fase initial menolak aktivitas, worklog, dan lampiran proses (409). Komentar dan catatan internal tetap boleh.
- Setelah `create_ticket`, pembuat/pemohon boleh mengirim bukti lewat `add_attachment` dengan stage awal eksplisit dan `USER_VISIBLE`. `get_allowed_actions.actions.add_attachment.initialEvidence` memuat izin, stage, dan visibility bukti awal; `stages` hanya memuat fase lampiran proses. Jalur multipart dan metadata memakai guard yang sama. Sumber: `attachments.ts`, `permissions.ts`, tes `upload.integration.test.ts` (High).
- `create_ticket` memakai `category_id` dari master aktif. Input lama `category` hanya menerima nama master persis; jika keduanya ada, ID menjadi acuan. Opsi, aplikasi, dan modul divalidasi terhadap layanan terpilih. `contact` wajib nomor 8–20 digit; `contact_email` opsional. Support tidak mewajibkan `expected_behavior`. Pengadaan mewajibkan `request_kind`, `request_nature`, catatan, dan `attachmentCount >= 1`; field insiden tidak dipakai. Aplikasi Pengadaan wajib hanya bila master layanan punya aplikasi. Nomor tiket memakai prefix master. Sumber: `create.ts`, `queries.ts`, `formProfile.ts` (High).
- Komentar (`comments`), aktivitas (`worklogs`), catatan internal (`internal_notes`) entitas terpisah.
- Assignment dan member terkunci di fase final.
- Transisi ke DELEGASI wajib membawa data delegasi; vendor_id harus ada.
- Identitas pencatat selalu dari token. Tidak ada parameter author/worker di skema tool.
- Setiap tulis dalam satu transaksi. File yang sudah tertulis dihapus bila transaksi gagal.
- `idempotencyKey` disimpan di `mcp_idempotency` dalam transaksi yang sama; gagal = kunci tidak terpakai. Key dipisah per user dan terikat ke satu tool.
- Server memvalidasi ulang semua input. Konfirmasi worker oleh klien AI diminta lewat `instructions` server dan deskripsi tool, tetapi tidak dipaksakan server.

## 3. File berubah

Baru:
- `server/services/ticketing/` (`common`, `permissions`, `idempotency`, `activities`, `discussion`, `assignment`, `workflow`, `attachments`, `queries`, `mcp-auth`)
- `server/mcp/server.ts`, `server/routes/mcp.ts`, `scripts/mcp-token.ts`
- `drizzle/0001_mcp_tokens.sql` (+ meta), tabel `mcp_tokens`, `mcp_idempotency`
- `server/__tests__/mcp/` (`global-setup`, `env`, `helpers`, `mcp.integration.test.ts`)

Diubah:
- Handler web memanggil service: `worklogs`, `worklogs/custom`, `stages/complete`, `assignee`, `members/index`, `members/[userId]`, `comments`, `internal-notes`, `reopen`. Endpoint `/status` dan `/recall` dihapus.
- Guard role: `attachments` (POST), `tickets/[id]` (PUT IT, DELETE `SYSTEM_ADMIN`)
- `server/utils/{ticket-lifecycle,upload,notifications}.ts`, `server/database/schema.ts`, `vitest.config.ts`, `.env.example`, `.gitignore`, `package.json` (`@modelcontextprotocol/sdk`, `h3`)

## 4. Logika yang dipakai ulang

`getTicketById` (bentuk data identik dengan UI), `VALID_TRANSITIONS`/`isValidTransition`/`getTargetStatus`, serializer, `CommentSchema`/`NoteSchema`, `createNotification`, `fileStorage`, `sanitizeFilename`. Handler web dan MCP memanggil fungsi service yang sama.

## 5. Hasil test

- `npx vitest run server/__tests__`: 7 file, 87 test lulus (termasuk 16 test `lifecycle` yang sudah ada dan 26 test MCP).
- Test MCP hanya jalan di `DATABASE_URL_TEST`. `global-setup.ts` menolak jalan bila variabel kosong, sama dengan `DATABASE_URL`, atau nama DB tidak memuat "test". Skema direset dan dimigrasi tiap run.
- Smoke test HTTP nyata (`nuxt dev` + curl): tanpa token 401, GET 405, `initialize`, `tools/list` (20 tool), `tools/call` berhasil. `/api/*` tetap 401 tanpa login.
- `nuxt typecheck`: tidak ada error di file baru/diubah.

## 6. Tidak diekspos

| Fitur | Alasan |
|---|---|
| Hapus tiket | Destruktif; UI tidak punya tombol; hanya `SYSTEM_ADMIN` via web |
| Buat tiket | Bukan aksi worker; milik alur pemohon |
| Recall | UI tidak punya tombol; perilaku sekarang berbeda dari PRD Rule 10-12. Perlu keputusan produk dulu |
| Hapus member | Tidak ada di alur worker UI; tetap endpoint web khusus IT |
| Edit field tiket (`PUT`) | UI tidak punya tombol edit |
| Master data (kategori, vendor, user, company) dan laporan | Fungsi admin, bukan aktivitas worker |

## 7. Konfigurasi klien MCP

Buat token (tampil sekali, hanya hash disimpan):

```
npx tsx -r dotenv/config scripts/mcp-token.ts create <userId> "nama klien"
npx tsx -r dotenv/config scripts/mcp-token.ts list
npx tsx -r dotenv/config scripts/mcp-token.ts revoke <tokenId>
```

OpenCode (`opencode.json`):

```json
{
  "mcp": {
    "it-ticketing": {
      "type": "remote",
      "url": "https://<host>/mcp",
      "headers": { "Authorization": "Bearer itk_..." }
    }
  }
}
```

Claude Code:

```
claude mcp add --transport http it-ticketing https://<host>/mcp --header "Authorization: Bearer itk_..."
```

## 8. Risiko dan sisa pekerjaan

- Perubahan perilaku web (lebih ketat): `USER_NON_IT` kini 403 pada `PATCH /assignee`, `/status`, `/stages/complete`, `PUT` tiket, dan POST lampiran proses. Bukti publik di fase awal boleh untuk pembuat/pemohon dengan stage awal eksplisit. `DELETE` tiket hanya `SYSTEM_ADMIN`. Assignment/member terkunci saat SELESAI.
- `IT_WORKER` boleh bertindak pada tiket mana pun, bukan hanya yang ditugaskan. Perlu keputusan bila ingin dibatasi ke assignee/member.
- Konfirmasi worker bergantung pada klien AI; server tidak bisa memaksa.
- Lampiran lewat base64 (batas 50 MB per file) memakan memori dan konteks klien.
- Token tidak punya masa berlaku; hanya bisa dinonaktifkan. Belum ada rate limit.
- ID memakai `Date.now()` + acak 4 karakter (skema lama); tabrakan sangat kecil tapi mungkin.
- `GET /api/tickets/:id` (web) belum menyaring lampiran `INTERNAL_ONLY` per role. MCP sudah menyaring.
- Migrasi `0001_mcp_tokens` harus dijalankan di produksi sebelum deploy.
- Belum diuji manual di UI: alur kanban, "Ambil Tiket", `CreateTicketView` (member), `DailyWorkView` setelah handler diubah.
