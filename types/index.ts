// ID peran dinamis (tabel roles). Bawaan: USER_NON_IT, IT_WORKER, PM, DUTY_ENGINEER, SYSTEM_ADMIN.
export type UserRole = string;

export type TicketAction = 'NEXT_PHASE' | 'FINISH' | 'REOPEN' | 'DELEGATE' | 'RETURN_DELEGATION';
export type TicketState = 'AWAL' | 'BERJALAN' | 'AKHIR';
export interface CategoryPhase { id: string; name: string; sort_order: number; is_initial: boolean; is_final: boolean; pauses_sla: boolean; is_active?: boolean; actions: { key: ActionKey; roles: ActionRole[]; required: boolean }[] }
export type CategoryPhaseDraft = Omit<CategoryPhase, 'id' | 'sort_order'> & { id?: string };
export interface LayananMember { user_id: string; is_admin: boolean }
export type TicketAllowedActions = Awaited<ReturnType<typeof import('../server/services/ticketing/permissions').getAllowedActions>>;

export interface TicketActionOptions {
  notes?: string;
  files?: PendingAttachment[];
  delegation?: Record<string, unknown>;
  solution?: Record<string, unknown>;
}

export interface TicketPhase {
  id: string;
  name: string;
  is_initial: boolean;
  is_final: boolean;
  pauses_sla: boolean;
}

export interface TicketPhaseLog {
  phase_id: string;
  phase_name: string;
  entered_at: string;
  left_at: string | null;
}

export type DelegationType = 'DELEGASI_VENDOR' | 'DELEGASI_TEKNISI';

export type AttachmentStage = string;

export type AttachmentVisibility = 'USER_VISIBLE' | 'INTERNAL_ONLY';

export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  companyId?: string | null;
  divisionId?: string | null;
  companyName?: string | null;
  divisionName?: string | null;
  avatarUrl?: string;
  unit?: string | null;
  isPic?: boolean;
}

export interface CompanyItem {
  id: string;
  name: string;
}

export interface DivisionItem {
  id: string;
  company_id: string;
  name: string;
}

export interface FileRecord {
  id: string;
  ticket_id: string;
  file_name: string;
  file_size?: string | null;
  file_path?: string | null;
  uploaded_by: string;
  uploaded_at: string;
  visibility: AttachmentVisibility;
  stage?: string | null;
}

export interface Attachment {
  id: string;
  stage: AttachmentStage;
  visibility: AttachmentVisibility;
  file_name: string;
  file_size?: string;
  file_path?: string | null;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: string;
}

export interface Worklog {
  id: string;
  stageKey?: string;
  worker_id: string;
  worker_name: string;
  date: string;
  start_at: string;
  finish_at: string;
  duration_minutes: number;
  description: string;
  on_duty?: boolean;
  created_at: string;
  files?: FileRecord[];
}

export interface DelegationInfo {
  type: DelegationType;
  vendor_id?: string;
  vendor_name?: string;
  technician_id?: string;
  technician_name?: string;
  reference_no?: string;
  notes?: string;
  delegated_at: string;
  returned_at?: string;
  returned_notes?: string;
}

export interface AuditLog {
  id: string;
  ticket_id?: string;
  action: string;
  performed_at: string;
  performed_by: string;
  performed_by_name: string;
  detail?: string;
  notes?: string;
  on_duty?: boolean;
}

export interface TicketComment {
  id: string;
  ticket_id: string;
  user_id: string;
  user_name: string;
  user_role: UserRole;
  message: string;
  created_at: string;
  files?: FileRecord[];
}

export interface TicketInternalNote {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name: string;
  note: string;
  created_at: string;
}

export interface Ticket {
  id: string;
  title: string;
  description: string;
  category: string;
  category_id?: string | null;
  project_kendala: string;
  submodule?: string | null;
  location: string;
  priority: TicketPriority;
  phase: TicketPhase | null;
  outcome: 'Selesai' | 'Ditutup' | 'Dialihkan' | null;
  phase_log: TicketPhaseLog[];
  delegated: boolean;

  created_by: string;
  created_by_name: string;
  created_by_dept: string;
  created_by_company?: string;
  created_by_division?: string;
  created_by_admin_id?: string | null;
  created_by_admin_name?: string | null;

  requestedBy: string;
  requestedByName: string;
  requestedByDept: string;
  requested_by_company?: string;
  requested_by_division?: string;

  assignedTo?: string | null;
  assignedToName?: string | null;

  members: { id: string; user_id: string; user_name: string; created_at: string }[];

  delegation?: DelegationInfo | null;

  referenced_ticket_id?: string | null;
  reopen_count?: number;
  solution_type?: string | null;
  resolution_summary?: string | null;
  odoo_task_url?: string | null;
  tech_debt_url?: string | null;
  acknowledged_at?: string | null;
  accepted_at?: string | null;

  unit?: string | null;
  expected_behavior?: string | null;
  since_at?: string | null;
  affected_scope?: string | null;
  work_status?: string | null;
  workaround?: string | null;
  is_event?: boolean;
  evidence_steps?: string | null;
  channel?: string;
  contact?: string | null;
  contact_email?: string | null;
  request_kind?: string | null;
  request_nature?: string | null;
  external_ref?: string | null;
  data_complete?: 'YA' | 'TIDAK' | null;
  ticket_type?: string | null;
  impact?: string | null;
  urgency?: string | null;
  p_level?: 'P1' | 'P2' | 'P3' | 'P4' | null;
  change_reason?: string | null;
  catalog_item?: string | null;
  data_approval_note?: string | null;
  transfer_target?: string | null;
  duty_confirmed_by?: string | null;
  duty_confirmed_at?: string | null;
  waiting_started_at?: string | null;
  submitted_by?: string | null;
  review_started_at?: string | null;
  review_started_by?: string | null;
  verified_at?: string | null;
  verified_by?: string | null;
  review_skipped?: boolean;
  blocked_by?: string | null;
  closed_at?: string | null;
  status_label?: string;
  status_phase?: string;
  status_outcome?: 'Selesai' | 'Ditutup' | 'Dialihkan' | null;

  attachments: Attachment[];
  worklogs: Worklog[];
  audit_logs: AuditLog[];
  sla?: TicketSla | null;

  created_at: string;
  ticket_number?: string;
  issued_at?: string | null;
  process_started_at?: string | null;
  completed_at?: string | null;
}

export type SlaStatus = 'MET' | 'BREACHED' | 'AT_RISK' | 'ON_TRACK';
export interface TicketSla {
  key: string;
  coverage: 'ALWAYS' | 'BUSINESS';
  target_response_hours: number;
  target_resolution_hours: number;
  elapsed_response_hours: number;
  elapsed_resolution_hours: number;
  response_done: boolean;
  resolution_done: boolean;
  response_status: SlaStatus;
  resolution_status: SlaStatus;
}
export interface SlaMaster {
  targets: { priority_id: string; response_hours: number; resolution_hours: number; coverage: 'ALWAYS' | 'BUSINESS' }[];
  settings: { work_hours_per_day: number; work_day_start: number; at_risk_threshold: number };
}

export interface TriageMasterItem { id: string; label: string; is_active: boolean }
export interface TriageMaster {
  impacts: TriageMasterItem[];
  urgencies: TriageMasterItem[];
  priorities: { id: string; label: string; description: string | null }[];
  matrix: Record<string, Record<string, string>>;
}

export interface CategoryItem {
  phases?: CategoryPhase[];
  id: string;
  name: string;
  code?: string | null;
  prefix?: string | null;
  item_label?: string | null;
  require_location?: boolean;
  allow_guest?: boolean;
  is_active?: boolean;
  sort_order?: number;
}

export interface PendingAttachment {
  file: File;
  preview?: string;
}

export interface ProjectKendalaItem {
  id: string;
  category_id: string;
  name: string;
}

export interface SubmoduleItem {
  id: string;
  project_kendala_id: string;
  name: string;
}

export interface IncomingTicket {
  id: string;
  title: string;
  phase: TicketPhase | null;
  outcome: Ticket['outcome'];
  status_label?: string;
  priority: TicketPriority;
  category: string;
  requestedByName: string;
  requestedByDept: string;
  requested_by_company?: string;
  requested_by_division?: string;
  created_at: string;
}

export interface McpTokenItem {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  can_reveal: boolean;
}

// ── Divisi Layanan: katalog aksi fase dan preset seed (nilai: utils/phaseSpec.ts) ──
export type ActionKey =
  | 'ACKNOWLEDGE' | 'TRIAGE_FORM' | 'DUTY_CONFIRM' | 'CLAIM' | 'ASSIGN' | 'ACCEPT'
  | 'EXECUTION_FORM' | 'DELEGATE' | 'SEND_TO_REQUESTER' | 'REQUESTER_REVIEW' | 'FINISH' | 'REOPEN' | 'TRANSFER';
// ADMIN = PM atau admin divisi tiket; MEMBER = anggota/worker; REQUESTER = pemohon tiket.
export type ActionRole = 'ADMIN' | 'MEMBER' | 'REQUESTER';
export interface PhaseActionSpec { key: ActionKey; roles: ActionRole[]; required?: boolean }
export interface PhaseSpec {
  name: string;
  isInitial?: boolean;
  isFinal?: boolean;
  pausesSla?: boolean;
  actions: PhaseActionSpec[];
}
export interface LayananPreset {
  id: string;
  name: string;
  code: string;
  prefix: string;
  itemLabel: string;
  requireLocation: boolean;
  allowGuest: boolean;
  sortOrder: number;
  phases: PhaseSpec[];
}

// Mesin fase (server/services/phases.ts)
export interface PhaseAction { key: ActionKey; roles: ActionRole[]; required: boolean }
export interface PhaseDef {
  id: string;
  categoryId: string;
  name: string;
  sortOrder: number;
  isInitial: boolean;
  isFinal: boolean;
  pausesSla: boolean;
  isActive: boolean;
  actions: PhaseAction[];
}
// Bagian tiket yang dibaca mesin fase.
export interface PhaseTicketRef {
  id: string;
  categoryId: string | null;
  phaseId: string | null;
  requestedBy: string;
  ticketType?: string | null;
}

// Master opsi dropdown
export type OptionGroupKey =
  | 'UNIT' | 'CHANNEL' | 'AFFECTED_SCOPE' | 'WORK_STATUS' | 'TICKET_TYPE' | 'CATALOG_ITEM'
  | 'TRANSFER_TARGET' | 'BLOCKED_BY' | 'SOLUTION_TYPE' | 'REQUEST_KIND' | 'REQUEST_NATURE';
export interface OptionItem { value: string; label: string; is_active: boolean; is_locked: boolean }
export type OptionMap = Record<string, OptionItem[]>;
export interface OptionEditorData { options: OptionMap; overrides: OptionGroupKey[] }
export type WorkOwnershipFilter = 'ALL' | 'MINE';
export interface GuestTicketCard {
  number: string;
  title: string;
  created_at: string;
  track_url: string;
}

export interface GuestTicketStatus {
  number: string;
  title: string;
  layanan: string;
  phase: { name: string; is_final: boolean };
  outcome: string | null;
  created_at: string;
  phase_log: { name: string; entered_at: string; left_at: string | null }[];
}

export interface GuestFormMaster {
  divisions: { id: string; name: string }[];
  categories: {
    id: string;
    name: string;
    code: string | null;
    item_label: string | null;
    require_location: boolean;
    profile: { isProcurement: boolean; requiresExpectedBehavior: boolean; requiresIncidentFields: boolean };
    options: Record<string, { value: string; label: string }[]>;
    applications: { name: string; modules: string[] }[];
  }[];
}

