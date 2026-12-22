import {
  ELIGIBILITY_IMPORT_SCHEMA_VERSION,
  ELIGIBILITY_META_SHEET_NAME,
  ELIGIBILITY_PRIMARY_SHEET_NAME,
  ELIGIBILITY_TEMPLATE_COLUMNS,
  neutralizeSpreadsheetText,
  REGISTER_SYNC_META_SHEET_NAME,
  REGISTER_SYNC_PRIMARY_SHEET_NAME,
  REGISTER_SYNC_SCHEMA_VERSION,
  REGISTER_SYNC_TEMPLATE_COLUMNS,
  type EligibilityRunEntryView,
  type RegisterSyncEntryView,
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
 * Generates a standardized, formula-safe `.xlsx` template for Bulk Verified Academic
 * Register Sync (Task 5.2b / PM-14). Marks `Roll Number` strictly as TEXT (`@`),
 * documents blank-cell keep-existing semantics, M.Tech-only columns, and forbidden PlaceD fields.
 */
export async function buildAcademicRegisterTemplateXlsx(params: {
  seasonCode: string;
  seasonName: string;
  sampleStudents: Array<{
    rollNumber: string;
    fullName: string;
    branch: string;
    programmeType: 'B_TECH' | 'M_TECH';
  }>;
}): Promise<Buffer> {
  const headerRow: Row = REGISTER_SYNC_TEMPLATE_COLUMNS.map((col) => textCell(col, true));

  const sampleRows: Row[] = params.sampleStudents.map((s) => [
    textCell(s.rollNumber),
    textCell(s.fullName),
    textCell(s.branch),
    textCell(s.programmeType === 'M_TECH' ? '2' : '6'),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
    textCell(''),
  ]);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: REGISTER_SYNC_PRIMARY_SHEET_NAME,
      data: [headerRow, ...sampleRows],
      columns: REGISTER_SYNC_TEMPLATE_COLUMNS.map((c) => ({
        width: Math.max(16, Math.min(28, c.length + 6)),
      })),
    },
    {
      sheet: REGISTER_SYNC_META_SHEET_NAME,
      data: [
        [textCell('key', true), textCell('value', true)],
        [textCell('schema_version'), textCell(REGISTER_SYNC_SCHEMA_VERSION)],
        [textCell('season_id'), textCell(params.seasonCode)],
        [textCell('source_revision'), textCell(`Academic-${params.seasonCode}-r1`)],
        [textCell('prepared_at_utc'), textCell(new Date().toISOString())],
      ],
      columns: [{ width: 22 }, { width: 32 }],
    },
    {
      sheet: 'INSTRUCTIONS',
      data: [
        [textCell('NIT Delhi Placement Portal — Bulk Verified Academic Register Sync Instructions', true)],
        [textCell(`Target Season: ${params.seasonName} (${params.seasonCode})`)],
        [textCell('')],
        [textCell('1. Format Roll Number as TEXT (@) so leading zeros are preserved. Numeric/scientific values are rejected.')],
        [textCell('2. Do NOT use Excel formulas (=, +, -, @) in any cell.')],
        [textCell('3. BLANK CELLS KEEP EXISTING VALUES — blank cells NEVER erase or clear verified records.')],
        [textCell('4. OMITTED STUDENTS ARE UNTOUCHED — absent students are never deleted, deactivated, or modified.')],
        [textCell('5. Full Name is used solely as an identity cross-check against Roll Number to catch swapped IDs.')],
        [textCell('6. Latest Semester and Semester CGPA (0.00–10.00) must be supplied together when updating CGPA.')],
        [textCell('7. 10th Score, 12th Score, and Prior B.Tech CGPA (M.Tech only) require a matching Score Scale: PERCENTAGE, CGPA_10, or CGPA_4.')],
        [textCell('8. Prior B.Tech Branch/Passing Year/Institution/CGPA/Score Scale/Work Experience/Academic Gaps apply to M.Tech students ONLY (do not use for current B.Tech CGPA).')],
        [textCell('9. Active Backlog and Is PwD accept: Yes or No (true/false).')],
        [textCell('10. FORBIDDEN COLUMNS: PlaceD-derived fields (Min Elligible CTC, Blocking, Non Blocking, Eligibility Verdict),')],
        [textCell('    contact/PII columns (Personal Email, Contact Number, DOB, Address), Resume Link, and Verified Offers.')],
        [textCell('11. Confirming this sync flags affected active rosters for review — sends ZERO emails, never auto-rejects students.')],
      ],
      columns: [{ width: 108 }],
    },
  ];

  return writeXlsxFile(sheets).toBuffer();
}

/**
 * Generates a formula-safe validation report `.xlsx` for a staged Bulk Academic Register Sync batch.
 */
export async function buildAcademicRegisterValidationReportXlsx(params: {
  batchCode: string;
  seasonCode: string;
  sourceRevision: string;
  entries: RegisterSyncEntryView[];
  totalExpectedRows?: number;
}): Promise<Buffer> {
  const header: Row = [
    textCell('Row #', true),
    textCell('Raw Roll Number', true),
    textCell('Normalized Roll', true),
    textCell('Uploaded Name', true),
    textCell('Matched Name', true),
    textCell('Outcome', true),
    textCell('Severity', true),
    textCell('Changed Fields', true),
    textCell('Affected Roles', true),
    textCell('Action / Message', true),
  ];

  const body: Row[] = params.entries.map((e) => [
    textCell(String(e.rowNumber)),
    textCell(e.rawRollNumber),
    textCell(e.normalizedRollNumber),
    textCell(e.uploadedFullName ?? ''),
    textCell(e.matchedFullName ?? ''),
    textCell(e.validationOutcome),
    textCell(e.severity),
    textCell(
      e.diffs
        .map((d) => `${d.label}: ${d.previousDisplay} -> ${d.proposedDisplay}`)
        .join(' | '),
    ),
    textCell(String(e.affectedRolesCount)),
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
        { width: 28 },
        { width: 16 },
        { width: 48 },
        { width: 14 },
        { width: 60 },
      ],
    },
    {
      sheet: 'BATCH_SUMMARY',
      data: [
        [textCell('Batch Code', true), textCell(params.batchCode)],
        [textCell('Season', true), textCell(params.seasonCode)],
        [textCell('Source Revision', true), textCell(params.sourceRevision)],
        [textCell('Expected Rows', true), textCell(String(params.totalExpectedRows ?? params.entries.length))],
        [textCell('Exported Rows', true), textCell(String(params.entries.length))],
        [textCell('Generated At (UTC)', true), textCell(new Date().toISOString())],
      ],
      columns: [{ width: 22 }, { width: 38 }],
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
  totalExpectedRows?: number;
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
        [textCell('Expected Rows', true), textCell(String(params.totalExpectedRows ?? params.entries.length))],
        [textCell('Exported Rows', true), textCell(String(params.entries.length))],
        [textCell('Generated At (UTC)', true), textCell(new Date().toISOString())],
      ],
      columns: [{ width: 22 }, { width: 38 }],
    },
  ];

  return writeXlsxFile(sheets).toBuffer();
}
