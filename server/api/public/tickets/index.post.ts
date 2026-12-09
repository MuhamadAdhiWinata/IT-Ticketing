import { createError, defineEventHandler, getHeader, readBody } from 'h3';
import { resolve } from 'node:path';
import { rm } from 'node:fs/promises';
import { createGuestTicket } from '~/server/services/guest-tickets';
import { publicRateLimit } from '~/server/utils/public-rate-limit';
import { cleanupTempFiles, parseMultipart, readUploads } from '~/server/utils/upload';

export default defineEventHandler(async event => {
  publicRateLimit(event);
  if (getHeader(event, 'content-type')?.startsWith('multipart/form-data')) {
    const { fields, files, tempDirectory } = await parseMultipart(event.node.req, resolve(process.env.UPLOAD_DIR || './server/uploads'), 3)
      .catch(() => { throw createError({ statusCode: 400, statusMessage: 'Lampiran tidak valid. Maksimal 3 berkas, masing-masing 50 MB.' }); });
    try {
      return await createGuestTicket({ ...fields, is_event: fields.is_event === 'true' }, await readUploads(files));
    } finally {
      await cleanupTempFiles(files);
      if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
    }
  }
  return createGuestTicket(await readBody(event));
});
