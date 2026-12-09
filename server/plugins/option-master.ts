import { getOptions } from '~/server/services/option-master';

// Saat start: isi master opsi dropdown bila grupnya masih kosong (idempoten). Tanpa migrasi 0015 server tetap jalan.
export default defineNitroPlugin(async () => {
  try {
    await getOptions();
  } catch (e: any) {
    console.error('[option-master] seed/load gagal (sudah menjalankan drizzle-kit migrate?):', e?.message);
  }
});
