import {
  mysqlTable,
  varchar,
  text,
  timestamp,
  datetime,
  int,
  double,
  json,
  index,
  primaryKey,
  tinyint,
  unique,
} from 'drizzle-orm/mysql-core';
import { relations } from 'drizzle-orm';
import type { ActionRole } from '../../types';

// ── Companies (master Perusahaan/PT) ──
export const companies = mysqlTable('companies', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull().unique(),
});

export const companiesRelations = relations(companies, ({ many }) => ({
  divisions: many(divisions),
}));

// ── Divisions (master Divisi, melekat pada satu Perusahaan) ──
export const divisions = mysqlTable('divisions', {
  id: varchar('id', { length: 50 }).primaryKey(),
  companyId: varchar('company_id', { length: 50 }).notNull().references(() => companies.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
}, (table) => ({
  idxCompany: index('idx_division_company').on(table.companyId),
}));

export const divisionsRelations = relations(divisions, ({ one, many }) => ({
  company: one(companies, {
    fields: [divisions.companyId],
    references: [companies.id],
  }),
  members: many(users),
}));

// ── Users ──
export const users = mysqlTable('users', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash'),
  role: varchar('role', { length: 50 }).notNull(),
  department: varchar('department', { length: 255 }).notNull(),
  companyId: varchar('company_id', { length: 50 }).references(() => companies.id),
  divisionId: varchar('division_id', { length: 50 }).references(() => divisions.id),
  avatarUrl: text('avatar_url'),
  // Unit pemohon: LNY | IIE | REN | Holding. Dipakai otomatis di formulir tiket.
  unit: varchar('unit', { length: 20 }),
  // PIC unit: diberi label saat PM/Duty Engineer membuat tiket atas nama.
  isPic: int('is_pic', { unsigned: true }).notNull().default(0),
}, (table) => ({
  idxCompany: index('idx_users_company').on(table.companyId),
  idxDivision: index('idx_users_division').on(table.divisionId),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  company: one(companies, {
    fields: [users.companyId],
    references: [companies.id],
  }),
  division: one(divisions, {
    fields: [users.divisionId],
    references: [divisions.id],
  }),
  preferences: many(userPreferences),
  memberships: many(ticketMembers),
}));

// ── Categories & Project/Kendala ──
// Divisi Layanan (di UI): code SW/SP/PD, prefix nomor tiket, label tingkat kedua (project_kendala), flag form.
export const categories = mysqlTable('categories', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull().unique(),
  code: varchar('code', { length: 10 }).unique(),
  prefix: varchar('prefix', { length: 10 }),
  itemLabel: varchar('item_label', { length: 50 }),
  requireLocation: int('require_location', { unsigned: true }).notNull().default(1),
  allowGuest: int('allow_guest', { unsigned: true }).notNull().default(0),
  isActive: int('is_active', { unsigned: true }).notNull().default(1),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
});

export const categoriesRelations = relations(categories, ({ many }) => ({
  projectKendala: many(projectKendala),
  phases: many(categoryPhases),
  layananUsers: many(userLayanan),
}));

// ── Fase per Divisi Layanan. Susunan: tepat 1 is_initial (pertama), tepat 1 is_final (terakhir). ──
export const categoryPhases = mysqlTable('category_phases', {
  id: varchar('id', { length: 50 }).primaryKey(),
  categoryId: varchar('category_id', { length: 50 }).notNull().references(() => categories.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
  isInitial: int('is_initial', { unsigned: true }).notNull().default(0),
  isFinal: int('is_final', { unsigned: true }).notNull().default(0),
  pausesSla: int('pauses_sla', { unsigned: true }).notNull().default(0),
  isActive: int('is_active', { unsigned: true }).notNull().default(1),
}, (table) => ({
  idxCategory: index('idx_category_phases_category').on(table.categoryId),
}));

export const categoryPhasesRelations = relations(categoryPhases, ({ one, many }) => ({
  category: one(categories, { fields: [categoryPhases.categoryId], references: [categories.id] }),
  actions: many(phaseActions),
}));

// Aksi aktif per fase; action_key dari katalog di kode (utils/phaseSpec.ts), allowed_roles: ADMIN | MEMBER | REQUESTER.
export const phaseActions = mysqlTable('phase_actions', {
  phaseId: varchar('phase_id', { length: 50 }).notNull().references(() => categoryPhases.id, { onDelete: 'cascade' }),
  actionKey: varchar('action_key', { length: 40 }).notNull(),
  required: int('required', { unsigned: true }).notNull().default(0),
  allowedRoles: json('allowed_roles').$type<ActionRole[]>().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.phaseId, table.actionKey] }),
}));

export const phaseActionsRelations = relations(phaseActions, ({ one }) => ({
  phase: one(categoryPhases, { fields: [phaseActions.phaseId], references: [categoryPhases.id] }),
}));

// Anggota dan admin per Divisi Layanan. PM = admin semua divisi (di kode, tanpa baris).
export const userLayanan = mysqlTable('user_layanan', {
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  categoryId: varchar('category_id', { length: 50 }).notNull().references(() => categories.id, { onDelete: 'cascade' }),
  isAdmin: int('is_admin', { unsigned: true }).notNull().default(0),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.categoryId] }),
  idxCategory: index('idx_user_layanan_category').on(table.categoryId),
}));

export const userLayananRelations = relations(userLayanan, ({ one }) => ({
  user: one(users, { fields: [userLayanan.userId], references: [users.id] }),
  category: one(categories, { fields: [userLayanan.categoryId], references: [categories.id] }),
}));

// ── Master opsi dropdown. category_id NULL = berlaku semua layanan; terisi = khusus layanan itu dan menimpa opsi
// umum untuk grup yang sama. NULL tidak bentrok di unique MariaDB, jadi duplikat opsi umum dicegah di service
// (server/services/option-master.ts). is_locked = nilai yang dirujuk kode: tidak bisa dihapus/diganti value-nya. ──
export const optionMaster = mysqlTable('option_master', {
  id: varchar('id', { length: 50 }).primaryKey(),
  groupKey: varchar('group_key', { length: 40 }).notNull(),
  value: varchar('value', { length: 50 }).notNull(),
  label: varchar('label', { length: 100 }).notNull(),
  sortOrder: int('sort_order').notNull().default(0),
  isActive: tinyint('is_active').notNull().default(1),
  isLocked: tinyint('is_locked').notNull().default(0),
  categoryId: varchar('category_id', { length: 50 }).references(() => categories.id, { onDelete: 'cascade' }),
}, (table) => ({
  uqScopeValue: unique('uq_option_master_scope_value').on(table.groupKey, table.categoryId, table.value),
  idxGroup: index('idx_option_master_group').on(table.groupKey),
}));

export const projectKendala = mysqlTable('project_kendala', {
  id: varchar('id', { length: 50 }).primaryKey(),
  categoryId: varchar('category_id', { length: 50 }).notNull().references(() => categories.id),
  name: varchar('name', { length: 255 }).notNull(),
}, (table) => ({
  idxCategory: index('idx_project_kendala_category').on(table.categoryId),
}));

export const projectKendalaRelations = relations(projectKendala, ({ one, many }) => ({
  category: one(categories, {
    fields: [projectKendala.categoryId],
    references: [categories.id],
  }),
  submodules: many(submodules),
}));

// ── Vendors ──
export const vendors = mysqlTable('vendors', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull().unique(),
  contactName: varchar('contact_name', { length: 255 }),
  email: varchar('email', { length: 255 }),
  phone: varchar('phone', { length: 50 }),
  address: text('address'),
});

export const vendorsRelations = relations(vendors, ({ many }) => ({
  tickets: many(tickets),
}));

// ── Notifications ──
export const notifications = mysqlTable('notifications', {
  id: varchar('id', { length: 50 }).primaryKey(),
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  ticketId: varchar('ticket_id', { length: 50 }).references(() => tickets.id),
  type: varchar('type', { length: 50 }).notNull(), // 'NEW_TICKET', 'ASSIGNED', 'COMMENT', 'SLA_WARNING'
  title: varchar('title', { length: 255 }).notNull(),
  message: text('message').notNull(),
  isRead: int('is_read', { unsigned: true }).default(0),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxUser: index('idx_notif_user').on(table.userId),
  idxRead: index('idx_notif_read').on(table.isRead),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
  ticket: one(tickets, { fields: [notifications.ticketId], references: [tickets.id] }),
}));

// ── Sub Modules (child of Project/Kendala) ──
export const submodules = mysqlTable('submodules', {
  id: varchar('id', { length: 50 }).primaryKey(),
  projectKendalaId: varchar('project_kendala_id', { length: 50 }).notNull().references(() => projectKendala.id),
  name: varchar('name', { length: 255 }).notNull(),
}, (table) => ({
  idxProjectKendala: index('idx_submodule_project_kendala').on(table.projectKendalaId),
}));

export const submodulesRelations = relations(submodules, ({ one }) => ({
  projectKendala: one(projectKendala, {
    fields: [submodules.projectKendalaId],
    references: [projectKendala.id],
  }),
}));

// ── Tickets ──
export const tickets = mysqlTable('tickets', {
  id: varchar('id', { length: 50 }).primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  projectKendala: varchar('project_kendala', { length: 100 }),
  submodule: varchar('submodule', { length: 100 }),
  location: varchar('location', { length: 500 }).notNull(),
  priority: varchar('priority', { length: 50 }).notNull(),

  // Divisi Layanan dan fase dinamis (nullable selama kode lama belum mengisinya).
  categoryId: varchar('category_id', { length: 50 }).references(() => categories.id),
  phaseId: varchar('phase_id', { length: 50 }).references(() => categoryPhases.id),
  outcome: varchar('outcome', { length: 20 }), // Selesai | Ditutup | Dialihkan; hanya terisi di fase final
  // Tiket tamu (tanpa login): identitas ditulis pelapor, token pelacakan disimpan sebagai hash.
  guestName: varchar('guest_name', { length: 255 }),
  guestContact: varchar('guest_contact', { length: 255 }),
  trackTokenHash: varchar('track_token_hash', { length: 64 }),

  // Creator
  createdBy: varchar('created_by', { length: 50 }).notNull().references(() => users.id),
  createdByDept: varchar('created_by_dept', { length: 255 }).notNull(),
  createdByAdminId: varchar('created_by_admin_id', { length: 50 }),

  // Requester
  requestedBy: varchar('requested_by', { length: 50 }).notNull().references(() => users.id),
  requestedByDept: varchar('requested_by_dept', { length: 255 }).notNull(),

  // Assignee (main worker)
  assignedTo: varchar('assigned_to', { length: 50 }).references(() => users.id),

  // Delegation
  delegationType: varchar('delegation_type', { length: 50 }),
  vendorId: varchar('vendor_id', { length: 50 }),
  vendorName: varchar('vendor_name', { length: 255 }),
  technicianId: varchar('technician_id', { length: 50 }),
  technicianName: varchar('technician_name', { length: 255 }),
  referenceNo: varchar('reference_no', { length: 100 }),
  delegationNotes: text('delegation_notes'),
  delegatedAt: timestamp('delegated_at', { mode: 'string' }),
  returnedAt: timestamp('returned_at', { mode: 'string' }),
  returnedNotes: text('returned_notes'),

  // "Duplikat dari": tiket induk yang sama dengan tiket ini.
  referencedTicketId: varchar('referenced_ticket_id', { length: 50 }),

  // Siklus: bertambah 1 setiap tiket SELESAI dibuka ulang.
  reopenCount: int('reopen_count', { unsigned: true }).notNull().default(0),

  // Dokumentasi solusi (diisi saat tiket diselesaikan). solutionType: SEMENTARA | PERMANEN.
  resolutionSummary: text('resolution_summary'),
  solutionType: varchar('solution_type', { length: 20 }),
  odooTaskUrl: varchar('odoo_task_url', { length: 500 }),
  techDebtUrl: varchar('tech_debt_url', { length: 500 }),

  // Formulir pemohon (PIC unit)
  unit: varchar('unit', { length: 20 }),
  expectedBehavior: text('expected_behavior'),
  sinceAt: timestamp('since_at', { mode: 'string' }),
  affectedScope: varchar('affected_scope', { length: 30 }), // SATU_PENGGUNA | SATU_UNIT | SEMUA_PENGGUNA
  workStatus: varchar('work_status', { length: 30 }), // BERHENTI_TOTAL | TERGANGGU | DAPAT_MENUNGGU | BELUM_TAHU
  workaround: text('workaround'),
  isEvent: int('is_event', { unsigned: true }).notNull().default(0),
  evidenceSteps: text('evidence_steps'),
  channel: varchar('channel', { length: 20 }).notNull().default('FORM'), // FORM | PERCAKAPAN | INTERNAL
  contact: varchar('contact', { length: 255 }), // kontak yang dapat dihubungi (Tally: "Kontak yang dapat dihubungi")
  contactEmail: varchar('contact_email', { length: 255 }),
  // Pengadaan: nilai dari master opsi REQUEST_KIND dan REQUEST_NATURE.
  requestKind: varchar('request_kind', { length: 50 }),
  requestNature: varchar('request_nature', { length: 50 }),
  // Kode referensi dari sistem luar (mis. kode form, ID gap dokumentasi). Bisa dicari dan difilter.
  externalRef: varchar('external_ref', { length: 100 }),

  // Triase (PM)
  ticketType: varchar('ticket_type', { length: 30 }),
  impact: varchar('impact', { length: 20 }), // LUAS | SEDANG | TERBATAS
  urgency: varchar('urgency', { length: 20 }), // TINGGI | SEDANG | RENDAH
  changeReason: text('change_reason'),
  catalogItem: varchar('catalog_item', { length: 10 }),
  dataApprovalNote: text('data_approval_note'),
  transferTarget: varchar('transfer_target', { length: 40 }),
  dutyConfirmedBy: varchar('duty_confirmed_by', { length: 255 }), // nama Duty Engineer
  dutyConfirmedAt: timestamp('duty_confirmed_at', { mode: 'string' }),
  dataComplete: varchar('data_complete', { length: 20 }), // YA | TIDAK; null = belum dinilai (kolom "Lengkap saat masuk")

  // Eksekusi (Pelaksana)
  blockedBy: varchar('blocked_by', { length: 20 }), // RILIS | PIHAK_KETIGA | LAINNYA
  // Nama pemeriksa disimpan langsung, seperti dutyConfirmedBy.
  submittedBy: varchar('submitted_by', { length: 255 }),
  reviewStartedAt: timestamp('review_started_at', { mode: 'string' }),
  reviewStartedBy: varchar('review_started_by', { length: 255 }),
  verifiedAt: timestamp('verified_at', { mode: 'string' }), // lolos pengecekan pemohon, atau dilewati PM (reviewSkipped)
  verifiedBy: varchar('verified_by', { length: 255 }),
  reviewSkipped: int('review_skipped', { unsigned: true }).notNull().default(0),
  closedAt: timestamp('closed_at', { mode: 'string' }),

  // Timestamps
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  ticketNumber: varchar('ticket_number', { length: 50 }),
  issuedAt: timestamp('issued_at', { mode: 'string' }),
  acceptedAt: timestamp('accepted_at', { mode: 'string' }),
  processStartedAt: timestamp('process_started_at', { mode: 'string' }),
}, (table) => ({
  idxCreatedBy: index('idx_tickets_created_by').on(table.createdBy),
  idxAssignedTo: index('idx_tickets_assigned_to').on(table.assignedTo),
  idxCreatedAt: index('idx_tickets_created_at').on(table.createdAt),
  idxExternalRef: index('idx_tickets_external_ref').on(table.externalRef),
  idxCategoryId: index('idx_tickets_category_id').on(table.categoryId),
  idxPhaseId: index('idx_tickets_phase_id').on(table.phaseId),
}));

// ── Riwayat fase tiket: dasar hitung SLA. left_at null = fase berjalan. ──
export const ticketPhaseLog = mysqlTable('ticket_phase_log', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  phaseId: varchar('phase_id', { length: 50 }).notNull().references(() => categoryPhases.id),
  enteredAt: timestamp('entered_at', { mode: 'string' }).notNull(),
  leftAt: timestamp('left_at', { mode: 'string' }),
  by: varchar('by_user', { length: 50 }).references(() => users.id),
}, (table) => ({
  idxTicket: index('idx_ticket_phase_log_ticket').on(table.ticketId),
  idxPhase: index('idx_ticket_phase_log_phase').on(table.phaseId),
}));

export const ticketPhaseLogRelations = relations(ticketPhaseLog, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketPhaseLog.ticketId], references: [tickets.id] }),
  phase: one(categoryPhases, { fields: [ticketPhaseLog.phaseId], references: [categoryPhases.id] }),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  layanan: one(categories, { fields: [tickets.categoryId], references: [categories.id] }),
  phase: one(categoryPhases, { fields: [tickets.phaseId], references: [categoryPhases.id] }),
  phaseLog: many(ticketPhaseLog),
  creator: one(users, { fields: [tickets.createdBy], references: [users.id] }),
  requester: one(users, { fields: [tickets.requestedBy], references: [users.id] }),
  assignee: one(users, { fields: [tickets.assignedTo], references: [users.id] }),
  worklogs: many(worklogs),
  files: many(files),
  auditLogs: many(auditLogs),
  members: many(ticketMembers),
  comments: many(comments),
  internalNotes: many(internalNotes),
}));

// ── Comments (diskusi User ↔ IT, terlihat semua pihak tiket) ──
// ponytail: user_name/user_role disimpan snapshot saat tulis; bila riwayat rename
// user harus ikut berubah, resolve live lewat relasi author seperti audit_logs.
export const comments = mysqlTable('comments', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  userName: varchar('user_name', { length: 255 }).notNull(),
  userRole: varchar('user_role', { length: 50 }).notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxTicket: index('idx_comments_ticket').on(table.ticketId),
}));

export const commentsRelations = relations(comments, ({ one, many }) => ({
  ticket: one(tickets, { fields: [comments.ticketId], references: [tickets.id] }),
  author: one(users, { fields: [comments.userId], references: [users.id] }),
  fileLinks: many(commentFiles),
}));

// ── Internal Notes (khusus IT; Rule 15: tidak terlihat oleh User Non-IT) ──
export const internalNotes = mysqlTable('internal_notes', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  authorId: varchar('author_id', { length: 50 }).notNull().references(() => users.id),
  authorName: varchar('author_name', { length: 255 }).notNull(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxTicket: index('idx_internal_notes_ticket').on(table.ticketId),
}));

export const internalNotesRelations = relations(internalNotes, ({ one }) => ({
  ticket: one(tickets, { fields: [internalNotes.ticketId], references: [tickets.id] }),
  author: one(users, { fields: [internalNotes.authorId], references: [users.id] }),
}));

// ── Ticket Members (workers per ticket) ──
export const ticketMembers = mysqlTable('ticket_members', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxTicket: index('idx_tm_ticket').on(table.ticketId),
  idxUser: index('idx_tm_user').on(table.userId),
}));

export const ticketMembersRelations = relations(ticketMembers, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketMembers.ticketId], references: [tickets.id] }),
  user: one(users, { fields: [ticketMembers.userId], references: [users.id] }),
}));

// ── Worklogs ──
export const worklogs = mysqlTable('worklogs', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  stageKey: varchar('stage_key', { length: 50 }).notNull(),
  workerId: varchar('worker_id', { length: 50 }).notNull().references(() => users.id),
  date: varchar('date', { length: 10 }).notNull(),
  startAt: varchar('start_at', { length: 5 }).notNull(),
  finishAt: varchar('finish_at', { length: 5 }).notNull(),
  durationMinutes: int('duration_minutes', { unsigned: true }).default(0),
  description: text('description').notNull(),
  // 1 = ditulis saat penulisnya sedang ON DUTY (jadwal duty_schedules aktif).
  onDuty: int('on_duty', { unsigned: true }).notNull().default(0),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxTicket: index('idx_worklogs_ticket').on(table.ticketId),
  idxWorker: index('idx_worklogs_worker').on(table.workerId),
  idxDate: index('idx_worklogs_date').on(table.date),
}));

export const worklogsRelations = relations(worklogs, ({ one, many }) => ({
  ticket: one(tickets, { fields: [worklogs.ticketId], references: [tickets.id] }),
  worker: one(users, { fields: [worklogs.workerId], references: [users.id] }),
  fileLinks: many(worklogFiles),
}));

// ── Audit Logs ──
export const auditLogs = mysqlTable('audit_logs', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  action: varchar('action', { length: 255 }).notNull(),
  performedAt: timestamp('performed_at', { mode: 'string' }).notNull(),
  performedBy: varchar('performed_by', { length: 50 }).notNull().references(() => users.id),
  detail: text('detail'),
  notes: text('notes'),
  onDuty: int('on_duty', { unsigned: true }).notNull().default(0),
}, (table) => ({
  idxTicket: index('idx_audit_ticket').on(table.ticketId),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  ticket: one(tickets, { fields: [auditLogs.ticketId], references: [tickets.id] }),
  actor: one(users, { fields: [auditLogs.performedBy], references: [users.id] }),
}));

// ── Files (renamed from attachments) ──
export const files = mysqlTable('files', {
  id: varchar('id', { length: 50 }).primaryKey(),
  ticketId: varchar('ticket_id', { length: 50 }).notNull().references(() => tickets.id),
  stage: varchar('stage', { length: 50 }),
  visibility: varchar('visibility', { length: 50 }).notNull(),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  fileSize: varchar('file_size', { length: 50 }),
  filePath: varchar('file_path', { length: 500 }),
  uploadedBy: varchar('uploaded_by', { length: 50 }).notNull().references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxTicket: index('idx_files_ticket').on(table.ticketId),
}));

export const filesRelations = relations(files, ({ one, many }) => ({
  ticket: one(tickets, { fields: [files.ticketId], references: [tickets.id] }),
  uploader: one(users, { fields: [files.uploadedBy], references: [users.id] }),
  worklogLinks: many(worklogFiles),
  commentLinks: many(commentFiles),
}));

// ── Worklog Files (pivot) ──
export const worklogFiles = mysqlTable('worklog_files', {
  id: varchar('id', { length: 50 }).primaryKey(),
  worklogId: varchar('worklog_id', { length: 50 }).notNull().references(() => worklogs.id, { onDelete: 'cascade' }),
  fileId: varchar('file_id', { length: 50 }).notNull().references(() => files.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxWorklog: index('idx_worklog_files_worklog').on(table.worklogId),
  idxFile: index('idx_worklog_files_file').on(table.fileId),
}));

export const worklogFilesRelations = relations(worklogFiles, ({ one }) => ({
  worklog: one(worklogs, { fields: [worklogFiles.worklogId], references: [worklogs.id] }),
  file: one(files, { fields: [worklogFiles.fileId], references: [files.id] }),
}));

// ── Comment Files (pivot) ──
export const commentFiles = mysqlTable('comment_files', {
  id: varchar('id', { length: 50 }).primaryKey(),
  commentId: varchar('comment_id', { length: 50 }).notNull().references(() => comments.id, { onDelete: 'cascade' }),
  fileId: varchar('file_id', { length: 50 }).notNull().references(() => files.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxComment: index('idx_comment_files_comment').on(table.commentId),
  idxFile: index('idx_comment_files_file').on(table.fileId),
}));

export const commentFilesRelations = relations(commentFiles, ({ one }) => ({
  comment: one(comments, { fields: [commentFiles.commentId], references: [comments.id] }),
  file: one(files, { fields: [commentFiles.fileId], references: [files.id] }),
}));

// ── MCP: token API per user (hanya hash SHA-256 yang disimpan) ──
export const mcpTokens = mysqlTable('mcp_tokens', {
  id: varchar('id', { length: 50 }).primaryKey(),
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  name: varchar('name', { length: 100 }).notNull(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  // Token terenkripsi (AES-256-GCM) agar pemilik bisa melihatnya lagi; null untuk token lama.
  tokenEnc: text('token_enc'),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  lastUsedAt: timestamp('last_used_at', { mode: 'string' }),
  revokedAt: timestamp('revoked_at', { mode: 'string' }),
}, (table) => ({
  idxUser: index('idx_mcp_tokens_user').on(table.userId),
}));

// ── MCP: idempotensi aksi tulis (unik per user + key) ──
export const mcpIdempotency = mysqlTable('mcp_idempotency', {
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  idemKey: varchar('idem_key', { length: 100 }).notNull(),
  tool: varchar('tool', { length: 100 }).notNull(),
  resultJson: text('result_json'),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.idemKey] }),
}));

// ── User Preferences ──
export const userPreferences = mysqlTable('user_preferences', {
  userId: varchar('user_id', { length: 50 }).primaryKey().references(() => users.id),
  darkMode: int('dark_mode', { unsigned: true }).default(0),
});

export const userPreferencesRelations = relations(userPreferences, ({ one }) => ({
  user: one(users, { fields: [userPreferences.userId], references: [users.id] }),
}));

// ── Company Settings (profile + theme) ──
export const companySettings = mysqlTable('company_settings', {
  id: varchar('id', { length: 50 }).primaryKey(),
  companyName: varchar('company_name', { length: 255 }).notNull().default('Percetakan Integral Offset'),
  logoUrl: text('logo_url'),

  // Theme — brand colors
  primaryColor: varchar('primary_color', { length: 7 }).default('#026bb1'),
  primaryHoverColor: varchar('primary_hover_color', { length: 7 }).default('#025790'),
  primaryActiveColor: varchar('primary_active_color', { length: 7 }).default('#014674'),
  primaryMutedColor: varchar('primary_muted_color', { length: 7 }).default('#e6f1f8'),
  primaryForegroundColor: varchar('primary_foreground_color', { length: 7 }).default('#ffffff'),
  secondaryColor: varchar('secondary_color', { length: 7 }).default('#475569'),
  secondaryHoverColor: varchar('secondary_hover_color', { length: 7 }).default('#334155'),
  secondaryForegroundColor: varchar('secondary_foreground_color', { length: 7 }).default('#ffffff'),
  accentColor: varchar('accent_color', { length: 7 }).default('#0ea5e9'),
  accentForegroundColor: varchar('accent_foreground_color', { length: 7 }).default('#ffffff'),

  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull(),
});

// ── RBAC dinamis: peran, klaim (permission), dan menu disimpan di DB, diatur SYSTEM_ADMIN ──
// users.role menyimpan roles.id. SYSTEM_ADMIN superuser di kode (selalu lolos semua klaim).
export const roles = mysqlTable('roles', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  description: varchar('description', { length: 255 }),
  isSystem: int('is_system', { unsigned: true }).notNull().default(0),
});

// Katalog klaim: menu.<id> membuka menu, sisanya izin aksi. Kuncinya dirujuk kode (utils/permissions.ts).
export const permissions = mysqlTable('permissions', {
  key: varchar('key', { length: 60 }).primaryKey(),
  label: varchar('label', { length: 150 }).notNull(),
  groupName: varchar('group_name', { length: 50 }).notNull(),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
});

export const rolePermissions = mysqlTable('role_permissions', {
  roleId: varchar('role_id', { length: 50 }).notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionKey: varchar('permission_key', { length: 60 }).notNull().references(() => permissions.key, { onDelete: 'cascade' }),
}, (table) => ({
  pk: primaryKey({ columns: [table.roleId, table.permissionKey] }),
}));

// Daftar menu sidebar. id = kunci tab di pages/index.vue; klaim pembukanya selalu `menu.<id>`.
export const menus = mysqlTable('menus', {
  id: varchar('id', { length: 50 }).primaryKey(),
  label: varchar('label', { length: 100 }).notNull(),
  icon: varchar('icon', { length: 50 }).notNull(),
  section: varchar('section', { length: 100 }).notNull(),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
  isActive: int('is_active', { unsigned: true }).notNull().default(1),
});

// ── Jadwal shift Duty Engineer. Semua waktu disimpan UTC (datetime tanpa konversi zona). ──
// Selama jadwal aktif (start_at <= sekarang < end_at, status bukan CANCELLED) pemilik jadwal mendapat klaim
// peran DUTY_ENGINEER di atas klaim perannya sendiri. Tanpa cron: dievaluasi tiap request (server/services/duty.ts).
export const dutySchedules = mysqlTable('duty_schedules', {
  id: varchar('id', { length: 50 }).primaryKey(),
  userId: varchar('user_id', { length: 50 }).notNull().references(() => users.id),
  startAt: datetime('start_at', { mode: 'string' }).notNull(),
  endAt: datetime('end_at', { mode: 'string' }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('SCHEDULED'), // SCHEDULED | ACTIVE | COMPLETED | CANCELLED
  notes: text('notes'),
  createdBy: varchar('created_by', { length: 50 }).notNull().references(() => users.id),
  createdAt: datetime('created_at', { mode: 'string' }).notNull(),
  updatedAt: datetime('updated_at', { mode: 'string' }).notNull(),
}, (table) => ({
  idxUserWindow: index('idx_duty_user_window').on(table.userId, table.startAt, table.endAt),
}));

// ── Master triase: Dampak, Urgensi, Prioritas (P1-P4) dan matriks Dampak x Urgensi -> Prioritas. ──
// tickets.impact / tickets.urgency menyimpan id master (tanpa FK agar nilai lama tetap terbaca bila master diubah);
// penghapusan master yang masih dipakai tiket ditolak oleh server/services/triage-master.ts.
export const impacts = mysqlTable('impacts', {
  id: varchar('id', { length: 20 }).primaryKey(),
  label: varchar('label', { length: 100 }).notNull(),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
  isActive: int('is_active', { unsigned: true }).notNull().default(1),
});

export const urgencies = mysqlTable('urgencies', {
  id: varchar('id', { length: 20 }).primaryKey(),
  label: varchar('label', { length: 100 }).notNull(),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
  isActive: int('is_active', { unsigned: true }).notNull().default(1),
});

// P1-P4 tetap empat level (dipetakan ke CRITICAL/HIGH/MEDIUM/LOW demi SLA kategori); label dan deskripsi dapat diubah.
export const priorityLevels = mysqlTable('priority_levels', {
  id: varchar('id', { length: 10 }).primaryKey(),
  label: varchar('label', { length: 100 }).notNull(),
  description: varchar('description', { length: 255 }),
  sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
});

export const priorityMatrix = mysqlTable('priority_matrix', {
  impactId: varchar('impact_id', { length: 20 }).notNull(),
  urgencyId: varchar('urgency_id', { length: 20 }).notNull(),
  priorityId: varchar('priority_id', { length: 10 }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.impactId, table.urgencyId] }),
}));

// ── Master SLA (sheet "SLA Configuration"): target per prioritas + parameter jam kerja. ──
// priority_id: P1-P4 untuk Insiden, DEFAULT untuk tiket yang belum ditriase. coverage: ALWAYS (24/7) | BUSINESS (jam kerja).
// Satu set target per Divisi Layanan.
export const slaTargets = mysqlTable('sla_targets', {
  categoryId: varchar('category_id', { length: 50 }).notNull().references(() => categories.id, { onDelete: 'cascade' }),
  priorityId: varchar('priority_id', { length: 10 }).notNull(),
  responseHours: double('response_hours').notNull(),
  resolutionHours: double('resolution_hours').notNull(),
  coverage: varchar('coverage', { length: 10 }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.categoryId, table.priorityId] }),
}));

export const slaSettings = mysqlTable('sla_settings', {
  key: varchar('key', { length: 40 }).primaryKey(),
  value: double('value').notNull(),
});
