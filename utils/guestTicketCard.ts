import { encode } from 'uqr';
import type { GuestTicketCard } from '~/types';
import { fmtAnyUtc } from '~/utils/utcTime';

export function downloadGuestTicketCard(ticket: GuestTicketCard, url: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 900; canvas.height = 900;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 900, 900);
  ctx.fillStyle = '#0f172a'; ctx.font = 'bold 30px sans-serif';
  ctx.fillText('Kartu tiket digital', 48, 65);
  ctx.fillStyle = '#026bb1'; ctx.font = 'bold 28px sans-serif';
  ctx.fillText(ticket.number, 48, 115);
  ctx.fillStyle = '#0f172a'; ctx.font = '24px sans-serif';
  let line = ''; let y = 165;
  for (const char of ticket.title) {
    if (ctx.measureText(line + char).width > 800) { ctx.fillText(line, 48, y); y += 34; line = ''; }
    line += char;
  }
  ctx.fillText(line, 48, y);
  ctx.fillText(`Tanggal: ${fmtAnyUtc(ticket.created_at)}`, 48, y + 44);
  const qr = encode(url, { border: 4 });
  const scale = Math.floor(400 / qr.size);
  const x = Math.floor((900 - qr.size * scale) / 2);
  ctx.fillStyle = '#000';
  qr.data.forEach((row, r) => row.forEach((dark, c) => { if (dark) ctx.fillRect(x + c * scale, y + 80 + r * scale, scale, scale); }));
  ctx.font = '22px sans-serif';
  ctx.fillText('Simpan kartu ini. Pindai QR untuk melihat status tiket.', 48, 820);
  const link = document.createElement('a');
  link.download = `${ticket.number}.png`; link.href = canvas.toDataURL('image/png'); link.click();
}
