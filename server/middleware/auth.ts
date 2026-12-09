import { getUserFromToken } from '~/server/utils/auth';
import { getDutyState } from '~/server/services/duty';
import { createError } from 'h3';

const PUBLIC_PATHS = [
  '/api/public/',
  '/api/auth/login',
  '/api/auth/logout',
];

// GET publik tanpa sesi: branding halaman login (nama, logo, warna perusahaan).
// PATCH di endpoint ini tetap diamankan langsung oleh handler-nya (wajib admin).
const PUBLIC_GET_PATHS = [
  '/api/settings/company',
];

export default defineEventHandler(async (event) => {
  const path = event.path || '';

  // Skip auth for public paths and non-API routes
  if (!path.startsWith('/api/') || PUBLIC_PATHS.some(p => path.startsWith(p))) {
    return;
  }

  // Verify JWT and load user from DB
  const user = await getUserFromToken(event);

  // Shift duty dievaluasi tiap request (di-cache singkat): klaim DUTY_ENGINEER digabung dinamis, bukan disimpan di JWT/users.role.
  if (user) {
    const duty = await getDutyState(user.id);
    user.dutyActive = duty.active;
    user.dutyEndAt = duty.endAt;
  }

  // Attach user to event context (null if not authenticated)
  (event as any).context.user = user;

  // Block unauthenticated requests for all other API routes
  if (!user) {
    const allowPublicGet = event.method === 'GET' && PUBLIC_GET_PATHS.some(p => path.startsWith(p));
    if (!allowPublicGet) {
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    }
  }
});
