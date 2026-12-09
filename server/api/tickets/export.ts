import { requireAuth } from '~/server/utils/authorize';
import { setHeader } from 'h3';
import { getTicketsWithRelations } from '~/server/utils/tickets';

export default defineEventHandler(async (event) => {
  await requireAuth(event);

  // Tanpa relasi `with` Drizzle: query LATERAL-nya ditolak MariaDB 10.x.
  const list = (await getTicketsWithRelations()).sort((a, b) => b.created_at.localeCompare(a.created_at));

  const headers = [
    'ID', 'Nomor Tiket', 'Judul', 'Status', 'Prioritas', 'Kategori',
    'Pemohon', 'Departemen', 'Ditugaskan Ke', 'Dibuat Pada', 'Selesai Pada',
  ];

  const rows = list.map(t => [
    t.id,
    t.ticket_number || '',
    (t.title || '').replace(/"/g, '""'),
    t.status_label,
    t.priority,
    t.category,
    t.requestedByName || '',
    t.requestedByDept,
    t.assignedToName || '',
    t.created_at,
    t.completed_at || '',
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(r => r.map(v => `"${v}"`).join(',')),
  ].join('\n');

  setHeader(event, 'Content-Type', 'text/csv');
  setHeader(event, 'Content-Disposition', `attachment; filename="tickets-export-${Date.now()}.csv"`);

  return csvContent;
});
