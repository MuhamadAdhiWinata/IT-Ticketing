import jwt, { type SignOptions } from 'jsonwebtoken';
import { db } from '~/server/database/client';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET wajib diisi di production');
}
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-dev-secret';
// Format durasi (mis. "7d") dikirim apa adanya; env bisa menimpanya.
const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '7d') as SignOptions['expiresIn'];

export interface JwtPayload {
  sub: string;
  role: string;
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, JWT_SECRET) as JwtPayload;
}

/**
 * Verify JWT from cookie/header and look up user in DB.
 * Used by middleware to populate event.context.user
 */
export async function getUserFromToken(event: any): Promise<any> {
  const token = getCookie(event, 'auth_token') || getHeader(event, 'Authorization')?.replace('Bearer ', '');
  if (!token) return null;

  try {
    const payload = verifyToken(token);
    const user = await db.query.users.findFirst({
      where: (u: any, { eq: e }: any) => e(u.id, payload.sub),
    });
    return user && user.id !== 'USR-GUEST' && user.role !== 'GUEST' ? user : null;
  } catch {
    return null;
  }
}
