import {
  ELIGIBILITY_IMPORT_SCHEMA_VERSION,
  ELIGIBILITY_META_SHEET_NAME,
  ELIGIBILITY_PRIMARY_SHEET_NAME,
  ELIGIBILITY_TEMPLATE_COLUMNS,
  neutralizeSpreadsheetText,
  type EligibilityRunEntryView,
} from '@placemd/contracts';
import writeXlsxFile, { type Row, type Sheet, type FileContent } from 'write-excel-file/node';

function textCell(value: string, bold = false) {
  return {
    type: String,
    value: neutralizeSpreadsheetText(value),
    format: '@',
    fontWeight: bold ? ('bold' as const) : undefined,
  };
}

/**
 * Generates a standardized, formula-safe `.xlsx` template bound to the selected
 * `(season, drive, role)` with explicit `@` text formatting on `Roll Number`,
 * optional `_HANDOFF_META` worksheet, and plain-English `INSTRUCTIONS`.
 */
export async function buildEligibilityTemplateXlsx(params: {
  seasonCode: string;
  driveCode: string;
  companyName: string;
  roleCode: string;
  roleTitle: string;
  sampleStudents: Array<{ rollNumber: string; fullName: string; branch: string }>;
}): Promise<Buffer> {
  const headerRow: Row = ELIGIBILITY_TEMPLATE_COLUMNS.map((col) => textCell(col, true));

  const sampleRows: Row[] = params.sampleStudents.map((s) => [
    textCell(s.rollNumber),
    textCell(s.fullName),
    textCell(s.branch),
    textCell(params.seasonCode),
    textCell(params.driveCode),
    textCell(params.roleCode),
    textCell('ELIGIBLE'),
    textCell(''),
  ]);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: ELIGIBILITY_PRIMARY_SHEET_NAME,
      data: [headerRow, ...sampleRows],
      columns: [
        { width: 18 },
        { width: 26 },
        { width: 14 },
        { width: 12 },
        { width: 22 },
        { width: 24 },
        { width: 20 },
        { width: 24 },
      ],
    },
    {
      sheet: ELIGIBILITY_META_SHEET_NAME,
      data: [
        [textCell('key', true), textCell('value', true)],
        [textCell('schema_version'), textCell(ELIGIBILITY_IMPORT_SCHEMA_VERSION)],
        [textCell('producer'), textCell('MANUAL_EXCEL')],
        [textCell('season_id'), textCell(params.seasonCode)],
        [textCell('drive_id'), textCell(params.driveCode)],
        [textCell('drive_role_id'), textCell(params.roleCode)],
        [textCell('source_revision'), textCell(`${params.seasonCode}-Rev1`)],
        [textCell('import_mode'), textCell('FULL_REPLACEMENT')],
        [textCell('prepared_at_utc'), textCell(new Date().toISOString())],
      ],
      columns: [{ width: 22 }, { width: 32 }],
    },
    {
      sheet: 'INSTRUCTIONS',
      data: [
        [textCell('NIT Delhi Placement Portal — Eligibility Roster Import Instructions', true)],
        [textCell(`Target Drive: ${params.companyName} (${params.driveCode})`)],
        [textCell(`Target Role: ${params.roleTitle} (${params.roleCode})`)],
        [textCell(`Placement Season: ${params.seasonCode}`)],
        [textCell('')],
        [textCell('1. Always format the Roll Number column as TEXT (@) so leading zeros are preserved.')],
        [textCell('2. Do NOT use Excel formulas (=, +, -, @) in Roll Number, Season, Drive ID, Role ID, or Verdict cells.')],
        [textCell('3. Numeric or scientific-notation roll numbers (e.g., 2.60E+07) are rejected automatically.')],
        [textCell('4. Remove any sample placeholder rows before uploading your real reviewed shortlist.')],
        [textCell('5. Valid Eligibility Verdict values: ELIGIBLE, NEEDS_REVIEW, INELIGIBLE.')],
        [textCell('6. Omitting previously eligible students in FULL_REPLACEMENT mode flags them for review — never auto-rejects.')],
        [textCell('7. Uploading and approving a roster sends ZERO automatic emails or invitations.')],
      ],
      columns: [{ width: 92 }],
    },
  ];

  return writeXlsxFile(sheets).toBuffer();
}

/**
 * Generates a formula-safe validation report `.xlsx` for a staged eligibility run
 * so coordinators can fix row-level errors offline and re-upload cleanly.
 */
export async function buildValidationReportXlsx(params: {
  handoffRunCode: string;
  roleTitle: string;
  sourceRevision: string;
  entries: EligibilityRunEntryView[];
}): Promise<Buffer> {
  const header: Row = [
    textCell('Row #', true),
    textCell('Raw Roll Number', true),
    textCell('Normalized Roll', true),
    textCell('Uploaded Name', true),
    textCell('Matched Name', true),
    textCell('Verdict', true),
    textCell('Outcome', true),
    textCell('Severity', true),
    textCell('Diff Bucket', true),
    textCell('Action / Message', true),
  ];

  const body: Row[] = params.entries.map((e) => [
    textCell(String(e.rowNumber)),
    textCell(e.rawRollNumber),
    textCell(e.normalizedRollNumber),
    textCell(e.uploadedFullName ?? ''),
    textCell(e.matchedFullName ?? ''),
    textCell(e.verdict),
    textCell(e.validationOutcome),
    textCell(e.severity),
    textCell(e.diffBucket),
    textCell(e.message),
  ]);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: 'VALIDATION_REPORT',
      data: [header, ...body],
      columns: [
        { width: 8 },
        { width: 20 },
        { width: 18 },
        { width: 22 },
        { width: 22 },
        { width: 15 },
        { width: 26 },
        { width: 16 },
        { width: 15 },
        { width: 58 },
      ],
    },
    {
      sheet: 'RUN_SUMMARY',
      data: [
        [textCell('Handoff Run', true), textCell(params.handoffRunCode)],
        [textCell('Role', true), textCell(params.roleTitle)],
        [textCell('Source Revision', true), textCell(params.sourceRevision)],
        [textCell('Generated At (UTC)', true), textCell(new Date().toISOString())],
      ],
      columns: [{ width: 22 }, { width: 38 }],
    },
  ];

  return writeXlsxFile(sheets).toBuffer();
}
