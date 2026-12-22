import type { ExcelUploadLimits } from '@placemd/contracts';
import yauzl from 'yauzl';

export interface SafeZipEntry {
  name: string;
  content: Buffer;
}

export class ExcelSecurityError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 422) {
    super(message);
    this.name = 'ExcelSecurityError';
    this.code = code;
    this.status = status;
  }
}

const REQUIRED_OOXML_PARTS = new Set(['[Content_Types].xml', 'xl/workbook.xml']);

const FORBIDDEN_PATH_PATTERNS = [
  /vbaProject\.bin/i,
  /vbaData\.xml/i,
  /^xl\/macrosheets\//i,
  /^xl\/activeX\//i,
  /^xl\/embeddings\//i,
  /^xl\/externalLinks\//i,
];

function isUnsafeZipPath(name: string): boolean {
  if (!name || name.includes('\0') || name.includes('\\')) return true;
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
  const parts = name.split('/');
  return parts.some((p) => p === '..' || p === '.');
}

function assertNoDtdOrEntities(xmlText: string, entryName: string): void {
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new ExcelSecurityError(
      'EXCEL_UNSAFE_XML',
      `Workbook part "${entryName}" contains forbidden XML DTD or entity declarations.`,
      422,
    );
  }
}

function assertNoExternalRelationships(xmlText: string, entryName: string): void {
  if (/TargetMode\s*=\s*["']External["']/i.test(xmlText)) {
    throw new ExcelSecurityError(
      'EXCEL_EXTERNAL_LINKS_FORBIDDEN',
      `Workbook part "${entryName}" contains external relationships, which are not permitted.`,
      422,
    );
  }
}

/**
 * Streaming ZIP pre-flight using `yauzl@3.4.0`.
 * Counts **actual** streamed decompressed bytes (never trusts ZIP central-directory
 * headers alone) to defeat zip bombs, spoofed sizes, encryption, macros, traversal,
 * external relationships, and XML entity expansion (XXE).
 */
export async function extractSafeOoxmlEntries(
  buffer: Buffer,
  limits: ExcelUploadLimits,
): Promise<Map<string, Buffer>> {
  if (buffer.length === 0) {
    throw new ExcelSecurityError('EXCEL_EMPTY', 'Uploaded workbook is empty.', 400);
  }
  if (buffer.length > limits.maxFileBytes) {
    throw new ExcelSecurityError(
      'EXCEL_FILE_TOO_LARGE',
      `Workbook exceeds the ${Math.round(limits.maxFileBytes / (1024 * 1024))} MB upload limit.`,
      413,
    );
  }
  // Verify PK\x03\x04 ZIP magic bytes (rejects HTML, CSV, legacy OLE .xls, PDFs)
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new ExcelSecurityError(
      'INVALID_FILE_FORMAT',
      'Uploaded file is not a valid .xlsx workbook (expected OOXML ZIP signature).',
      422,
    );
  }

  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, decodeStrings: true, validateEntrySizes: true },
      (openErr, zipfile) => {
        if (openErr || !zipfile) {
          reject(
            new ExcelSecurityError(
              'INVALID_FILE_FORMAT',
              'Workbook archive is corrupted or unreadable.',
              422,
            ),
          );
          return;
        }

        const entries = new Map<string, Buffer>();
        let entryCount = 0;
        let totalActualBytes = 0;
        let finished = false;

        const fail = (err: Error) => {
          if (finished) return;
          finished = true;
          try {
            zipfile.close();
          } catch {
            // ignore close error
          }
          reject(err);
        };

        zipfile.on('error', () => {
          fail(
            new ExcelSecurityError(
              'INVALID_FILE_FORMAT',
              'Workbook archive structure is invalid or corrupted.',
              422,
            ),
          );
        });

        zipfile.on('entry', (entry: yauzl.Entry) => {
          if (finished) return;
          entryCount += 1;
          if (entryCount > limits.maxZipEntries) {
            fail(
              new ExcelSecurityError(
                'EXCEL_TOO_MANY_ENTRIES',
                `Workbook archive exceeds the maximum of ${limits.maxZipEntries} entries.`,
                422,
              ),
            );
            return;
          }

          const name = entry.fileName;
          if (isUnsafeZipPath(name)) {
            fail(
              new ExcelSecurityError(
                'EXCEL_UNSAFE_PATH',
                'Workbook archive contains an unsafe entry path.',
                422,
              ),
            );
            return;
          }
          // Bit 0 of generalPurposeBitFlag marks encrypted entries
          if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
            fail(
              new ExcelSecurityError(
                'EXCEL_ENCRYPTED_NOT_ALLOWED',
                'Password-protected or encrypted .xlsx workbooks cannot be imported.',
                422,
              ),
            );
            return;
          }
          for (const pat of FORBIDDEN_PATH_PATTERNS) {
            if (pat.test(name)) {
              fail(
                new ExcelSecurityError(
                  'EXCEL_MACROS_OR_EMBEDS_FORBIDDEN',
                  'Workbooks containing macros, ActiveX controls, embedded objects, or external links are rejected.',
                  422,
                ),
              );
              return;
            }
          }

          if (name.endsWith('/')) {
            zipfile.readEntry();
            return;
          }
          if (entries.has(name)) {
            fail(
              new ExcelSecurityError(
                'EXCEL_DUPLICATE_ZIP_ENTRY',
                'Workbook archive contains duplicate internal paths.',
                422,
              ),
            );
            return;
          }

          // Header ratio pre-check (also enforced on ACTUAL streamed bytes below)
          const compSize = Math.max(1, entry.compressedSize);
          if (
            entry.uncompressedSize > limits.maxUncompressedBytes ||
            entry.uncompressedSize / compSize > limits.maxCompressionRatio
          ) {
            fail(
              new ExcelSecurityError(
                'EXCEL_DECOMPRESSION_LIMIT_EXCEEDED',
                'Workbook exceeds permitted decompression size or ratio limits.',
                422,
              ),
            );
            return;
          }

          // Only decompress OOXML XML/rels parts we inspect (skip decorative media)
          const needsContent =
            name === '[Content_Types].xml' ||
            name.endsWith('.xml') ||
            name.endsWith('.rels');

          zipfile.openReadStream(entry, (streamErr, stream) => {
            if (streamErr || !stream) {
              fail(
                new ExcelSecurityError(
                  'INVALID_FILE_FORMAT',
                  'Unable to read workbook archive contents.',
                  422,
                ),
              );
              return;
            }
            const chunks: Buffer[] = [];
            let entryActualBytes = 0;

            stream.on('data', (chunk: Buffer) => {
              if (finished) return;
              entryActualBytes += chunk.length;
              totalActualBytes += chunk.length;
              if (totalActualBytes > limits.maxUncompressedBytes) {
                stream.destroy();
                fail(
                  new ExcelSecurityError(
                    'EXCEL_DECOMPRESSION_LIMIT_EXCEEDED',
                    `Workbook uncompressed contents exceed ${Math.round(limits.maxUncompressedBytes / (1024 * 1024))} MB limit.`,
                    422,
                  ),
                );
                return;
              }
              if (entryActualBytes / compSize > limits.maxCompressionRatio) {
                stream.destroy();
                fail(
                  new ExcelSecurityError(
                    'EXCEL_DECOMPRESSION_RATIO_EXCEEDED',
                    `Workbook compression ratio exceeds ${limits.maxCompressionRatio}:1 limit.`,
                    422,
                  ),
                );
                return;
              }
              if (needsContent) chunks.push(chunk);
            });

            stream.on('error', () => {
              fail(
                new ExcelSecurityError(
                  'INVALID_FILE_FORMAT',
                  'Workbook entry failed decompression integrity verification.',
                  422,
                ),
              );
            });

            stream.on('end', () => {
              if (finished) return;
              if (needsContent) {
                const content = Buffer.concat(chunks);
                const text = content.toString('utf8');
                try {
                  assertNoDtdOrEntities(text, name);
                  if (name.endsWith('.rels')) {
                    assertNoExternalRelationships(text, name);
                  }
                  if (
                    name === '[Content_Types].xml' &&
                    /macroEnabled/i.test(text)
                  ) {
                    throw new ExcelSecurityError(
                      'EXCEL_MACROS_OR_EMBEDS_FORBIDDEN',
                      'Macro-enabled workbook content types are not accepted.',
                      422,
                    );
                  }
                } catch (e) {
                  fail(e as Error);
                  return;
                }
                entries.set(name, content);
              }
              zipfile.readEntry();
            });
          });
        });

        zipfile.on('end', () => {
          if (finished) return;
          for (const req of REQUIRED_OOXML_PARTS) {
            if (!entries.has(req)) {
              fail(
                new ExcelSecurityError(
                  'INVALID_FILE_FORMAT',
                  `Workbook is missing required OOXML part "${req}".`,
                  422,
                ),
              );
              return;
            }
          }
          // Verify overall archive ratio against actual streamed bytes
          const totalComp = Math.max(1, buffer.length);
          if (totalActualBytes / totalComp > limits.maxCompressionRatio) {
            fail(
              new ExcelSecurityError(
                'EXCEL_DECOMPRESSION_RATIO_EXCEEDED',
                `Workbook overall compression ratio exceeds ${limits.maxCompressionRatio}:1 limit.`,
                422,
              ),
            );
            return;
          }
          finished = true;
          resolve(entries);
        });

        zipfile.readEntry();
      },
    );
  });
}
