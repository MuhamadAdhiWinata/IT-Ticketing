import { db } from '../database/client';
import { users } from '../database/schema';

export const GUEST_ID = 'USR-GUEST';
export async function ensureGuestUser() {
  await db.insert(users).values({
    id: GUEST_ID, name: 'Tamu', email: 'guest@system.invalid', role: 'GUEST',
    department: 'Tamu', passwordHash: '!disabled',
  }).onDuplicateKeyUpdate({ set: { passwordHash: '!disabled', role: 'GUEST' } });
}
