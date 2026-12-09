import { z } from 'zod';

export const LoginSchema = z.object({
  email: z.string().email('Email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});

const SINCE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/;

export const CreateTicketSchema = z.object({
  title: z.string().trim().min(1, 'Judul wajib diisi').max(120, 'Judul maksimal 120 karakter'),
  contact: z.string().trim().max(255).regex(/^[0-9+ -]+$/, 'Telepon hanya boleh berisi angka, +, spasi, atau -')
    .refine(v => { const digits = v.replace(/\D/g, '').length; return digits >= 8 && digits <= 20; }, 'Telepon wajib 8-20 digit'),
  contact_email: z.string().trim().max(255).email('Email tidak valid').or(z.literal('')).nullish(),
  description: z.string().trim().min(1, 'Yang terjadi wajib diisi'),
  expected_behavior: z.string().trim().optional(),
  category_id: z.string().trim().min(1, 'Divisi Layanan wajib dipilih').max(50),
  category: z.never({ message: 'category tidak diterima; gunakan category_id' }).optional(),
  project_kendala: z.string().max(100).optional(),
  submodule: z.string().max(500).nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  unit: z.string().max(20).optional(),
  since_at: z.string().regex(SINCE, 'Sejak kapan: format tanggal dan jam tidak valid').optional(),
  affected_scope: z.string().max(30).optional(),
  work_status: z.string().max(30).optional(),
  request_kind: z.string().max(50).optional(),
  request_nature: z.string().max(50).optional(),
  workaround: z.string().trim().max(2000).nullable().optional(),
  is_event: z.boolean().optional(),
  evidence_steps: z.string().trim().max(20000).nullable().optional(),
  channel: z.string().max(20).optional(),
  external_ref: z.string().trim().max(100, 'Kode referensi maksimal 100 karakter').nullish(),
  shouldIssue: z.boolean().optional(),
  behalfUserId: z.string().nullable().optional(),
  requestedByName: z.string().optional(),
  requestedByDept: z.string().optional(),
  attachmentCount: z.number().int().min(0).optional(),
});

export const UpdateTicketSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  category: z.never({ message: 'Divisi Layanan tiket tidak dapat diubah' }).optional(),
  category_id: z.never({ message: 'Divisi Layanan tiket tidak dapat diubah' }).optional(),
  project_kendala: z.string().optional(),
  submodule: z.string().max(500).nullable().optional(),
  location: z.string().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
});

export const AssigneeSchema = z.object({
  userId: z.string().min(1),
  userName: z.string().optional(),
});

export const CompleteStageSchema = z.object({
  action: z.enum(['NEXT_PHASE', 'FINISH', 'REOPEN', 'DELEGATE', 'RETURN_DELEGATION']).default('NEXT_PHASE'),
  notes: z.string().optional(),
  attachment: z.object({
    file_name: z.string().optional(),
    file_size: z.string().optional(),
    stage: z.string().optional(),
    visibility: z.string().optional(),
  }).optional(),
  delegation: z.object({
    type: z.enum(['DELEGASI_VENDOR', 'DELEGASI_TEKNISI']),
    vendor_id: z.string().optional(),
    vendor_name: z.string().optional(),
    technician_id: z.string().optional(),
    technician_name: z.string().optional(),
    reference_no: z.string().optional(),
    notes: z.string().optional(),
  }).optional(),
});

export const WorklogSchema = z.object({
  stageKey: z.string().min(1),
  description: z.string().min(1, 'Deskripsi wajib diisi'),
  attachment: z.object({
    file_name: z.string(),
    file_size: z.string(),
    stage: z.string(),
    visibility: z.string(),
  }).optional(),
});

export const CustomWorklogSchema = z.object({
  date: z.string().min(1),
  start_at: z.string().min(1),
  finish_at: z.string().min(1),
  duration_minutes: z.number().min(0),
  description: z.string().min(1),
  stageKey: z.string().min(1).max(50),
  worker_id: z.string().optional(),
  worker_name: z.string().optional(),
});

export const CommentSchema = z.object({
  message: z.string().trim().min(1, 'Pesan wajib diisi').max(20000, 'Pesan terlalu panjang'),
});

export const NoteSchema = z.object({
  note: z.string().trim().min(1, 'Catatan wajib diisi').max(20000, 'Catatan maksimal 20000 karakter'),
});

export const PreferencesSchema = z.object({
  darkMode: z.boolean(),
});

export function validate<T>(schema: z.ZodSchema<T>, data: unknown): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const errorMsg = result.error.issues.map(i => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join('; ');
  return { success: false, error: errorMsg };
}
