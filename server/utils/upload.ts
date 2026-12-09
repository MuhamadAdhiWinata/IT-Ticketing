import formidable from 'formidable';
import fs from 'fs/promises';
import path from 'path';
import type { IncomingMessage } from 'http';

export interface ParsedFile {
  originalFilename: string;
  size: number;
  filepath: string;
}

export interface ParseResult {
  fields: Record<string, string>;
  files: ParsedFile[];
  tempDirectory?: string;
}

export async function parseMultipart(req: IncomingMessage, uploadDir: string, maxFiles?: number): Promise<ParseResult> {
  const tempDir = path.join(uploadDir, 'temp');
  await fs.mkdir(tempDir, { recursive: true });
  const requestDir = maxFiles ? await fs.mkdtemp(path.join(tempDir, 'guest-')) : tempDir;

  const form = formidable({
    uploadDir: requestDir,
    keepExtensions: true,
    maxFileSize: 50 * 1024 * 1024,
    multiples: true,
    maxFiles,
    maxTotalFileSize: maxFiles ? maxFiles * 50 * 1024 * 1024 : undefined,
  });

  const [rawFields, rawFiles] = await new Promise<any[]>((resolve, reject) => {
    form.parse(req, (err: any, fields: any, files: any) => {
      if (err) reject(err);
      else resolve([fields, files]);
    });
  }).catch(async error => {
    if (maxFiles) await fs.rm(requestDir, { recursive: true, force: true });
    throw error;
  });

  const fields: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawFields)) {
    fields[key] = Array.isArray(val) ? val[0] : val;
  }

  const files: ParsedFile[] = [];
  for (const val of Object.values(rawFiles)) {
    if (Array.isArray(val)) {
      files.push(...val);
    } else if (val) {
      files.push(val as ParsedFile);
    }
  }

  return { fields, files, tempDirectory: maxFiles ? requestDir : undefined };
}

export async function cleanupTempFiles(files: ParsedFile[]): Promise<void> {
  for (const f of files) {
    await fs.rm(f.filepath, { force: true }).catch(() => {});
    const dir = path.dirname(f.filepath);
    if (path.basename(dir).startsWith('guest-')) await fs.rmdir(dir).catch(() => {});
  }
}

export async function readUploads(files: ParsedFile[], visibility?: 'USER_VISIBLE' | 'INTERNAL_ONLY') {
  return Promise.all(files.map(async f => ({
    fileName: f.originalFilename || 'file',
    data: await fs.readFile(f.filepath),
    visibility,
  })));
}

export function sanitizeFilename(name: string): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext).replace(/[^a-zA-Z0-9-_]/g, '_');
  return base + ext;
}
