import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { MAX_DRIVE_PDF_BYTES, MIN_DRIVE_PDF_BYTES } from '@placemd/contracts';
import type { FastifyInstance } from 'fastify';
import { AccessError } from '../auth/errors.js';
import type { ApiEnv } from '../env.js';
import { API_ENV_TOKEN } from '../tokens.js';

export interface ValidatedPdfMetadata {
  safeFilename: string;
  byteSize: number;
  sha256Hex: string;
}

/**
 * Registers Fastify's raw binary `application/pdf` body parser with an explicit
 * 10 MiB limit (zero third-party multipart attack surface).
 */
export function registerPdfBodyParser(fastify: FastifyInstance): void {
  if (!fastify.hasContentTypeParser('application/pdf')) {
    fastify.addContentTypeParser(
      'application/pdf',
      { parseAs: 'buffer', bodyLimit: MAX_DRIVE_PDF_BYTES },
      (_req, body, done) => {
        done(null, body);
      },
    );
  }
}

function sanitizePdfFilename(rawFilename: string): string {
  // Strip any client path components first (Windows & POSIX separators)
  const base = rawFilename.replace(/\\/g, '/').split('/').pop() ?? '';
  let cleaned = '';
  for (let i = 0; i < base.length; i += 1) {
    const code = base.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'PDF_INVALID_FILENAME',
        'PDF filename contains invalid control characters.',
      );
    }
    const ch = base[i]!;
    if (/[A-Za-z0-9._()\- ]/.test(ch)) {
      cleaned += ch;
    } else {
      cleaned += '_';
    }
  }
  cleaned = cleaned.trim().replace(/\s+/g, ' ').slice(0, 160);
  // Prevent spreadsheet/formula prefix or dot-leading hidden filenames
  cleaned = cleaned.replace(/^[=+\-@.]+/, '');
  if (!cleaned || !cleaned.toLowerCase().endsWith('.pdf')) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'PDF_EXTENSION_REQUIRED',
      'Only .pdf files are accepted for drive attachments.',
    );
  }
  if (cleaned.length < 5) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'PDF_INVALID_FILENAME',
      'Provide a valid filename ending in .pdf.',
    );
  }
  return cleaned;
}

/**
 * Validates raw uploaded PDF bytes strictly server-side:
 * - Size bounds (`64 B` – `10 MiB`)
 * - `%PDF-1.` / `%PDF-2.` header at offset 0
 * - `%%EOF` marker in trailing bytes
 * - Rejects encrypted (`/Encrypt`) and scripted (`/JavaScript`, `/Launch`) PDFs
 * - Computes SHA-256 digest and sanitized basename
 */
export function validateDrivePdfBuffer(
  rawBody: unknown,
  originalFilename: string,
): ValidatedPdfMetadata {
  if (!Buffer.isBuffer(rawBody)) {
    throw new AccessError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'PDF_CONTENT_TYPE_REQUIRED',
      'Upload PDF documents directly with Content-Type: application/pdf.',
    );
  }
  const safeFilename = sanitizePdfFilename(originalFilename);
  if (rawBody.length === 0) {
    throw new AccessError(HttpStatus.BAD_REQUEST, 'PDF_EMPTY', 'Uploaded PDF file is empty.');
  }
  if (rawBody.length > MAX_DRIVE_PDF_BYTES) {
    throw new AccessError(
      HttpStatus.PAYLOAD_TOO_LARGE,
      'PDF_TOO_LARGE',
      'PDF exceeds the 10 MB upload limit.',
    );
  }
  if (rawBody.length < MIN_DRIVE_PDF_BYTES) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'PDF_INVALID_STRUCTURE',
      'Uploaded file is too small to be a valid PDF document.',
    );
  }

  const header = rawBody.subarray(0, 8).toString('latin1');
  if (!/^%PDF-[12]\.\d/.test(header)) {
    throw new AccessError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'PDF_INVALID_SIGNATURE',
      'Uploaded file content is not a valid PDF (missing PDF header signature).',
    );
  }

  const tailStart = Math.max(0, rawBody.length - 4096);
  const tail = rawBody.subarray(tailStart).toString('latin1');
  if (!tail.includes('%%EOF')) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'PDF_INVALID_STRUCTURE',
      'Uploaded PDF is incomplete or corrupted (missing EOF trailer).',
    );
  }

  const latinText = rawBody.toString('latin1');
  if (/\/Encrypt\b/.test(latinText)) {
    throw new AccessError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'PDF_ENCRYPTED_NOT_ALLOWED',
      'Password-protected PDFs cannot be previewed safely. Upload an unlocked PDF.',
    );
  }
  if (/\/(JavaScript|Launch)\b/.test(latinText)) {
    throw new AccessError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'PDF_UNSAFE_CONTENT',
      'Uploaded PDF contains active scripting or launch actions and was rejected.',
    );
  }

  const sha256Hex = crypto.createHash('sha256').update(rawBody).digest('hex');
  return { safeFilename, byteSize: rawBody.length, sha256Hex };
}

/**
 * Private filesystem storage service for uploaded drive JD PDFs.
 * Stores files strictly outside public web directories under server-generated
 * UUID keys with atomic temp-file writes and realpath containment checks.
 */
@Injectable()
export class PdfStorageService {
  private readonly rootDir: string;

  constructor(@Inject(API_ENV_TOKEN) env: ApiEnv) {
    this.rootDir = path.resolve(env.documentStorageRoot);
  }

  buildStorageKey(driveId: string, documentId: string, versionNo: number): string {
    return `${driveId}/${documentId}/v${versionNo}-${crypto.randomUUID()}.pdf`;
  }

  private resolveContainedPath(storageKey: string): string {
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/v\d+-[0-9a-f-]{36}\.pdf$/i.test(storageKey)) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'INVALID_STORAGE_KEY',
        'Invalid document storage reference.',
      );
    }
    const target = path.resolve(this.rootDir, storageKey);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
    if (!target.startsWith(rootWithSep)) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'STORAGE_PATH_FORBIDDEN',
        'Refused out-of-root document storage path.',
      );
    }
    return target;
  }

  async writeAtomic(storageKey: string, data: Buffer): Promise<void> {
    const target = this.resolveContainedPath(storageKey);
    const dir = path.dirname(target);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${target}.tmp-${crypto.randomUUID()}`;
    const handle = await fs.open(tmpPath, 'w', 0o600);
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await fs.rename(tmpPath, target);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  async deleteBestEffort(storageKey: string): Promise<void> {
    try {
      const target = this.resolveContainedPath(storageKey);
      await fs.unlink(target);
    } catch {
      // Best-effort cleanup after rollback
    }
  }

  async readVerified(storageKey: string, expectedSha256: string): Promise<Buffer> {
    const target = this.resolveContainedPath(storageKey);
    let data: Buffer;
    try {
      data = await fs.readFile(target);
    } catch {
      throw new AccessError(
        HttpStatus.NOT_FOUND,
        'DOCUMENT_FILE_MISSING',
        'Stored PDF file could not be located on the server.',
      );
    }
    const actualSha = crypto.createHash('sha256').update(data).digest('hex');
    if (actualSha !== expectedSha256) {
      throw new AccessError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DOCUMENT_INTEGRITY_ERROR',
        'Stored PDF failed integrity verification.',
      );
    }
    return data;
  }
}
