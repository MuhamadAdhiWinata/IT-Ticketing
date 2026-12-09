import { createError, getHeader, setHeader, type H3Event } from 'h3';

// Header IP hanya dipercaya dari proxy lokal (cloudflared di host masuk lewat loopback/bridge Docker);
// klien LAN yang langsung ke :8080 dihitung dari alamat socket-nya.
const TRUSTED_PROXY = /^(::ffff:)?(127\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
export function clientIp(event: H3Event) {
  const socket = event.node.req.socket.remoteAddress || 'unknown';
  if (!TRUSTED_PROXY.test(socket)) return socket;
  return getHeader(event, 'cf-connecting-ip') || getHeader(event, 'x-forwarded-for')?.split(',')[0]?.trim() || socket;
}

// ponytail: pembatas in-memory satu instance; ganti Redis saat scale-out.
const windows = new Map<string, { count: number; until: number }>();
export function publicRateLimit(event: H3Event) {
  const now = Date.now();
  for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
  const ip = clientIp(event);
  const post = event.method === 'POST';
  const key = `${post ? 'POST' : 'GET'}:${ip}`;
  const window = windows.get(key) ?? { count: 0, until: now + 600_000 };
  windows.set(key, window);
  if (++window.count > (post ? 5 : 60)) {
    setHeader(event, 'Retry-After', Math.ceil((window.until - now) / 1000));
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak permintaan. Coba lagi setelah 10 menit.' });
  }
  setHeader(event, 'Cache-Control', 'no-store');
  setHeader(event, 'Referrer-Policy', 'no-referrer');
}
