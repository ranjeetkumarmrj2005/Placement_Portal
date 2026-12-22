import { HttpStatus } from '@nestjs/common';
import type { FastifyInstance } from 'fastify';
import { AccessError } from '../auth/errors.js';

export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Registers raw binary `.xlsx` content-type parser with the configured upload cap
 * (zero third-party multipart attack surface). Supports both the canonical OOXML
 * MIME type and `application/octet-stream` for browsers/tools omitting `.xlsx` MIME.
 */
export function registerXlsxBodyParser(
  fastify: FastifyInstance,
  maxFileBytes: number,
): void {
  const registerMime = (mime: string) => {
    if (!fastify.hasContentTypeParser(mime)) {
      fastify.addContentTypeParser(
        mime,
        { parseAs: 'buffer', bodyLimit: maxFileBytes },
        (_req, body, done) => {
          done(null, body);
        },
      );
    }
  };
  registerMime(XLSX_MIME_TYPE);
  registerMime('application/octet-stream');
}

export function sanitizeXlsxFilename(rawFilename: string): string {
  const base = rawFilename.replace(/\\/g, '/').split('/').pop() ?? '';
  let cleaned = '';
  for (let i = 0; i < base.length; i += 1) {
    const code = base.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'EXCEL_INVALID_FILENAME',
        'Spreadsheet filename contains invalid control characters.',
      );
    }
    const ch = base[i]!;
    cleaned += /[A-Za-z0-9._()\- ]/.test(ch) ? ch : '_';
  }
  cleaned = cleaned.trim().replace(/\s+/g, ' ').slice(0, 160);
  cleaned = cleaned.replace(/^[=+\-@.]+/, '');
  const lower = cleaned.toLowerCase();
  if (lower.endsWith('.xlsm') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    throw new AccessError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'EXCEL_UNSUPPORTED_FORMAT',
      'Only .xlsx workbooks are accepted. Macro-enabled (.xlsm), legacy (.xls), and CSV files are rejected.',
    );
  }
  if (!cleaned || !lower.endsWith('.xlsx') || cleaned.length < 6) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'EXCEL_EXTENSION_REQUIRED',
      'Upload a valid .xlsx workbook filename.',
    );
  }
  return cleaned;
}

export function decodeExcelMetaHeader(raw: string | undefined): unknown {
  if (!raw || typeof raw !== 'string' || raw.length > 8192) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'EXCEL_META_REQUIRED',
      'Missing or oversized import metadata header.',
    );
  }
  try {
    return JSON.parse(decodeURIComponent(raw));
  } catch {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'EXCEL_META_INVALID',
      'Import metadata header must be valid URL-encoded JSON.',
    );
  }
}
