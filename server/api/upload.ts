import { z } from 'zod';
import { successResponse } from '~/server/utils/response';
import { getCurrentUser } from '~/server/utils/user-context';
import { parseMultipart, cleanupTempFiles, readUploads } from '~/server/utils/upload';
import { addAttachments } from '~/server/services/ticketing/attachments';
import { newId, parse, storeFile, toActor, VISIBILITIES, withFileCleanup } from '~/server/services/ticketing/common';

const Schema = z.object({
  ticketId: z.string().trim().min(1).max(100).optional(),
  stage: z.string().trim().min(1).max(100).optional(),
  visibility: z.enum(VISIBILITIES).default('USER_VISIBLE'),
});

export default defineEventHandler(async (event) => {
  const user = getCurrentUser(event);
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
  const { fields, files } = await parseMultipart(event.node.req, process.env.UPLOAD_DIR || './server/uploads');

  try {
    const v = parse(Schema, fields);
    if (!files.length) throw createError({ statusCode: 400, statusMessage: 'No file uploaded' });
    const uploads = await readUploads(files, v.visibility);
    if (v.ticketId) {
      const { attachments } = await addAttachments(toActor(user), { ...v, ticketId: v.ticketId, files: uploads }, undefined, true);
      return successResponse(attachments.map(a => ({ ...a, file_url: a.file_path })));
    }

    // ponytail: draft batal tetap tersimpan; tambahkan retensi saat pembersihan draft dijadwalkan.
    return await withFileCleanup(async track => {
      const results = [];
      for (const file of uploads) {
        const stored = await storeFile(track, `drafts-${user.id}`, file);
        results.push({ id: newId('ATT'), file_name: stored.fileName, file_size: stored.fileSize, file_url: stored.url, stage: v.stage ?? 'Baru', visibility: v.visibility });
      }
      return successResponse(results);
    });
  } finally {
    await cleanupTempFiles(files);
  }
});
