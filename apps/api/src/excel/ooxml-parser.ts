import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import {
  ELIGIBILITY_IMPORT_HEADERS_V1,
  ELIGIBILITY_META_SHEET_NAME,
  ELIGIBILITY_PRIMARY_SHEET_NAME,
  PLACED_DERIVED_FORBIDDEN_HEADERS,
  REGISTER_SYNC_HEADERS_V1,
  REGISTER_SYNC_META_SHEET_NAME,
  REGISTER_SYNC_PRIMARY_SHEET_NAME,
  UNAUTHORIZED_REGISTER_HEADERS,
  type ExcelUploadLimits,
  type RegisterSyncColumnKey,
} from '@placemd/contracts';
import { fileURLToPath } from 'node:url';
import { readSheet } from 'read-excel-file/node';
import { ExcelSecurityError, extractSafeOoxmlEntries } from './zip-preflight.js';

export type RawCellKind = 'string' | 'number' | 'boolean' | 'error' | 'empty';

export interface ParsedExcelCell {
  colIndex: number;
  kind: RawCellKind;
  rawValue: string;
  isFormula: boolean;
  formulaText: string | null;
}

export interface ParsedWorksheetRow {
  excelRowNumber: number;
  cells: Map<number, ParsedExcelCell>;
}

export interface ParsedEligibilityWorkbook {
  selectedSheetName: string;
  availableSheets: string[];
  meta: Record<string, string>;
  headerRowNumber: number;
  columnMap: {
    rollNumber: number;
    fullName?: number;
    branch?: number;
    season?: number;
    driveId?: number;
    roleId?: number;
    verdict?: number;
    reasonCode?: number;
  };
  dataRows: ParsedWorksheetRow[];
}

export interface ParsedRegisterSyncWorkbook {
  selectedSheetName: string;
  availableSheets: string[];
  meta: Record<string, string>;
  headerRowNumber: number;
  columnMap: Partial<Record<RegisterSyncColumnKey, number>> & { rollNumber: number };
  unauthorizedHeaders: Array<{ header: string; reason: 'PLACED_DERIVED' | 'UNAUTHORIZED' }>;
  dataRows: ParsedWorksheetRow[];
}

function unescapeXml(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_m, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(attrs: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const m = re.exec(attrs);
  if (!m) return null;
  return unescapeXml(m[1] ?? m[2] ?? '');
}

function colRefToIndex(ref: string): number {
  const letters = /^([A-Za-z]+)/.exec(ref)?.[1]?.toUpperCase() ?? '';
  if (!letters) return -1;
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function extractInlineText(xmlFragment: string): string {
  const parts: string[] = [];
  const tRe = /<(?:[A-Za-z0-9_]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?t>/g;
  let m: RegExpExecArray | null;
  while ((m = tRe.exec(xmlFragment)) !== null) {
    parts.push(unescapeXml(m[1] ?? ''));
  }
  return parts.join('');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<(?:[A-Za-z0-9_]+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml)) !== null) {
    strings.push(extractInlineText(m[1] ?? ''));
  }
  return strings;
}

interface SheetInfo {
  name: string;
  rId: string;
  hidden: boolean;
  targetPath: string;
}

function parseWorkbookSheets(entries: Map<string, Buffer>): SheetInfo[] {
  const wbXml = entries.get('xl/workbook.xml')!.toString('utf8');
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';

  const targetByRid = new Map<string, string>();
  const relRe = /<(?:[A-Za-z0-9_]+:)?Relationship\s([^>]*?)\/?>/g;
  let rm: RegExpExecArray | null;
  while ((rm = relRe.exec(relsXml)) !== null) {
    const attrs = rm[1] ?? '';
    const id = attr(attrs, 'Id');
    const target = attr(attrs, 'Target');
    if (!id || !target) continue;
    const normalized = target.replace(/^\/+/, '');
    targetByRid.set(id, normalized.startsWith('xl/') ? normalized : `xl/${normalized}`);
  }

  const sheets: SheetInfo[] = [];
  const shRe = /<(?:[A-Za-z0-9_]+:)?sheet\s([^>]*?)\/?>/g;
  let sm: RegExpExecArray | null;
  while ((sm = shRe.exec(wbXml)) !== null) {
    const attrs = sm[1] ?? '';
    const name = attr(attrs, 'name');
    const rId = attr(attrs, 'r:id') ?? attr(attrs, 'id');
    const state = attr(attrs, 'state');
    if (!name || !rId) continue;
    const targetPath = targetByRid.get(rId);
    if (!targetPath) continue;
    sheets.push({
      name,
      rId,
      hidden: state === 'hidden' || state === 'veryHidden',
      targetPath,
    });
  }
  return sheets;
}

function parseSheetRows(
  xml: string,
  sharedStrings: string[],
  maxDataRows: number,
  maxColumns: number,
): ParsedWorksheetRow[] {
  const rows: ParsedWorksheetRow[] = [];
  const rowRe = /<(?:[A-Za-z0-9_]+:)?row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?row>)/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml)) !== null) {
    const rowAttrs = rm[1] ?? '';
    const rowInner = rm[2];
    if (rowInner === undefined) continue;
    const rowNum = Number.parseInt(attr(rowAttrs, 'r') ?? String(rows.length + 1), 10);
    if (!Number.isInteger(rowNum) || rowNum < 1) continue;

    const cells = new Map<number, ParsedExcelCell>();
    const cellRe =
      /<(?:[A-Za-z0-9_]+:)?c(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?c>)/g;
    let cm: RegExpExecArray | null;
    let fallbackCol = 0;
    while ((cm = cellRe.exec(rowInner)) !== null) {
      const cAttrs = cm[1] ?? '';
      const cInner = cm[2] ?? '';
      const ref = attr(cAttrs, 'r') ?? '';
      const colIndex = ref ? colRefToIndex(ref) : fallbackCol;
      if (colIndex < 0) {
        throw new ExcelSecurityError(
          'INVALID_CELL_REFERENCE',
          `Worksheet row ${rowNum} contains an invalid cell column reference "${ref}".`,
          422,
        );
      }
      fallbackCol = colIndex + 1;

      const t = attr(cAttrs, 't');
      const fMatch = /<(?:[A-Za-z0-9_]+:)?f(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?f>)/.exec(
        cInner,
      );
      const isFormula = Boolean(fMatch);
      const formulaText = fMatch ? unescapeXml(fMatch[1] ?? '') : null;

      const vMatch = /<(?:[A-Za-z0-9_]+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?v>/.exec(
        cInner,
      );
      const isMatch = /<(?:[A-Za-z0-9_]+:)?is(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?is>/.exec(
        cInner,
      );

      let kind: RawCellKind = 'empty';
      let rawValue = '';

      if (t === 's' && vMatch) {
        const sIdx = Number.parseInt(unescapeXml(vMatch[1] ?? ''), 10);
        kind = 'string';
        rawValue = Number.isInteger(sIdx) && sIdx >= 0 ? (sharedStrings[sIdx] ?? '') : '';
      } else if (t === 'inlineStr' && isMatch) {
        kind = 'string';
        rawValue = extractInlineText(isMatch[1] ?? '');
      } else if (t === 'str' && vMatch) {
        kind = 'string';
        rawValue = unescapeXml(vMatch[1] ?? '');
      } else if (t === 'b' && vMatch) {
        kind = 'boolean';
        rawValue = unescapeXml(vMatch[1] ?? '');
      } else if (t === 'e' && vMatch) {
        kind = 'error';
        rawValue = unescapeXml(vMatch[1] ?? '');
      } else if (vMatch) {
        // Omitted `t` or `t="n"` in OOXML means numeric (NEVER silently coerce to roll number!)
        kind = 'number';
        rawValue = unescapeXml(vMatch[1] ?? '');
      } else if (isFormula) {
        kind = 'string';
        rawValue = formulaText ? `=${formulaText}` : '=';
      }

      if (kind !== 'empty' || isFormula) {
        // A14: Never silently drop populated or formula cells beyond column limit.
        if (colIndex >= maxColumns) {
          throw new ExcelSecurityError(
            'EXCEL_COLUMN_LIMIT_EXCEEDED',
            `Worksheet row ${rowNum} contains populated data in column ${colIndex + 1}, exceeding the supported limit of ${maxColumns} columns. Remove extra columns and upload again.`,
            422,
          );
        }
        // A01 / A14: Never let duplicate cell references inside the same row overwrite earlier values.
        if (cells.has(colIndex)) {
          throw new ExcelSecurityError(
            'EXCEL_DUPLICATE_CELL_REFERENCE',
            `Worksheet row ${rowNum} contains duplicate populated cells in column ${colIndex + 1}.`,
            422,
          );
        }
        cells.set(colIndex, {
          colIndex,
          kind,
          rawValue,
          isFormula,
          formulaText,
        });
      }
    }

    if (cells.size > 0) {
      rows.push({ excelRowNumber: rowNum, cells });
      if (rows.length > maxDataRows + 5) {
        throw new ExcelSecurityError(
          'EXCEL_ROW_LIMIT_EXCEEDED',
          `Workbook exceeds the maximum of ${maxDataRows.toLocaleString('en-IN')} data rows.`,
          422,
        );
      }
    }
  }
  return rows;
}

function normalizeHeader(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_]+/g, ' ');
}

function matchHeaderKey(
  raw: string,
): keyof ParsedEligibilityWorkbook['columnMap'] | null {
  const norm = normalizeHeader(raw);
  for (const [key, aliases] of Object.entries(ELIGIBILITY_IMPORT_HEADERS_V1)) {
    if ((aliases as readonly string[]).some((a) => normalizeHeader(a) === norm)) {
      return key as keyof ParsedEligibilityWorkbook['columnMap'];
    }
  }
  return null;
}

function matchRegisterHeaderKey(raw: string): RegisterSyncColumnKey | null {
  const norm = normalizeHeader(raw);
  for (const [key, aliases] of Object.entries(REGISTER_SYNC_HEADERS_V1)) {
    if ((aliases as readonly string[]).some((a) => normalizeHeader(a) === norm)) {
      return key as RegisterSyncColumnKey;
    }
  }
  return null;
}

/**
 * Shared hardened OOXML extraction pipeline reused by Eligibility Roster Import (5.2a)
 * and Bulk Academic Register Sync (5.2b). Zero duplicate security logic.
 */
async function extractSafeWorkbookSheet(
  buffer: Buffer,
  limits: ExcelUploadLimits,
  opts: {
    metaSheetName: string;
    primarySheetName: string;
    preferredSheetName?: string | null;
    emptyLabel: string;
  },
): Promise<{
  targetSheetName: string;
  availableSheets: string[];
  meta: Record<string, string>;
  allRows: ParsedWorksheetRow[];
}> {
  const entries = await extractSafeOoxmlEntries(buffer, limits);
  const sheets = parseWorkbookSheets(entries);
  if (sheets.length === 0) {
    throw new ExcelSecurityError(
      'EXCEL_NO_WORKSHEETS',
      'Workbook does not contain any readable worksheets.',
      422,
    );
  }

  const sharedXml = entries.get('xl/sharedStrings.xml')?.toString('utf8');
  const sharedStrings = sharedXml ? parseSharedStrings(sharedXml) : [];

  const meta: Record<string, string> = {};
  const metaSheets = sheets.filter(
    (s) => s.name.trim().toUpperCase() === opts.metaSheetName,
  );
  if (metaSheets.length > 1) {
    throw new ExcelSecurityError(
      'EXCEL_DUPLICATE_META_SHEET',
      `Workbook contains multiple ${opts.metaSheetName} worksheets. Keep only one metadata worksheet and upload again.`,
      422,
    );
  }
  const metaSheet = metaSheets[0];
  if (metaSheet) {
    const metaBuf = entries.get(metaSheet.targetPath);
    if (metaBuf) {
      const seenMetaKeys = new Set<string>();
      const mRows = parseSheetRows(metaBuf.toString('utf8'), sharedStrings, 100, 16);
      for (const mr of mRows) {
        const kCell = mr.cells.get(0);
        const vCell = mr.cells.get(1);
        if (!kCell) continue;
        if (kCell.isFormula) {
          throw new ExcelSecurityError(
            'EXCEL_META_FORMULA_FORBIDDEN',
            `Metadata key in ${opts.metaSheetName} row ${mr.excelRowNumber} contains a formula, which is not permitted.`,
            422,
          );
        }
        const k = kCell.rawValue.trim().toLowerCase();
        if (!k || k === 'key' || k === 'field') continue;
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          throw new ExcelSecurityError(
            'EXCEL_INVALID_META_KEY',
            `Metadata field "${k}" in ${opts.metaSheetName} is not permitted.`,
            422,
          );
        }
        if (vCell?.isFormula) {
          throw new ExcelSecurityError(
            'EXCEL_META_FORMULA_FORBIDDEN',
            `Metadata field "${k}" in ${opts.metaSheetName} contains a formula, which is not permitted.`,
            422,
          );
        }
        if (seenMetaKeys.has(k)) {
          throw new ExcelSecurityError(
            'EXCEL_DUPLICATE_META_KEY',
            `Duplicate metadata field "${k}" in ${opts.metaSheetName} (row ${mr.excelRowNumber}). Remove duplicate metadata rows and upload again.`,
            422,
          );
        }
        seenMetaKeys.add(k);
        meta[k] = (vCell?.rawValue ?? '').trim();
      }
    }
  }

  const visibleDataSheets = sheets.filter(
    (s) =>
      !s.hidden &&
      s.name.trim().toUpperCase() !== opts.metaSheetName &&
      s.name.trim().toUpperCase() !== 'INSTRUCTIONS',
  );
  let targetSheet: SheetInfo | undefined;
  if (opts.preferredSheetName) {
    targetSheet = sheets.find(
      (s) => s.name.trim().toLowerCase() === opts.preferredSheetName!.trim().toLowerCase(),
    );
    if (!targetSheet) {
      throw new ExcelSecurityError(
        'EXCEL_SHEET_NOT_FOUND',
        `Worksheet "${opts.preferredSheetName}" was not found in this workbook.`,
        422,
      );
    }
  } else {
    targetSheet =
      sheets.find((s) => s.name.trim().toUpperCase() === opts.primarySheetName) ??
      visibleDataSheets[0];
  }
  if (!targetSheet) {
    throw new ExcelSecurityError(
      'EXCEL_NO_DATA_SHEET',
      `Workbook does not contain a visible ${opts.emptyLabel} worksheet.`,
      422,
    );
  }

  const sheetBuf = entries.get(targetSheet.targetPath);
  if (!sheetBuf) {
    throw new ExcelSecurityError(
      'INVALID_FILE_FORMAT',
      `Selected worksheet "${targetSheet.name}" is missing from the archive.`,
      422,
    );
  }

  // Layer 2: read-excel-file structural cross-parse sanity check
  try {
    await readSheet(buffer, targetSheet.name);
  } catch {
    throw new ExcelSecurityError(
      'INVALID_FILE_FORMAT',
      `Worksheet "${targetSheet.name}" failed structural OOXML verification.`,
      422,
    );
  }

  const maxColumns = limits.maxColumns ?? 256;
  const allRows = parseSheetRows(
    sheetBuf.toString('utf8'),
    sharedStrings,
    limits.maxDataRows,
    maxColumns,
  );
  if (allRows.length === 0) {
    throw new ExcelSecurityError(
      'EXCEL_EMPTY_SHEET',
      `Worksheet "${targetSheet.name}" has no header or data rows.`,
      422,
    );
  }

  return {
    targetSheetName: targetSheet.name,
    availableSheets: visibleDataSheets.map((s) => s.name),
    meta,
    allRows,
  };
}

/**
 * Dual-layer OOXML parser:
 * 1. Streaming `yauzl@3.4.0` pre-flight (actual byte/ratio/macro/XXE/encryption guards).
 * 2. Strict raw XML cell inspector preserving exact string leading zeros, detecting
 *    `<f>` formulas even when cached values look valid, and refusing numeric coercion.
 * 3. Structural cross-check via `read-excel-file/node` (`9.3.29`).
 */
export async function parseEligibilityWorkbookDirect(
  buffer: Buffer,
  limits: ExcelUploadLimits,
  preferredSheetName?: string | null,
): Promise<ParsedEligibilityWorkbook> {
  const { targetSheetName, availableSheets, meta, allRows } =
    await extractSafeWorkbookSheet(buffer, limits, {
      metaSheetName: ELIGIBILITY_META_SHEET_NAME,
      primarySheetName: ELIGIBILITY_PRIMARY_SHEET_NAME,
      preferredSheetName,
      emptyLabel: 'eligibility roster',
    });

  // Locate header row (first row containing a recognized "Roll Number" header)
  // A01 / A14: Strictly reject duplicate/aliased canonical headers, formula headers,
  // unsupported populated columns, and headerless populated data columns.
  let headerRowIdx = -1;
  let columnMap: ParsedEligibilityWorkbook['columnMap'] | null = null;
  for (let i = 0; i < Math.min(allRows.length, 5); i += 1) {
    const row = allRows[i]!;
    const candidate: Partial<ParsedEligibilityWorkbook['columnMap']> = {};
    const seenByKey = new Map<string, { header: string; colIdx: number }>();
    const recognizedCols = new Set<number>();
    const unsupportedHeaders: Array<{ header: string; colIdx: number }> = [];
    let duplicateError: { key: string; first: { header: string; colIdx: number }; second: { header: string; colIdx: number } } | null = null;
    let formulaHeaderCol: number | null = null;
    let invalidHeaderType: { colIdx: number; kind: string } | null = null;

    const sortedCols = Array.from(row.cells.keys()).sort((a, b) => a - b);
    for (const colIdx of sortedCols) {
      const cell = row.cells.get(colIdx)!;
      if (cell.isFormula) {
        formulaHeaderCol = colIdx;
        continue;
      }
      if (cell.kind !== 'string') {
        invalidHeaderType = { colIdx, kind: cell.kind };
        continue;
      }
      const rawHeader = cell.rawValue.trim();
      if (!rawHeader) continue;
      const key = matchHeaderKey(rawHeader);
      if (key !== null) {
        const prev = seenByKey.get(key);
        if (prev && !duplicateError) {
          duplicateError = { key, first: prev, second: { header: rawHeader, colIdx } };
        } else {
          seenByKey.set(key, { header: rawHeader, colIdx });
          candidate[key] = colIdx;
          recognizedCols.add(colIdx);
        }
      } else {
        unsupportedHeaders.push({ header: rawHeader, colIdx });
      }
    }
    if (candidate.rollNumber !== undefined) {
      if (formulaHeaderCol !== null) {
        throw new ExcelSecurityError(
          'EXCEL_HEADER_FORMULA_FORBIDDEN',
          `Header cell in column ${formulaHeaderCol + 1} contains a formula, which is not permitted.`,
          422,
        );
      }
      if (invalidHeaderType !== null) {
        throw new ExcelSecurityError(
          'EXCEL_INVALID_HEADER_TYPE',
          `Header cell in column ${invalidHeaderType.colIdx + 1} must be text (found ${invalidHeaderType.kind}).`,
          422,
        );
      }
      if (duplicateError) {
        throw new ExcelSecurityError(
          'EXCEL_DUPLICATE_HEADER',
          `Duplicate or aliased column headers for "${duplicateError.key}": "${duplicateError.first.header}" (column ${duplicateError.first.colIdx + 1}) and "${duplicateError.second.header}" (column ${duplicateError.second.colIdx + 1}). Remove the duplicate column and upload again.`,
          422,
        );
      }
      if (unsupportedHeaders.length > 0) {
        const desc = unsupportedHeaders
          .slice(0, 5)
          .map((u) => `"${u.header}" (column ${u.colIdx + 1})`)
          .join(', ');
        throw new ExcelSecurityError(
          'EXCEL_UNSUPPORTED_HEADER',
          `Unsupported column ${unsupportedHeaders.length === 1 ? 'header' : 'headers'} found: ${desc}. Download the standardized eligibility template and remove extra columns.`,
          422,
        );
      }
      // Also block populated data cells under blank/missing headers
      for (const dr of allRows.slice(i + 1)) {
        for (const [cIdx, dCell] of dr.cells.entries()) {
          if (!recognizedCols.has(cIdx) && (dCell.kind !== 'empty' || dCell.isFormula)) {
            if (dCell.rawValue.trim() !== '' || dCell.isFormula) {
              throw new ExcelSecurityError(
                'EXCEL_UNHEADERED_COLUMN',
                `Row ${dr.excelRowNumber} contains populated data in column ${cIdx + 1}, which has no recognized column header. Remove extra data columns before uploading.`,
                422,
              );
            }
          }
        }
      }
      headerRowIdx = i;
      columnMap = candidate as ParsedEligibilityWorkbook['columnMap'];
      break;
    }
  }
  if (headerRowIdx === -1 || !columnMap) {
    throw new ExcelSecurityError(
      'EXCEL_MISSING_REQUIRED_HEADER',
      `Worksheet "${targetSheetName}" is missing the required "Roll Number" column header. Download the standardized template and try again.`,
      422,
    );
  }

  const headerRow = allRows[headerRowIdx]!;
  const dataRows = allRows.slice(headerRowIdx + 1);
  if (dataRows.length === 0) {
    throw new ExcelSecurityError(
      'EXCEL_NO_DATA_ROWS',
      `Worksheet "${targetSheetName}" contains headers but zero student rows.`,
      422,
    );
  }
  if (dataRows.length > limits.maxDataRows) {
    throw new ExcelSecurityError(
      'EXCEL_ROW_LIMIT_EXCEEDED',
      `Workbook contains ${dataRows.length.toLocaleString('en-IN')} rows, exceeding the limit of ${limits.maxDataRows.toLocaleString('en-IN')}.`,
      422,
    );
  }

  return {
    selectedSheetName: targetSheetName,
    availableSheets,
    meta,
    headerRowNumber: headerRow.excelRowNumber,
    columnMap,
    dataRows,
  };
}

/**
 * Dual-layer parser for Bulk Verified Academic Register Sync workbooks (Task 5.2b).
 * Explicitly flags forbidden PlaceD-derived and unauthorized non-register headers.
 */
export async function parseAcademicRegisterWorkbookDirect(
  buffer: Buffer,
  limits: ExcelUploadLimits,
  preferredSheetName?: string | null,
): Promise<ParsedRegisterSyncWorkbook> {
  const { targetSheetName, availableSheets, meta, allRows } =
    await extractSafeWorkbookSheet(buffer, limits, {
      metaSheetName: REGISTER_SYNC_META_SHEET_NAME,
      primarySheetName: REGISTER_SYNC_PRIMARY_SHEET_NAME,
      preferredSheetName,
      emptyLabel: 'academic register',
    });

  let headerRowIdx = -1;
  let columnMap: ParsedRegisterSyncWorkbook['columnMap'] | null = null;
  let unauthorizedHeaders: ParsedRegisterSyncWorkbook['unauthorizedHeaders'] = [];

  for (let i = 0; i < Math.min(allRows.length, 5); i += 1) {
    const row = allRows[i]!;
    const candidate: Partial<Record<RegisterSyncColumnKey, number>> = {};
    const seenByKey = new Map<string, { header: string; colIdx: number }>();
    const bad: ParsedRegisterSyncWorkbook['unauthorizedHeaders'] = [];
    const headerCols = new Set<number>();
    let duplicateError: { key: string; first: { header: string; colIdx: number }; second: { header: string; colIdx: number } } | null = null;
    let formulaHeaderCol: number | null = null;
    let invalidHeaderType: { colIdx: number; kind: string } | null = null;

    const sortedCols = Array.from(row.cells.keys()).sort((a, b) => a - b);
    for (const colIdx of sortedCols) {
      const cell = row.cells.get(colIdx)!;
      if (cell.isFormula) {
        formulaHeaderCol = colIdx;
        continue;
      }
      if (cell.kind !== 'string') {
        invalidHeaderType = { colIdx, kind: cell.kind };
        continue;
      }
      const rawHeader = cell.rawValue.trim();
      if (!rawHeader) continue;
      headerCols.add(colIdx);
      const norm = normalizeHeader(rawHeader);
      if ((PLACED_DERIVED_FORBIDDEN_HEADERS as readonly string[]).some((h) => normalizeHeader(h) === norm)) {
        bad.push({ header: rawHeader, reason: 'PLACED_DERIVED' });
        continue;
      }
      if ((UNAUTHORIZED_REGISTER_HEADERS as readonly string[]).some((h) => normalizeHeader(h) === norm)) {
        bad.push({ header: rawHeader, reason: 'UNAUTHORIZED' });
        continue;
      }
      const key = matchRegisterHeaderKey(rawHeader);
      if (key !== null) {
        const prev = seenByKey.get(key);
        if (prev && !duplicateError) {
          duplicateError = { key, first: prev, second: { header: rawHeader, colIdx } };
        } else {
          seenByKey.set(key, { header: rawHeader, colIdx });
          candidate[key] = colIdx;
        }
      } else {
        bad.push({ header: rawHeader, reason: 'UNAUTHORIZED' });
      }
    }
    if (candidate.rollNumber !== undefined) {
      if (formulaHeaderCol !== null) {
        throw new ExcelSecurityError(
          'EXCEL_HEADER_FORMULA_FORBIDDEN',
          `Header cell in column ${formulaHeaderCol + 1} contains a formula, which is not permitted.`,
          422,
        );
      }
      if (invalidHeaderType !== null) {
        throw new ExcelSecurityError(
          'EXCEL_INVALID_HEADER_TYPE',
          `Header cell in column ${invalidHeaderType.colIdx + 1} must be text (found ${invalidHeaderType.kind}).`,
          422,
        );
      }
      if (duplicateError) {
        throw new ExcelSecurityError(
          'EXCEL_DUPLICATE_HEADER',
          `Duplicate or aliased column headers for "${duplicateError.key}": "${duplicateError.first.header}" (column ${duplicateError.first.colIdx + 1}) and "${duplicateError.second.header}" (column ${duplicateError.second.colIdx + 1}). Remove the duplicate column and upload again.`,
          422,
        );
      }
      for (const dr of allRows.slice(i + 1)) {
        for (const [cIdx, dCell] of dr.cells.entries()) {
          if (!headerCols.has(cIdx) && (dCell.kind !== 'empty' || dCell.isFormula)) {
            if (dCell.rawValue.trim() !== '' || dCell.isFormula) {
              throw new ExcelSecurityError(
                'EXCEL_UNHEADERED_COLUMN',
                `Row ${dr.excelRowNumber} contains populated data in column ${cIdx + 1}, which has no header. Remove extra data columns before uploading.`,
                422,
              );
            }
          }
        }
      }
      headerRowIdx = i;
      columnMap = candidate as ParsedRegisterSyncWorkbook['columnMap'];
      unauthorizedHeaders = bad;
      break;
    }
  }
  if (headerRowIdx === -1 || !columnMap) {
    throw new ExcelSecurityError(
      'EXCEL_MISSING_REQUIRED_HEADER',
      `Worksheet "${targetSheetName}" is missing the required "Roll Number" column header. Download the standardized Academic Register Sync template and try again.`,
      422,
    );
  }

  const headerRow = allRows[headerRowIdx]!;
  const dataRows = allRows.slice(headerRowIdx + 1);
  if (dataRows.length === 0) {
    throw new ExcelSecurityError(
      'EXCEL_NO_DATA_ROWS',
      `Worksheet "${targetSheetName}" contains headers but zero student rows.`,
      422,
    );
  }
  if (dataRows.length > limits.maxDataRows) {
    throw new ExcelSecurityError(
      'EXCEL_ROW_LIMIT_EXCEEDED',
      `Workbook contains ${dataRows.length.toLocaleString('en-IN')} rows, exceeding the limit of ${limits.maxDataRows.toLocaleString('en-IN')}.`,
      422,
    );
  }

  return {
    selectedSheetName: targetSheetName,
    availableSheets,
    meta,
    headerRowNumber: headerRow.excelRowNumber,
    columnMap,
    unauthorizedHeaders,
    dataRows,
  };
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Runs Academic Register Sync parsing inside the same isolated `worker_threads` sandbox.
 */
export async function parseAcademicRegisterWorkbookIsolated(
  buffer: Buffer,
  limits: ExcelUploadLimits,
  preferredSheetName?: string | null,
  timeoutMs = 15_000,
): Promise<ParsedRegisterSyncWorkbook> {
  const siblingWorker = path.resolve(MODULE_DIR, 'excel-parse-worker.js');
  const workerPath = fs.existsSync(siblingWorker)
    ? siblingWorker
    : path.resolve(MODULE_DIR, '../../dist/excel/excel-parse-worker.js');
  return new Promise<ParsedRegisterSyncWorkbook>((resolve, reject) => {
    const worker = new Worker(workerPath, {
      workerData: {
        parserKind: 'register_sync',
        bufferBytes: Uint8Array.from(buffer),
        limits,
        preferredSheetName: preferredSheetName ?? null,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: 256,
        maxYoungGenerationSizeMb: 64,
      },
    });

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      reject(
        new ExcelSecurityError(
          'EXCEL_PARSE_TIMEOUT',
          'Workbook parsing exceeded the allowed time limit.',
          422,
        ),
      );
    }, timeoutMs);

    worker.once(
      'message',
      (msg: {
        ok: boolean;
        data?: {
          selectedSheetName: string;
          availableSheets: string[];
          meta: Record<string, string>;
          headerRowNumber: number;
          columnMap: ParsedRegisterSyncWorkbook['columnMap'];
          unauthorizedHeaders: ParsedRegisterSyncWorkbook['unauthorizedHeaders'];
          dataRows: Array<{
            excelRowNumber: number;
            cells: Array<[number, ParsedExcelCell]>;
          }>;
        };
        error?: { code: string; message: string; status: number };
      }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!msg.ok) {
          reject(
            new ExcelSecurityError(
              msg.error?.code ?? 'INVALID_FILE_FORMAT',
              msg.error?.message ?? 'Unable to parse workbook.',
              msg.error?.status ?? 422,
            ),
          );
          return;
        }
        const d = msg.data!;
        resolve({
          selectedSheetName: d.selectedSheetName,
          availableSheets: d.availableSheets,
          meta: d.meta,
          headerRowNumber: d.headerRowNumber,
          columnMap: d.columnMap,
          unauthorizedHeaders: d.unauthorizedHeaders,
          dataRows: d.dataRows.map((r) => ({
            excelRowNumber: r.excelRowNumber,
            cells: new Map(r.cells),
          })),
        });
      },
    );

    worker.once('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new ExcelSecurityError(
          'INVALID_FILE_FORMAT',
          'Workbook failed isolated security parsing.',
          422,
        ),
      );
    });

    worker.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(
          new ExcelSecurityError(
            'INVALID_FILE_FORMAT',
            'Workbook parsing worker exited unexpectedly.',
            422,
          ),
        );
      }
    });
  });
}

/**
 * Executes workbook extraction & dual-layer parsing inside an isolated Node
 * `worker_threads` worker with hard memory and execution timeouts.
 */
export async function parseEligibilityWorkbookIsolated(
  buffer: Buffer,
  limits: ExcelUploadLimits,
  preferredSheetName?: string | null,
  timeoutMs = 15_000,
): Promise<ParsedEligibilityWorkbook> {
  const siblingWorker = path.resolve(MODULE_DIR, 'excel-parse-worker.js');
  const workerPath = fs.existsSync(siblingWorker)
    ? siblingWorker
    : path.resolve(MODULE_DIR, '../../dist/excel/excel-parse-worker.js');
  return new Promise<ParsedEligibilityWorkbook>((resolve, reject) => {
    const worker = new Worker(workerPath, {
      workerData: {
        bufferBytes: Uint8Array.from(buffer),
        limits,
        preferredSheetName: preferredSheetName ?? null,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: 256,
        maxYoungGenerationSizeMb: 64,
      },
    });

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      reject(
        new ExcelSecurityError(
          'EXCEL_PARSE_TIMEOUT',
          'Workbook parsing exceeded the allowed time limit.',
          422,
        ),
      );
    }, timeoutMs);

    worker.once(
      'message',
      (msg: {
        ok: boolean;
        data?: {
          selectedSheetName: string;
          availableSheets: string[];
          meta: Record<string, string>;
          headerRowNumber: number;
          columnMap: ParsedEligibilityWorkbook['columnMap'];
          dataRows: Array<{
            excelRowNumber: number;
            cells: Array<[number, ParsedExcelCell]>;
          }>;
        };
        error?: { code: string; message: string; status: number };
      }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!msg.ok) {
          reject(
            new ExcelSecurityError(
              msg.error?.code ?? 'INVALID_FILE_FORMAT',
              msg.error?.message ?? 'Unable to parse workbook.',
              msg.error?.status ?? 422,
            ),
          );
          return;
        }
        const d = msg.data!;
        resolve({
          selectedSheetName: d.selectedSheetName,
          availableSheets: d.availableSheets,
          meta: d.meta,
          headerRowNumber: d.headerRowNumber,
          columnMap: d.columnMap,
          dataRows: d.dataRows.map((r) => ({
            excelRowNumber: r.excelRowNumber,
            cells: new Map(r.cells),
          })),
        });
      },
    );

    worker.once('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new ExcelSecurityError(
          'INVALID_FILE_FORMAT',
          'Workbook failed isolated security parsing.',
          422,
        ),
      );
    });

    worker.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(
          new ExcelSecurityError(
            'INVALID_FILE_FORMAT',
            'Workbook parsing worker exited unexpectedly.',
            422,
          ),
        );
      }
    });
  });
}
