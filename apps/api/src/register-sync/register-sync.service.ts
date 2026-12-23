import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACADEMIC_VALIDATION_BOUNDS,
  CancelRegisterSyncRequestSchema,
  ConfirmRegisterSyncRequestSchema,
  formatAcademicFieldValue,
  MTECH_ONLY_REGISTER_FIELDS,
  REGISTER_FIELD_LABELS,
  RegisterSyncPreviewFilterSchema,
  RegisterSyncSortFieldSchema,
  RosterSortDirSchema,
  StageRegisterSyncMetaSchema,
  type CorrectionFieldName,
  type RegisterFieldDiff,
  type RegisterSyncAffectedDriveView,
  type RegisterSyncBatchStatus,
  type RegisterSyncBatchSummaryView,
  type RegisterSyncColumnKey,
  type RegisterSyncEntryView,
  type RegisterSyncPreviewFilter,
  type RegisterSyncPreviewView,
  type RegisterSyncSeasonOption,
  type RegisterSyncSeverity,
  type RegisterSyncSortField,
  type RegisterSyncSummaryCounts,
  type RegisterSyncValidationOutcome,
  type RegisterSyncWorkspaceView,
} from '@placemd/contracts';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  and,
  auditEvents,
  desc,
  driveRoles,
  drives,
  eligibilityReviewEvents,
  eq,
  inArray,
  isNull,
  ne,
  placementSeasons,
  registerSyncBatches,
  registerSyncEntries,
  rosterEntries,
  seasonMemberships,
  sql,
  studentProfiles,
  userRoleAssignments,
  users,
  type DatabaseClient,
} from '@placemd/db';
import type { RequestAuthContext } from '../auth/decorators.js';
import { DenialWithAuditError, runWithDenialAudit } from '../auth/denial-audit.js';
import { AccessError } from '../auth/errors.js';
import type { ApiEnv } from '../env.js';
import { decodeExcelMetaHeader, sanitizeXlsxFilename } from '../excel/excel-limits.js';
import {
  buildAcademicRegisterTemplateXlsx,
  buildAcademicRegisterValidationReportXlsx,
} from '../excel/excel-writer.js';
import {
  parseAcademicRegisterWorkbookIsolated,
  type ParsedExcelCell,
} from '../excel/ooxml-parser.js';
import { ExcelSecurityError } from '../excel/zip-preflight.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../tokens.js';

type Tx = Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0];
type ScoreScale = 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLL_SAFE_RE = /^[A-Z0-9][A-Z0-9._/-]{1,39}$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const DECIMAL_2_RE = /^\d+(?:\.\d{1,2})?$/;
const INT_RE = /^\d+$/;

function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseUuid(raw: string | undefined, code: string, msg: string): string {
  if (!raw || !UUID_RE.test(raw)) {
    throw new AccessError(HttpStatus.BAD_REQUEST, code, msg);
  }
  return raw;
}

function normalizeText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeRollValue(raw: string): string {
  return raw.trim().toUpperCase();
}

function hasCellContent(cell: ParsedExcelCell | undefined): boolean {
  if (!cell) return false;
  if (cell.isFormula) return true;
  if (cell.kind === 'empty') return false;
  return cell.rawValue.trim().length > 0;
}

function parseStrictText(
  cell: ParsedExcelCell | undefined,
  label: string,
  maxLen: number,
  rejectNumeric = false,
): { ok: true; value: string | null } | { ok: false; code: string; message: string } {
  if (!hasCellContent(cell)) return { ok: true, value: null };
  if (cell!.isFormula) {
    return {
      ok: false,
      code: 'FORMULA_NOT_ALLOWED',
      message: `${label} contains an Excel formula. Paste plain values instead.`,
    };
  }
  if (cell!.kind === 'boolean' || cell!.kind === 'error') {
    return {
      ok: false,
      code: 'INVALID_CELL_TYPE',
      message: `${label} contains an unsupported Excel value ("${cell!.rawValue}").`,
    };
  }
  if (rejectNumeric && cell!.kind === 'number') {
    return {
      ok: false,
      code: 'AMBIGUOUS_NUMERIC_IDENTIFIER',
      message: `${label} is stored as a numeric/scientific value ("${cell!.rawValue}"). Format the column as Text (@) so leading zeros are preserved.`,
    };
  }
  const trimmed = cell!.rawValue.trim();
  if (FORMULA_PREFIX_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'FORMULA_PREFIX_NOT_ALLOWED',
      message: `${label} starts with a formula-like character ("${trimmed[0]}"). Remove it before importing.`,
    };
  }
  if (trimmed.length > maxLen) {
    return {
      ok: false,
      code: 'VALUE_TOO_LONG',
      message: `${label} must be ${maxLen} characters or fewer.`,
    };
  }
  return { ok: true, value: trimmed };
}

function parseOptionalInt(
  cell: ParsedExcelCell | undefined,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false; code: string; message: string } {
  if (!hasCellContent(cell)) return { ok: true, value: null };
  if (cell!.isFormula) {
    return { ok: false, code: 'FORMULA_NOT_ALLOWED', message: `${label} contains an Excel formula.` };
  }
  if (cell!.kind === 'boolean' || cell!.kind === 'error') {
    return { ok: false, code: 'INVALID_CELL_TYPE', message: `${label} has an unsupported value ("${cell!.rawValue}").` };
  }
  const raw = cell!.rawValue.trim();
  if (FORMULA_PREFIX_RE.test(raw)) {
    return { ok: false, code: 'FORMULA_PREFIX_NOT_ALLOWED', message: `${label} cannot start with "${raw[0]}".` };
  }
  if (!INT_RE.test(raw)) {
    return { ok: false, code: 'INVALID_INTEGER', message: `${label} must be a whole number (got "${raw}").` };
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < min || n > max) {
    return { ok: false, code: 'OUT_OF_RANGE', message: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: n };
}

function parseOptionalBool(
  cell: ParsedExcelCell | undefined,
  label: string,
): { ok: true; value: boolean | null } | { ok: false; code: string; message: string } {
  if (!hasCellContent(cell)) return { ok: true, value: null };
  if (cell!.isFormula) {
    return { ok: false, code: 'FORMULA_NOT_ALLOWED', message: `${label} contains an Excel formula.` };
  }
  if (cell!.kind === 'error') {
    return { ok: false, code: 'INVALID_CELL_TYPE', message: `${label} contains an Excel error.` };
  }
  if (cell!.kind === 'boolean') {
    return { ok: true, value: cell!.rawValue === '1' || cell!.rawValue.toLowerCase() === 'true' };
  }
  const raw = cell!.rawValue.trim().toLowerCase();
  if (FORMULA_PREFIX_RE.test(raw)) {
    return { ok: false, code: 'FORMULA_PREFIX_NOT_ALLOWED', message: `${label} cannot start with "${raw[0]}".` };
  }
  if (raw === 'yes' || raw === 'true' || raw === 'y') return { ok: true, value: true };
  if (raw === 'no' || raw === 'false' || raw === 'n') return { ok: true, value: false };
  return { ok: false, code: 'INVALID_BOOLEAN', message: `${label} must be Yes or No (got "${cell!.rawValue.trim()}").` };
}

function parseOptionalScale(
  cell: ParsedExcelCell | undefined,
  label: string,
): { ok: true; value: ScoreScale | null } | { ok: false; code: string; message: string } {
  if (!hasCellContent(cell)) return { ok: true, value: null };
  if (cell!.isFormula) {
    return { ok: false, code: 'FORMULA_NOT_ALLOWED', message: `${label} contains an Excel formula.` };
  }
  if (cell!.kind !== 'string') {
    return { ok: false, code: 'INVALID_SCORE_SCALE', message: `${label} must be PERCENTAGE, CGPA_10, or CGPA_4.` };
  }
  const raw = cell!.rawValue.trim().toUpperCase().replace(/\s+/g, '_');
  if (raw === 'PERCENTAGE' || raw === '%' || raw === 'PCT') return { ok: true, value: 'PERCENTAGE' };
  if (raw === 'CGPA_10' || raw === 'CGPA10' || raw === '10') return { ok: true, value: 'CGPA_10' };
  if (raw === 'CGPA_4' || raw === 'CGPA4' || raw === '4') return { ok: true, value: 'CGPA_4' };
  return {
    ok: false,
    code: 'INVALID_SCORE_SCALE',
    message: `${label} must be PERCENTAGE, CGPA_10, or CGPA_4 (got "${cell!.rawValue.trim()}").`,
  };
}

function parseOptionalDecimal(
  cell: ParsedExcelCell | undefined,
  label: string,
  max: number,
): { ok: true; value: string | null } | { ok: false; code: string; message: string } {
  if (!hasCellContent(cell)) return { ok: true, value: null };
  if (cell!.isFormula) {
    return { ok: false, code: 'FORMULA_NOT_ALLOWED', message: `${label} contains an Excel formula.` };
  }
  if (cell!.kind === 'boolean' || cell!.kind === 'error') {
    return { ok: false, code: 'INVALID_CELL_TYPE', message: `${label} has an unsupported value.` };
  }
  const raw = cell!.rawValue.trim();
  if (FORMULA_PREFIX_RE.test(raw)) {
    return { ok: false, code: 'FORMULA_PREFIX_NOT_ALLOWED', message: `${label} cannot start with "${raw[0]}".` };
  }
  // Allow Excel numeric floats with harmless trailing digits when formatted cleanly; reject >2 decimals
  let normalized = raw;
  if (cell!.kind === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      return { ok: false, code: 'INVALID_NUMBER', message: `${label} is not a finite number.` };
    }
    const rounded = Math.round(n * 100) / 100;
    if (Math.abs(n - rounded) > 1e-6) {
      return { ok: false, code: 'TOO_MANY_DECIMALS', message: `${label} accepts at most 2 decimal places (got "${raw}").` };
    }
    normalized = rounded.toFixed(2);
  }
  if (!DECIMAL_2_RE.test(normalized)) {
    return { ok: false, code: 'INVALID_DECIMAL', message: `${label} must be a non-negative number with up to 2 decimal places (got "${raw}").` };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > max) {
    return { ok: false, code: 'OUT_OF_RANGE', message: `${label} must be between 0.00 and ${max.toFixed(2)}.` };
  }
  return { ok: true, value: num.toFixed(2) };
}

function emptyCounts(totalRows = 0): RegisterSyncSummaryCounts {
  return {
    totalRows,
    matchedStudents: 0,
    changedStudents: 0,
    unchangedStudents: 0,
    omittedUntouchedCount: 0,
    blockingErrorCount: 0,
    conflictCount: 0,
    warningCount: 0,
    selfConflictCount: 0,
    totalFieldChanges: 0,
    affectedStudentsWithActiveDrives: 0,
    affectedDrivesCount: 0,
    affectedRolesCount: 0,
  };
}

function parseCounts(raw: Record<string, unknown> | null | undefined): RegisterSyncSummaryCounts {
  const base = emptyCounts();
  if (!raw) return base;
  for (const key of Object.keys(base) as Array<keyof RegisterSyncSummaryCounts>) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isFinite(v)) base[key] = v;
  }
  return base;
}

function formatScoreDisplay(val: string | null, scale: ScoreScale | null): string {
  if (val === null) return 'Not recorded';
  if (scale === 'PERCENTAGE') return `${val}%`;
  if (scale === 'CGPA_10') return `${val} / 10`;
  if (scale === 'CGPA_4') return `${val} / 4`;
  return `${val} (scale unknown)`;
}

function formatBoolDisplay(val: boolean | null): string {
  if (val === null) return 'Not recorded';
  return val ? 'Yes' : 'No';
}

function parseExplicitPreparedAt(raw: string | null | undefined): Date | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AccessError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'INVALID_PREPARED_AT_UTC',
      `Invalid prepared_at_utc timestamp "${trimmed}". Supply a valid ISO-8601 UTC datetime or leave it blank.`,
    );
  }
  return parsed;
}

interface FreshnessTarget {
  registerRevision: number;
  lastSyncedAt: Date | null;
}

/**
 * Shared academic source freshness check (A02) executed identically during staging,
 * preview refresh, and locked transactional confirmation.
 * Compares explicit source timestamps against BOTH the latest confirmed bulk sync
 * AND each targeted changed student's authoritative `last_synced_at`, and flags
 * missing provenance whenever overwriting previously verified/synced records.
 */
function evaluateRegisterSyncFreshness(params: {
  explicitAsOf: Date | null;
  effectiveAcademicRev: number | null;
  latestConfirmedAsOf: Date | null;
  maxLiveRegRev: number;
  changedTargets: FreshnessTarget[];
}): {
  staleWarning: boolean;
  externalSourceRegressed: boolean;
  staleReasons: string[];
} {
  const staleReasons: string[] = [];
  let externalSourceRegressed = false;

  if (
    params.explicitAsOf &&
    params.latestConfirmedAsOf &&
    params.explicitAsOf.getTime() < params.latestConfirmedAsOf.getTime()
  ) {
    externalSourceRegressed = true;
    staleReasons.push(
      `Uploaded preparation timestamp (${params.explicitAsOf.toISOString()}) is older than the last applied register sync (${params.latestConfirmedAsOf.toISOString()}).`,
    );
  }

  if (params.explicitAsOf) {
    const perStudentNewerSyncCount = params.changedTargets.filter(
      (t) =>
        t.lastSyncedAt !== null &&
        params.explicitAsOf!.getTime() < t.lastSyncedAt.getTime(),
    ).length;
    if (perStudentNewerSyncCount > 0) {
      externalSourceRegressed = true;
      staleReasons.push(
        `Uploaded preparation timestamp (${params.explicitAsOf.toISOString()}) is older than the latest verified academic update of ${perStudentNewerSyncCount} targeted ${perStudentNewerSyncCount === 1 ? 'student' : 'students'}.`,
      );
    }
  }

  if (params.effectiveAcademicRev !== null && params.effectiveAcademicRev < params.maxLiveRegRev) {
    externalSourceRegressed = true;
    staleReasons.push(
      `Declared academic register revision (${params.effectiveAcademicRev}) is older than the current highest verified student record revision (${params.maxLiveRegRev}).`,
    );
  }

  if (params.effectiveAcademicRev !== null) {
    const perStudentRegressedCount = params.changedTargets.filter(
      (t) => t.registerRevision > params.effectiveAcademicRev!,
    ).length;
    if (perStudentRegressedCount > 0) {
      externalSourceRegressed = true;
      staleReasons.push(
        `Declared academic register revision (${params.effectiveAcademicRev}) is older than the current verified revision of ${perStudentRegressedCount} targeted ${perStudentRegressedCount === 1 ? 'student' : 'students'}.`,
      );
    }
  }

  const missingRevOnVerifiedCount =
    params.effectiveAcademicRev === null
      ? params.changedTargets.filter(
          (t) => t.registerRevision > 0 || t.lastSyncedAt !== null,
        ).length
      : 0;
  if (missingRevOnVerifiedCount > 0) {
    staleReasons.push(
      `No academic register revision was provided for ${missingRevOnVerifiedCount} ${missingRevOnVerifiedCount === 1 ? 'row' : 'rows'} updating previously verified student records. Verify source freshness before applying.`,
    );
  }

  const missingTimestampOnSyncedCount =
    params.explicitAsOf === null
      ? params.changedTargets.filter((t) => t.lastSyncedAt !== null).length
      : 0;
  if (missingTimestampOnSyncedCount > 0) {
    staleReasons.push(
      `No external preparation timestamp was provided for ${missingTimestampOnSyncedCount} ${missingTimestampOnSyncedCount === 1 ? 'row' : 'rows'} updating previously synced student records. Verify source freshness before applying.`,
    );
  }

  return {
    staleWarning: staleReasons.length > 0,
    externalSourceRegressed,
    staleReasons,
  };
}

interface ProposedAcademicValues {
  programmeBranch?: string;
  semesterNumber?: number;
  semesterCgpa?: string;
  hasActiveBacklog?: boolean;
  tenthPassingYear?: number;
  tenthScore?: string;
  tenthScoreScale?: ScoreScale;
  tenthBoard?: string;
  twelfthPassingYear?: number;
  twelfthScore?: string;
  twelfthScoreScale?: ScoreScale;
  twelfthBoard?: string;
  isPwd?: boolean;
  ugBranch?: string;
  ugPassingYear?: number;
  ugInstitutionName?: string;
  ugCgpa?: string;
  ugScoreScale?: ScoreScale;
  postUgWorkExperience?: string;
  academicGaps?: number;
}

@Injectable()
export class RegisterSyncService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Academic register sync service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async getDbClock(tx: Tx): Promise<Date> {
    const res = await tx.execute<{ now: Date }>(sql`SELECT clock_timestamp() AS now`);
    return new Date(res.rows[0]?.now ?? new Date());
  }

  /**
   * Administrator-only authorization guard with live `FOR SHARE` lock on role grant.
   */
  private async assertAdminGrant(tx: Tx, auth: RequestAuthContext, requireLock: boolean): Promise<void> {
    if (auth.activeRoleContext !== 'ADMIN') {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'ADMIN_ONLY_OPERATION',
          'Only administrators can perform bulk academic register synchronization.',
        ),
        {
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'register_sync_batch',
          entityId: auth.userId,
          action: 'REGISTER_SYNC_NON_ADMIN_DENIED',
          reason: 'Non-admin attempted academic register sync operation.',
        },
      );
    }
    const q = tx
      .select({ id: userRoleAssignments.id })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, auth.userId),
          eq(userRoleAssignments.role, 'ADMIN'),
          isNull(userRoleAssignments.revokedAt),
        ),
      );
    const grants = requireLock ? await q.for('share') : await q;
    if (grants.length === 0) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'ROLE_GRANT_REVOKED',
        'Your administrator role assignment is no longer valid.',
      );
    }
  }

  private async loadSeasonOptions(tx: Tx): Promise<RegisterSyncSeasonOption[]> {
    const seasons = await tx
      .select()
      .from(placementSeasons)
      .orderBy(desc(placementSeasons.startsAt));

    const stats = await tx.execute<{
      season_id: string;
      student_count: string;
      max_reg_rev: string;
      acad_change_seq: string;
      open_corr_count: string;
    }>(sql`
      SELECT
        ps."id" AS season_id,
        COUNT(DISTINCT sm."id")::text AS student_count,
        COALESCE(MAX(sp."register_revision"), 0)::text AS max_reg_rev,
        ps."academic_change_seq"::text AS acad_change_seq,
        (
          SELECT COUNT(*)::text
          FROM "app"."academic_correction_requests" acr
          WHERE acr."season_id" = ps."id"
            AND acr."status" IN ('SUBMITTED', 'APPROVED_PENDING_REGISTER_SYNC')
        ) AS open_corr_count
      FROM "app"."placement_seasons" ps
      LEFT JOIN "app"."season_memberships" sm ON sm."season_id" = ps."id"
      LEFT JOIN "app"."student_profiles" sp ON sp."season_membership_id" = sm."id"
      GROUP BY ps."id"
    `);
    const byId = new Map(stats.rows.map((r) => [r.season_id, r]));
    return seasons.map((s) => {
      const st = byId.get(s.id);
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        status: s.status,
        studentCount: Number(st?.student_count ?? '0'),
        maxRegisterRevision: Number(st?.max_reg_rev ?? '0'),
        academicChangeSeq: Number(st?.acad_change_seq ?? '0'),
        openCorrectionCount: Number(st?.open_corr_count ?? '0'),
      };
    });
  }

  private mapBatchSummary(
    batch: typeof registerSyncBatches.$inferSelect,
    seasonCode: string,
    userById: Map<string, { fullName: string; canonicalCode: string }>,
    previewToken: string | null = null,
  ): RegisterSyncBatchSummaryView {
    const stager = userById.get(batch.stagedByUserId);
    const confirmer = batch.confirmedByUserId ? userById.get(batch.confirmedByUserId) : undefined;
    const appliedCounts =
      batch.appliedSummaryCounts && typeof batch.appliedSummaryCounts === 'object'
        ? parseCounts(batch.appliedSummaryCounts)
        : null;
    return {
      id: batch.id,
      batchCode: batch.batchCode,
      seasonId: batch.seasonId,
      seasonCode,
      sourceFilename: batch.sourceFilename,
      sourceRevision: batch.sourceRevision,
      academicRegisterRev: batch.academicRegisterRev,
      asOfUtc: batch.asOf ? batch.asOf.toISOString() : null,
      fileSha256: batch.fileSha256,
      expectedBaseRevision: batch.expectedBaseRevision,
      status: batch.status as RegisterSyncBatchStatus,
      staleWarning: batch.staleWarning,
      externalSourceRegressed: batch.externalSourceRegressed,
      staleOverrideApplied: batch.staleOverrideApplied,
      staleOverrideReason: batch.staleOverrideReason,
      staleReasons: batch.staleReasons ?? [],
      errorSummary: batch.errorSummary,
      counts: appliedCounts ?? parseCounts(batch.summaryCounts),
      appliedCounts,
      stagedByName: stager?.fullName ?? 'Former Admin',
      stagedByCode: stager?.canonicalCode ?? 'UNKNOWN',
      confirmedByName: confirmer?.fullName ?? null,
      confirmedAt: batch.confirmedAt ? batch.confirmedAt.toISOString() : null,
      rejectedReason: batch.rejectedReason,
      createdAt: batch.createdAt.toISOString(),
      previewToken,
    };
  }

  private async getWorkspaceInTx(
    tx: Tx,
    selectedSeasonId?: string,
  ): Promise<RegisterSyncWorkspaceView> {
    const seasons = await this.loadSeasonOptions(tx);
    const selectedSeason =
      (selectedSeasonId ? seasons.find((s) => s.id === selectedSeasonId) : undefined) ??
      seasons.find((s) => s.status === 'OPEN') ??
      seasons[0] ??
      null;

    if (!selectedSeason) {
      return {
        seasons,
        selectedSeason: null,
        uploadLimits: this.env.excelUploadLimits,
        batches: [],
      };
    }

    const batchRows = await tx
      .select()
      .from(registerSyncBatches)
      .where(eq(registerSyncBatches.seasonId, selectedSeason.id))
      .orderBy(desc(registerSyncBatches.createdAt))
      .limit(25);

    const userIds = new Set<string>();
    for (const b of batchRows) {
      userIds.add(b.stagedByUserId);
      if (b.confirmedByUserId) userIds.add(b.confirmedByUserId);
    }
    const uRows =
      userIds.size > 0
        ? await tx
            .select({ id: users.id, fullName: users.fullName, canonicalCode: users.canonicalCode })
            .from(users)
            .where(inArray(users.id, Array.from(userIds)))
        : [];
    const userById = new Map(uRows.map((u) => [u.id, u]));

    return {
      seasons,
      selectedSeason,
      uploadLimits: this.env.excelUploadLimits,
      batches: batchRows.map((b) => this.mapBatchSummary(b, selectedSeason.code, userById, null)),
    };
  }

  async getWorkspace(
    auth: RequestAuthContext,
    rawSeasonId?: string,
  ): Promise<RegisterSyncWorkspaceView> {
    const seasonId = rawSeasonId
      ? parseUuid(rawSeasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.')
      : undefined;
    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, false);
        return this.getWorkspaceInTx(tx, seasonId);
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Template Download (.xlsx, @ text format, permitted/forbidden guide)      */
  /* ------------------------------------------------------------------------ */

  async downloadTemplate(
    auth: RequestAuthContext,
    rawSeasonId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const seasonId = parseUuid(rawSeasonId, 'INVALID_SEASON_ID', 'Select a valid placement season.');
    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, false);
        const [season] = await tx
          .select()
          .from(placementSeasons)
          .where(eq(placementSeasons.id, seasonId));
        if (!season) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'SEASON_NOT_FOUND', 'Placement season not found.');
        }

        const sampleStudents = await tx
          .select({
            rollNumber: seasonMemberships.rollNumber,
            fullName: users.fullName,
            branch: seasonMemberships.programmeBranch,
            programmeType: seasonMemberships.programmeType,
          })
          .from(seasonMemberships)
          .innerJoin(users, eq(users.id, seasonMemberships.userId))
          .where(
            and(
              eq(seasonMemberships.seasonId, season.id),
              ne(seasonMemberships.userId, auth.userId),
            ),
          )
          .limit(2);

        const buffer = await buildAcademicRegisterTemplateXlsx({
          seasonCode: season.code,
          seasonName: season.name,
          sampleStudents,
        });
        return {
          buffer,
          filename: `Academic-Register-Sync-Template-${season.code}.xlsx`,
        };
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Stage .xlsx Academic Register Sync Batch (Zero Side Effects)             */
  /* ------------------------------------------------------------------------ */

  async stageBatch(
    auth: RequestAuthContext,
    rawMetaHeader: string | undefined,
    rawXlsxBody: unknown,
    requestId?: string,
  ): Promise<RegisterSyncPreviewView> {
    const parsedMeta = StageRegisterSyncMetaSchema.safeParse(decodeExcelMetaHeader(rawMetaHeader));
    if (!parsedMeta.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsedMeta.error.issues[0]?.message ?? 'Invalid register sync metadata.',
      );
    }
    const meta = parsedMeta.data;
    const safeFilename = sanitizeXlsxFilename(meta.originalFilename);

    if (!Buffer.isBuffer(rawXlsxBody)) {
      throw new AccessError(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'EXCEL_CONTENT_TYPE_REQUIRED',
        'Upload .xlsx files as raw binary content.',
      );
    }
    if (rawXlsxBody.length > this.env.excelUploadLimits.maxFileBytes) {
      throw new AccessError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'EXCEL_FILE_TOO_LARGE',
        `Workbook exceeds the ${Math.round(this.env.excelUploadLimits.maxFileBytes / (1024 * 1024))} MB upload limit.`,
      );
    }

    const fileSha256 = sha256Hex(rawXlsxBody);
    const { db } = this.requireDb();

    // Parse inside isolated worker thread (reuses 5.2a yauzl/formula/read-excel-file pipeline!)
    let parsedBook;
    try {
      parsedBook = await parseAcademicRegisterWorkbookIsolated(
        rawXlsxBody,
        this.env.excelUploadLimits,
        meta.sheetName,
      );
    } catch (err) {
      if (err instanceof ExcelSecurityError) {
        throw new AccessError(err.status, err.code, err.message);
      }
      throw new AccessError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_FILE_FORMAT',
        'Uploaded workbook could not be parsed safely.',
      );
    }

    // Explicitly block PlaceD-derived policy columns and unauthorized non-register columns!
    if (parsedBook.unauthorizedHeaders.length > 0) {
      const placedCols = parsedBook.unauthorizedHeaders.filter((h) => h.reason === 'PLACED_DERIVED');
      if (placedCols.length > 0) {
        throw new AccessError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'PLACED_DERIVED_COLUMN_FORBIDDEN',
          `PlaceD-derived policy columns cannot be imported via Academic Register Sync: ${placedCols.map((c) => c.header).join(', ')}. Keep PlaceD outputs strictly read-only.`,
        );
      }
      throw new AccessError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'UNAUTHORIZED_COLUMN',
        `Unsupported or protected columns detected in Academic Register workbook: ${parsedBook.unauthorizedHeaders.map((c) => c.header).join(', ')}. Use the standardized template.`,
      );
    }

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, true);
        const [season] = await tx
          .select()
          .from(placementSeasons)
          .where(eq(placementSeasons.id, meta.seasonId));
        if (!season) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'SEASON_NOT_FOUND', 'Placement season not found.');
        }

        const wbMeta = parsedBook.meta;
        if (wbMeta.schema_version && wbMeta.schema_version !== '1.0') {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'UNSUPPORTED_SCHEMA_VERSION',
            `Unsupported register sync schema_version "${wbMeta.schema_version}" (expected "1.0").`,
          );
        }
        if (wbMeta.season_id && wbMeta.season_id !== season.code && wbMeta.season_id !== season.id) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'WRONG_SEASON',
            `Workbook targets season "${wbMeta.season_id}", not "${season.code}".`,
          );
        }

        const now = await this.getDbClock(tx);
        const explicitAsOf = parseExplicitPreparedAt(
          meta.preparedAtUtc || wbMeta.prepared_at_utc,
        );
        const effectiveAcademicRev =
          meta.academicRegisterRev ??
          (wbMeta.academic_register_rev && INT_RE.test(wbMeta.academic_register_rev)
            ? Number.parseInt(wbMeta.academic_register_rev, 10)
            : null);

        // Load cohort, current profiles, semester history, open corrections, active roster entries, and other-season rolls
        const [
          seasonMembers,
          otherSeasonRolls,
          semRecords,
          openCorrections,
          activeRosterRows,
          latestConfirmedBatches,
        ] = await Promise.all([
          tx
            .select({
              id: seasonMemberships.id,
              userId: seasonMemberships.userId,
              rollNumber: seasonMemberships.rollNumber,
              programmeType: seasonMemberships.programmeType,
              programmeBranch: seasonMemberships.programmeBranch,
              fullName: users.fullName,
              profile: studentProfiles,
            })
            .from(seasonMemberships)
            .innerJoin(users, eq(users.id, seasonMemberships.userId))
            .leftJoin(studentProfiles, eq(studentProfiles.seasonMembershipId, seasonMemberships.id))
            .where(eq(seasonMemberships.seasonId, season.id)),
          tx
            .select({ rollNumber: seasonMemberships.rollNumber })
            .from(seasonMemberships)
            .where(ne(seasonMemberships.seasonId, season.id)),
          tx
            .select({
              seasonMembershipId: academicSemesterRecords.seasonMembershipId,
              semesterNumber: academicSemesterRecords.semesterNumber,
              cgpaValue: academicSemesterRecords.cgpaValue,
              registerRevision: academicSemesterRecords.registerRevision,
              isLatest: academicSemesterRecords.isLatest,
            })
            .from(academicSemesterRecords)
            .innerJoin(seasonMemberships, eq(seasonMemberships.id, academicSemesterRecords.seasonMembershipId))
            .where(eq(seasonMemberships.seasonId, season.id))
            .orderBy(desc(academicSemesterRecords.registerRevision)),
          tx
            .select({
              id: academicCorrectionRequests.id,
              seasonMembershipId: academicCorrectionRequests.seasonMembershipId,
              fieldName: academicCorrectionRequests.fieldName,
              semesterNumber: academicCorrectionRequests.semesterNumber,
              status: academicCorrectionRequests.status,
            })
            .from(academicCorrectionRequests)
            .where(
              and(
                eq(academicCorrectionRequests.seasonId, season.id),
                inArray(academicCorrectionRequests.status, [
                  'SUBMITTED',
                  'APPROVED_PENDING_REGISTER_SYNC',
                ]),
              ),
            ),
          tx
            .select({
              seasonMembershipId: rosterEntries.seasonMembershipId,
              driveRoleId: rosterEntries.driveRoleId,
              driveId: driveRoles.driveId,
              status: rosterEntries.status,
            })
            .from(rosterEntries)
            .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
            .innerJoin(drives, eq(drives.id, driveRoles.driveId))
            .where(
              and(
                eq(rosterEntries.seasonId, season.id),
                ne(drives.status, 'CANCELLED'),
                ne(driveRoles.status, 'CANCELLED'),
                inArray(rosterEntries.status, [
                  'ELIGIBLE_APPROVED',
                  'NEEDS_REVIEW',
                  'ELIGIBLE_FLAGGED_FOR_REVIEW',
                ]),
              ),
            ),
          tx
            .select({ asOf: registerSyncBatches.asOf, confirmedAt: registerSyncBatches.confirmedAt })
            .from(registerSyncBatches)
            .where(
              and(
                eq(registerSyncBatches.seasonId, season.id),
                eq(registerSyncBatches.status, 'CONFIRMED'),
                sql`${registerSyncBatches.asOf} IS NOT NULL`,
              ),
            )
            .orderBy(desc(registerSyncBatches.asOf))
            .limit(1),
        ]);

        const memberByRoll = new Map(
          seasonMembers.map((m) => [normalizeRollValue(m.rollNumber), m]),
        );
        const otherRollSet = new Set(otherSeasonRolls.map((r) => normalizeRollValue(r.rollNumber)));
        const maxLiveRegRev = seasonMembers.reduce(
          (mx, m) => Math.max(mx, m.profile?.registerRevision ?? 0),
          0,
        );

        // Latest semester CGPA per (memberId, semesterNumber)
        const latestSemByMemberSem = new Map<string, string>();
        for (const sr of semRecords) {
          const key = `${sr.seasonMembershipId}:${sr.semesterNumber}`;
          if (!latestSemByMemberSem.has(key)) {
            latestSemByMemberSem.set(key, Number(sr.cgpaValue).toFixed(2));
          }
        }

        // Open correction requests indexed by (memberId, fieldName, semOr0)
        const openCorrByKey = new Map<string, Array<{ id: string; status: string }>>();
        for (const c of openCorrections) {
          const key = `${c.seasonMembershipId}:${c.fieldName}:${c.semesterNumber ?? 0}`;
          const list = openCorrByKey.get(key) ?? [];
          list.push({ id: c.id, status: c.status });
          openCorrByKey.set(key, list);
        }

        // Active affected drives/roles per student membership
        const activeRolesByMember = new Map<string, Set<string>>();
        const activeDrivesByMember = new Map<string, Set<string>>();
        for (const rr of activeRosterRows) {
          const rSet = activeRolesByMember.get(rr.seasonMembershipId) ?? new Set();
          rSet.add(rr.driveRoleId);
          activeRolesByMember.set(rr.seasonMembershipId, rSet);
          const dSet = activeDrivesByMember.get(rr.seasonMembershipId) ?? new Set();
          dSet.add(rr.driveId);
          activeDrivesByMember.set(rr.seasonMembershipId, dSet);
        }

        const cm = parsedBook.columnMap;
        const seenRolls = new Map<string, number>();
        const matchedMemberIds = new Set<string>();
        const affectedDriveIdsSet = new Set<string>();
        const affectedRoleIdsSet = new Set<string>();
        let affectedStudentsWithActiveDrives = 0;
        let selfConflictDetected = false;

        const stagedEntries: Array<{
          rowNumber: number;
          rawRollNumber: string;
          normalizedRollNumber: string;
          seasonMembershipId: string | null;
          expectedStudentRegisterRev: number | null;
          expectedHasProfile: boolean;
          expectedProgrammeBranch: string | null;
          hasPopulatedInputs: boolean;
          uploadedFullName: string | null;
          validationOutcome: RegisterSyncValidationOutcome;
          severity: RegisterSyncSeverity;
          isBlocking: boolean;
          hasChanges: boolean;
          hasCorrectionConflict: boolean;
          proposedValues: ProposedAcademicValues;
          diffs: RegisterFieldDiff[];
          conflictCorrectionIds: string[];
          affectedRoleIds: string[];
          message: string;
          reasonCodes: string[];
        }> = [];

        const pushError = (
          rowNumber: number,
          rawRoll: string,
          normRoll: string,
          memId: string | null,
          expectedRev: number | null,
          uploadedName: string | null,
          outcome: RegisterSyncValidationOutcome,
          code: string,
          message: string,
        ) => {
          stagedEntries.push({
            rowNumber,
            rawRollNumber: rawRoll.slice(0, 60),
            normalizedRollNumber: normRoll.slice(0, 40),
            seasonMembershipId: memId,
            expectedStudentRegisterRev: expectedRev,
            expectedHasProfile: false,
            expectedProgrammeBranch: null,
            hasPopulatedInputs: false,
            uploadedFullName: uploadedName,
            validationOutcome: outcome,
            severity: 'BLOCKING_ERROR',
            isBlocking: true,
            hasChanges: false,
            hasCorrectionConflict: outcome === 'CORRECTION_CONFLICT',
            proposedValues: {},
            diffs: [],
            conflictCorrectionIds: [],
            affectedRoleIds: [],
            message,
            reasonCodes: [code],
          });
        };

        for (const row of parsedBook.dataRows) {
          const rollCell = row.cells.get(cm.rollNumber);
          const nameCell = cm.fullName !== undefined ? row.cells.get(cm.fullName) : undefined;
          const uploadedName =
            nameCell && nameCell.kind === 'string' && !nameCell.isFormula
              ? nameCell.rawValue.trim() || null
              : null;

          const rollParsed = parseStrictText(rollCell, 'Roll Number', 40, true);
          if (!rollParsed.ok) {
            pushError(
              row.excelRowNumber,
              rollCell?.rawValue ?? '(blank)',
              '',
              null,
              null,
              uploadedName,
              'MALFORMED_IDENTIFIER',
              rollParsed.code,
              rollParsed.message,
            );
            continue;
          }
          if (!rollParsed.value) {
            pushError(
              row.excelRowNumber,
              '(blank)',
              '',
              null,
              null,
              uploadedName,
              'MALFORMED_IDENTIFIER',
              'BLANK_VALUE',
              'Roll Number is required on every row.',
            );
            continue;
          }

          const rawRoll = rollParsed.value;
          const normRoll = normalizeRollValue(rawRoll);
          if (!ROLL_SAFE_RE.test(normRoll)) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              null,
              null,
              uploadedName,
              'MALFORMED_IDENTIFIER',
              'INVALID_ROLL_FORMAT',
              'Roll Number contains invalid characters or exceeds 40 characters.',
            );
            continue;
          }

          if (seenRolls.has(normRoll)) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              memberByRoll.get(normRoll)?.id ?? null,
              null,
              uploadedName,
              'DUPLICATE_IN_FILE',
              'DUPLICATE_IN_FILE',
              `Duplicate roll number (already appears on row ${seenRolls.get(normRoll)}). Remove duplicate rows before confirming.`,
            );
            continue;
          }
          seenRolls.set(normRoll, row.excelRowNumber);

          const member = memberByRoll.get(normRoll);
          if (!member) {
            const inOther = otherRollSet.has(normRoll);
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              null,
              null,
              uploadedName,
              inOther ? 'WRONG_SEASON' : 'UNKNOWN_ROLL_NUMBER',
              inOther ? 'STUDENT_WRONG_SEASON' : 'UNKNOWN_ROLL_NUMBER',
              inOther
                ? `Roll number belongs to a different placement season, not ${season.code}.`
                : `Roll number "${normRoll}" was not found in season ${season.code}.`,
            );
            continue;
          }

          // Cross-check optional Full Name for swapped-ID protection (never silently overwrites users.fullName)
          const nameCheck = parseStrictText(nameCell, 'Full Name', 150, false);
          if (!nameCheck.ok) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'MALFORMED_IDENTIFIER',
              nameCheck.code,
              nameCheck.message,
            );
            continue;
          }
          if (nameCheck.value && normalizeText(nameCheck.value) !== normalizeText(member.fullName)) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              nameCheck.value,
              'AMBIGUOUS_MATCH',
              'NAME_MISMATCH',
              `Full Name mismatch: sheet says "${nameCheck.value}", registered record says "${member.fullName}".`,
            );
            continue;
          }

          matchedMemberIds.add(member.id);

          // Check M.Tech-only column guard BEFORE accepting values
          if (member.programmeType !== 'M_TECH') {
            const mtechLabels: Record<string, string> = {
              ugBranch: 'Prior B.Tech Branch (M.Tech only)',
              ugPassingYear: 'Prior B.Tech Passing Year (M.Tech only)',
              ugInstitutionName: 'Prior B.Tech Institution Name (M.Tech only)',
              ugCgpa: 'Prior B.Tech CGPA (M.Tech only)',
              ugScoreScale: 'Prior B.Tech Score Scale (M.Tech only)',
              postUgWorkExperience: 'Post-UG Work Experience (M.Tech only)',
              academicGaps: 'Academic Gaps (M.Tech only)',
            };
            let mtechErr: string | null = null;
            for (const key of MTECH_ONLY_REGISTER_FIELDS) {
              const colIdx = cm[key];
              if (colIdx !== undefined && hasCellContent(row.cells.get(colIdx))) {
                mtechErr = `M.Tech-only column "${mtechLabels[key] ?? key}" cannot be populated for B.Tech student ${normRoll}.`;
                break;
              }
            }
            if (mtechErr) {
              pushError(
                row.excelRowNumber,
                rawRoll,
                normRoll,
                member.id,
                member.profile?.registerRevision ?? 0,
                uploadedName,
                'PROGRAMME_FIELD_NOT_APPLICABLE',
                'MTECH_ONLY_FIELD',
                mtechErr,
              );
              continue;
            }
          }

          // Parse every optional academic column strictly (blank cell = KEEP_EXISTING!)
          const maxSem = member.programmeType === 'M_TECH' ? 4 : 8;
          const cellAt = (k: RegisterSyncColumnKey) =>
            cm[k] !== undefined ? row.cells.get(cm[k]!) : undefined;

          const branchP = parseStrictText(cellAt('programmeBranch'), 'Branch', 80);
          const semNoP = parseOptionalInt(cellAt('semesterNumber'), 'Latest Semester', ACADEMIC_VALIDATION_BOUNDS.minSemester, maxSem);
          const semCgpaP = parseOptionalDecimal(cellAt('semesterCgpa'), 'Semester CGPA', ACADEMIC_VALIDATION_BOUNDS.maxCgpa10);
          const backlogP = parseOptionalBool(cellAt('hasActiveBacklog'), 'Active Backlog');
          const tenthYrP = parseOptionalInt(cellAt('tenthPassingYear'), '10th Passing Year', ACADEMIC_VALIDATION_BOUNDS.minPassingYear, 2100);
          const tenthScScaleP = parseOptionalScale(cellAt('tenthScoreScale'), '10th Score Scale');
          const tenthScoreP = parseOptionalDecimal(
            cellAt('tenthScore'),
            '10th Score',
            tenthScScaleP.ok && tenthScScaleP.value === 'CGPA_10'
              ? ACADEMIC_VALIDATION_BOUNDS.maxCgpa10
              : tenthScScaleP.ok && tenthScScaleP.value === 'CGPA_4'
                ? ACADEMIC_VALIDATION_BOUNDS.maxCgpa4
                : ACADEMIC_VALIDATION_BOUNDS.maxPercentage,
          );
          const tenthBoardP = parseStrictText(cellAt('tenthBoard'), '10th Board', ACADEMIC_VALIDATION_BOUNDS.maxShortFieldLength);
          const twelfthYrP = parseOptionalInt(cellAt('twelfthPassingYear'), '12th Passing Year', ACADEMIC_VALIDATION_BOUNDS.minPassingYear + ACADEMIC_VALIDATION_BOUNDS.maxPassingYearOffset, 2102);
          const twelfthScScaleP = parseOptionalScale(cellAt('twelfthScoreScale'), '12th Score Scale');
          const twelfthScoreP = parseOptionalDecimal(
            cellAt('twelfthScore'),
            '12th Score',
            twelfthScScaleP.ok && twelfthScScaleP.value === 'CGPA_10'
              ? ACADEMIC_VALIDATION_BOUNDS.maxCgpa10
              : twelfthScScaleP.ok && twelfthScScaleP.value === 'CGPA_4'
                ? ACADEMIC_VALIDATION_BOUNDS.maxCgpa4
                : ACADEMIC_VALIDATION_BOUNDS.maxPercentage,
          );
          const twelfthBoardP = parseStrictText(cellAt('twelfthBoard'), '12th Board', ACADEMIC_VALIDATION_BOUNDS.maxShortFieldLength);
          const isPwdP = parseOptionalBool(cellAt('isPwd'), 'Is PwD');
          const ugBranchP = parseStrictText(cellAt('ugBranch'), 'Prior B.Tech Branch (M.Tech only)', 80);
          const ugYrP = parseOptionalInt(cellAt('ugPassingYear'), 'Prior B.Tech Passing Year (M.Tech only)', ACADEMIC_VALIDATION_BOUNDS.minPassingYear, 2100);
          const ugInstP = parseStrictText(cellAt('ugInstitutionName'), 'Prior B.Tech Institution Name (M.Tech only)', 150);
          const ugScaleP = parseOptionalScale(cellAt('ugScoreScale'), 'Prior B.Tech Score Scale (M.Tech only)');
          const ugCgpaP = parseOptionalDecimal(
            cellAt('ugCgpa'),
            'Prior B.Tech CGPA (M.Tech only)',
            ugScaleP.ok && ugScaleP.value === 'PERCENTAGE'
              ? ACADEMIC_VALIDATION_BOUNDS.maxPercentage
              : ugScaleP.ok && ugScaleP.value === 'CGPA_4'
                ? ACADEMIC_VALIDATION_BOUNDS.maxCgpa4
                : ACADEMIC_VALIDATION_BOUNDS.maxCgpa10,
          );
          const workExpP = parseStrictText(cellAt('postUgWorkExperience'), 'Post-UG Work Experience', 250);
          const gapsP = parseOptionalInt(cellAt('academicGaps'), 'Academic Gaps', ACADEMIC_VALIDATION_BOUNDS.minAcademicGaps, ACADEMIC_VALIDATION_BOUNDS.maxAcademicGaps);

          const allParsed = [
            branchP, semNoP, semCgpaP, backlogP,
            tenthYrP, tenthScScaleP, tenthScoreP, tenthBoardP,
            twelfthYrP, twelfthScScaleP, twelfthScoreP, twelfthBoardP,
            isPwdP, ugBranchP, ugYrP, ugInstP, ugScaleP, ugCgpaP, workExpP, gapsP,
          ];
          const hasPopulatedInputs = allParsed.some(
            (r) => r.ok && r.value !== null && r.value !== '',
          );
          const firstErr = allParsed.find((r) => !r.ok);
          if (firstErr && !firstErr.ok) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              firstErr.code === 'FORMULA_NOT_ALLOWED' || firstErr.code === 'FORMULA_PREFIX_NOT_ALLOWED'
                ? 'MALFORMED_IDENTIFIER'
                : 'INVALID_VALUE',
              firstErr.code,
              firstErr.message,
            );
            continue;
          }

          // Strict pairing checks (never infer missing scales or missing semester numbers!)
          if ((semNoP.ok && semNoP.value !== null) !== (semCgpaP.ok && semCgpaP.value !== null)) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'INVALID_VALUE',
              'INCOMPLETE_SEMESTER_PAIR',
              'Latest Semester and Semester CGPA must both be provided together.',
            );
            continue;
          }
          if (tenthScoreP.ok && tenthScoreP.value !== null && tenthScScaleP.ok && !tenthScScaleP.value) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'MISSING_SCORE_SCALE',
              'MISSING_TENTH_SCALE',
              '10th Score requires a matching 10th Score Scale (PERCENTAGE, CGPA_10, or CGPA_4).',
            );
            continue;
          }
          if (twelfthScoreP.ok && twelfthScoreP.value !== null && twelfthScScaleP.ok && !twelfthScScaleP.value) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'MISSING_SCORE_SCALE',
              'MISSING_TWELFTH_SCALE',
              '12th Score requires a matching 12th Score Scale (PERCENTAGE, CGPA_10, or CGPA_4).',
            );
            continue;
          }
          if (ugCgpaP.ok && ugCgpaP.value !== null && ugScaleP.ok && !ugScaleP.value) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'MISSING_SCORE_SCALE',
              'MISSING_UG_SCALE',
              'Prior B.Tech CGPA (M.Tech only) requires a matching Prior B.Tech Score Scale (PERCENTAGE, CGPA_10, or CGPA_4).',
            );
            continue;
          }
          if (
            (tenthScScaleP.ok && tenthScScaleP.value && tenthScoreP.ok && tenthScoreP.value === null) ||
            (twelfthScScaleP.ok && twelfthScScaleP.value && twelfthScoreP.ok && twelfthScoreP.value === null) ||
            (ugScaleP.ok && ugScaleP.value && ugCgpaP.ok && ugCgpaP.value === null)
          ) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'INVALID_VALUE',
              'SCALE_WITHOUT_SCORE',
              'Score scale was provided without its matching numeric score.',
            );
            continue;
          }

          const effTenthYr = (tenthYrP.ok && tenthYrP.value) ?? member.profile?.tenthPassingYear ?? null;
          const effTwelfthYr = (twelfthYrP.ok && twelfthYrP.value) ?? member.profile?.twelfthPassingYear ?? null;
          if (effTenthYr !== null && effTwelfthYr !== null && effTwelfthYr <= effTenthYr) {
            pushError(
              row.excelRowNumber,
              rawRoll,
              normRoll,
              member.id,
              member.profile?.registerRevision ?? 0,
              uploadedName,
              'INVALID_VALUE',
              'INVALID_PASSING_YEAR_ORDER',
              `12th Passing Year (${effTwelfthYr}) must be later than 10th Passing Year (${effTenthYr}).`,
            );
            continue;
          }

          // Compute exact field-level diffs against live authoritative records (blank cells = KEEP_EXISTING)
          const p = member.profile;
          const proposed: ProposedAcademicValues = {};
          const diffs: RegisterFieldDiff[] = [];
          const conflictIds: string[] = [];

          const checkConflict = (fieldName: CorrectionFieldName | string, semNum = 0) => {
            const hits = openCorrByKey.get(`${member.id}:${fieldName}:${semNum}`);
            if (hits) {
              for (const h of hits) {
                if (!conflictIds.includes(h.id)) conflictIds.push(h.id);
              }
            }
          };

          if (branchP.ok && branchP.value !== null && branchP.value !== member.programmeBranch) {
            proposed.programmeBranch = branchP.value;
            diffs.push({
              fieldName: 'programme_branch',
              label: REGISTER_FIELD_LABELS.programme_branch!,
              semesterNumber: null,
              previousDisplay: member.programmeBranch,
              proposedDisplay: branchP.value,
              previousValue: member.programmeBranch,
              previousScale: null,
              proposedValue: branchP.value,
              proposedScale: null,
            });
            checkConflict('programme_branch');
          }

          if (semNoP.ok && semNoP.value !== null && semCgpaP.ok && semCgpaP.value !== null) {
            const curSem = latestSemByMemberSem.get(`${member.id}:${semNoP.value}`) ?? null;
            if (curSem !== semCgpaP.value) {
              proposed.semesterNumber = semNoP.value;
              proposed.semesterCgpa = semCgpaP.value;
              diffs.push({
                fieldName: 'semester_cgpa',
                label: `${REGISTER_FIELD_LABELS.semester_cgpa!} (Sem ${semNoP.value})`,
                semesterNumber: semNoP.value,
                previousDisplay: formatAcademicFieldValue('semester_cgpa', curSem, 'CGPA_10'),
                proposedDisplay: formatAcademicFieldValue('semester_cgpa', semCgpaP.value, 'CGPA_10'),
                previousValue: curSem,
                previousScale: curSem ? 'CGPA_10' : null,
                proposedValue: semCgpaP.value,
                proposedScale: 'CGPA_10',
              });
              checkConflict('semester_cgpa', semNoP.value);
            }
          }

          if (backlogP.ok && backlogP.value !== null && backlogP.value !== (p?.hasActiveBacklog ?? null)) {
            proposed.hasActiveBacklog = backlogP.value;
            diffs.push({
              fieldName: 'has_active_backlog',
              label: REGISTER_FIELD_LABELS.has_active_backlog!,
              semesterNumber: null,
              previousDisplay: formatBoolDisplay(p?.hasActiveBacklog ?? null),
              proposedDisplay: formatBoolDisplay(backlogP.value),
              previousValue: p?.hasActiveBacklog === null || p?.hasActiveBacklog === undefined ? null : String(p.hasActiveBacklog),
              previousScale: null,
              proposedValue: String(backlogP.value),
              proposedScale: null,
            });
            checkConflict('has_active_backlog');
          }

          const addScoreDiff = (
            fieldName: 'tenth_score' | 'twelfth_score' | 'ug_cgpa',
            curVal: string | null,
            curScale: ScoreScale | null,
            nextVal: string,
            nextScale: ScoreScale,
          ) => {
            const curFmt = curVal !== null ? Number(curVal).toFixed(2) : null;
            if (curFmt === nextVal && curScale === nextScale) return false;
            diffs.push({
              fieldName,
              label: REGISTER_FIELD_LABELS[fieldName]!,
              semesterNumber: null,
              previousDisplay: formatScoreDisplay(curFmt, curScale),
              proposedDisplay: formatScoreDisplay(nextVal, nextScale),
              previousValue: curFmt,
              previousScale: curScale,
              proposedValue: nextVal,
              proposedScale: nextScale,
            });
            checkConflict(fieldName);
            return true;
          };

          if (tenthYrP.ok && tenthYrP.value !== null && tenthYrP.value !== (p?.tenthPassingYear ?? null)) {
            proposed.tenthPassingYear = tenthYrP.value;
            diffs.push({
              fieldName: 'tenth_passing_year',
              label: REGISTER_FIELD_LABELS.tenth_passing_year!,
              semesterNumber: null,
              previousDisplay: p?.tenthPassingYear ? String(p.tenthPassingYear) : 'Not recorded',
              proposedDisplay: String(tenthYrP.value),
              previousValue: p?.tenthPassingYear ? String(p.tenthPassingYear) : null,
              previousScale: null,
              proposedValue: String(tenthYrP.value),
              proposedScale: null,
            });
          }
          if (
            tenthScoreP.ok && tenthScoreP.value !== null &&
            tenthScScaleP.ok && tenthScScaleP.value !== null &&
            addScoreDiff('tenth_score', p?.tenthScore ?? null, (p?.tenthScoreScale as ScoreScale | null) ?? null, tenthScoreP.value, tenthScScaleP.value)
          ) {
            proposed.tenthScore = tenthScoreP.value;
            proposed.tenthScoreScale = tenthScScaleP.value;
          }
          if (tenthBoardP.ok && tenthBoardP.value !== null && tenthBoardP.value !== (p?.tenthBoard ?? null)) {
            proposed.tenthBoard = tenthBoardP.value;
            diffs.push({
              fieldName: 'tenth_board',
              label: REGISTER_FIELD_LABELS.tenth_board!,
              semesterNumber: null,
              previousDisplay: p?.tenthBoard ?? 'Not recorded',
              proposedDisplay: tenthBoardP.value,
              previousValue: p?.tenthBoard ?? null,
              previousScale: null,
              proposedValue: tenthBoardP.value,
              proposedScale: null,
            });
          }

          if (twelfthYrP.ok && twelfthYrP.value !== null && twelfthYrP.value !== (p?.twelfthPassingYear ?? null)) {
            proposed.twelfthPassingYear = twelfthYrP.value;
            diffs.push({
              fieldName: 'twelfth_passing_year',
              label: REGISTER_FIELD_LABELS.twelfth_passing_year!,
              semesterNumber: null,
              previousDisplay: p?.twelfthPassingYear ? String(p.twelfthPassingYear) : 'Not recorded',
              proposedDisplay: String(twelfthYrP.value),
              previousValue: p?.twelfthPassingYear ? String(p.twelfthPassingYear) : null,
              previousScale: null,
              proposedValue: String(twelfthYrP.value),
              proposedScale: null,
            });
          }
          if (
            twelfthScoreP.ok && twelfthScoreP.value !== null &&
            twelfthScScaleP.ok && twelfthScScaleP.value !== null &&
            addScoreDiff('twelfth_score', p?.twelfthScore ?? null, (p?.twelfthScoreScale as ScoreScale | null) ?? null, twelfthScoreP.value, twelfthScScaleP.value)
          ) {
            proposed.twelfthScore = twelfthScoreP.value;
            proposed.twelfthScoreScale = twelfthScScaleP.value;
          }
          if (twelfthBoardP.ok && twelfthBoardP.value !== null && twelfthBoardP.value !== (p?.twelfthBoard ?? null)) {
            proposed.twelfthBoard = twelfthBoardP.value;
            diffs.push({
              fieldName: 'twelfth_board',
              label: REGISTER_FIELD_LABELS.twelfth_board!,
              semesterNumber: null,
              previousDisplay: p?.twelfthBoard ?? 'Not recorded',
              proposedDisplay: twelfthBoardP.value,
              previousValue: p?.twelfthBoard ?? null,
              previousScale: null,
              proposedValue: twelfthBoardP.value,
              proposedScale: null,
            });
          }

          if (isPwdP.ok && isPwdP.value !== null && isPwdP.value !== (p?.isPwd ?? null)) {
            proposed.isPwd = isPwdP.value;
            diffs.push({
              fieldName: 'is_pwd',
              label: REGISTER_FIELD_LABELS.is_pwd!,
              semesterNumber: null,
              previousDisplay: formatBoolDisplay(p?.isPwd ?? null),
              proposedDisplay: formatBoolDisplay(isPwdP.value),
              previousValue: p?.isPwd === null || p?.isPwd === undefined ? null : String(p.isPwd),
              previousScale: null,
              proposedValue: String(isPwdP.value),
              proposedScale: null,
            });
          }

          if (member.programmeType === 'M_TECH') {
            if (ugBranchP.ok && ugBranchP.value !== null && ugBranchP.value !== (p?.ugBranch ?? null)) {
              proposed.ugBranch = ugBranchP.value;
              diffs.push({
                fieldName: 'ug_branch',
                label: REGISTER_FIELD_LABELS.ug_branch!,
                semesterNumber: null,
                previousDisplay: p?.ugBranch ?? 'Not recorded',
                proposedDisplay: ugBranchP.value,
                previousValue: p?.ugBranch ?? null,
                previousScale: null,
                proposedValue: ugBranchP.value,
                proposedScale: null,
              });
            }
            if (ugYrP.ok && ugYrP.value !== null && ugYrP.value !== (p?.ugPassingYear ?? null)) {
              proposed.ugPassingYear = ugYrP.value;
              diffs.push({
                fieldName: 'ug_passing_year',
                label: REGISTER_FIELD_LABELS.ug_passing_year!,
                semesterNumber: null,
                previousDisplay: p?.ugPassingYear ? String(p.ugPassingYear) : 'Not recorded',
                proposedDisplay: String(ugYrP.value),
                previousValue: p?.ugPassingYear ? String(p.ugPassingYear) : null,
                previousScale: null,
                proposedValue: String(ugYrP.value),
                proposedScale: null,
              });
            }
            if (ugInstP.ok && ugInstP.value !== null && ugInstP.value !== (p?.ugInstitutionName ?? null)) {
              proposed.ugInstitutionName = ugInstP.value;
              diffs.push({
                fieldName: 'ug_institution_name',
                label: REGISTER_FIELD_LABELS.ug_institution_name!,
                semesterNumber: null,
                previousDisplay: p?.ugInstitutionName ?? 'Not recorded',
                proposedDisplay: ugInstP.value,
                previousValue: p?.ugInstitutionName ?? null,
                previousScale: null,
                proposedValue: ugInstP.value,
                proposedScale: null,
              });
            }
            if (
              ugCgpaP.ok && ugCgpaP.value !== null &&
              ugScaleP.ok && ugScaleP.value !== null &&
              addScoreDiff('ug_cgpa', p?.ugCgpa ?? null, (p?.ugScoreScale as ScoreScale | null) ?? null, ugCgpaP.value, ugScaleP.value)
            ) {
              proposed.ugCgpa = ugCgpaP.value;
              proposed.ugScoreScale = ugScaleP.value;
            }
            if (workExpP.ok && workExpP.value !== null && workExpP.value !== (p?.postUgWorkExperience ?? null)) {
              proposed.postUgWorkExperience = workExpP.value;
              diffs.push({
                fieldName: 'post_ug_work_experience',
                label: REGISTER_FIELD_LABELS.post_ug_work_experience!,
                semesterNumber: null,
                previousDisplay: p?.postUgWorkExperience ?? 'Not recorded',
                proposedDisplay: workExpP.value,
                previousValue: p?.postUgWorkExperience ?? null,
                previousScale: null,
                proposedValue: workExpP.value,
                proposedScale: null,
              });
            }
            if (gapsP.ok && gapsP.value !== null && gapsP.value !== (p?.academicGaps ?? null)) {
              proposed.academicGaps = gapsP.value;
              diffs.push({
                fieldName: 'academic_gaps',
                label: REGISTER_FIELD_LABELS.academic_gaps!,
                semesterNumber: null,
                previousDisplay: p?.academicGaps !== null && p?.academicGaps !== undefined ? String(p.academicGaps) : 'Not recorded',
                proposedDisplay: String(gapsP.value),
                previousValue: p?.academicGaps !== null && p?.academicGaps !== undefined ? String(p.academicGaps) : null,
                previousScale: null,
                proposedValue: String(gapsP.value),
                proposedScale: null,
              });
            }
          }

          const hasChanges = diffs.length > 0;
          const mRoles = hasChanges ? Array.from(activeRolesByMember.get(member.id) ?? []) : [];
          const mDrives = hasChanges ? Array.from(activeDrivesByMember.get(member.id) ?? []) : [];
          if (hasChanges && mRoles.length > 0) {
            affectedStudentsWithActiveDrives += 1;
            for (const rid of mRoles) affectedRoleIdsSet.add(rid);
            for (const did of mDrives) affectedDriveIdsSet.add(did);
          }

          if (hasChanges && member.userId === auth.userId) {
            selfConflictDetected = true;
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              expectedStudentRegisterRev: p?.registerRevision ?? 0,
              expectedHasProfile: Boolean(p),
              expectedProgrammeBranch: member.programmeBranch,
              hasPopulatedInputs,
              uploadedFullName: nameCheck.value,
              validationOutcome: 'SELF_CONFLICT_BLOCKED',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              hasChanges: true,
              hasCorrectionConflict: false,
              proposedValues: proposed,
              diffs,
              conflictCorrectionIds: conflictIds,
              affectedRoleIds: mRoles,
              message: 'You cannot bulk-modify your own verified academic record. Ask another administrator to apply this change.',
              reasonCodes: ['SELF_ACTION_FORBIDDEN'],
            });
            continue;
          }

          if (conflictIds.length > 0) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              expectedStudentRegisterRev: p?.registerRevision ?? 0,
              expectedHasProfile: Boolean(p),
              expectedProgrammeBranch: member.programmeBranch,
              hasPopulatedInputs,
              uploadedFullName: nameCheck.value,
              validationOutcome: 'CORRECTION_CONFLICT',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              hasChanges: true,
              hasCorrectionConflict: true,
              proposedValues: proposed,
              diffs,
              conflictCorrectionIds: conflictIds,
              affectedRoleIds: mRoles,
              message: `Conflicts with ${conflictIds.length} open individual correction ${conflictIds.length === 1 ? 'request' : 'requests'}. Resolve or reconcile in Record Corrections before syncing these fields.`,
              reasonCodes: ['OPEN_CORRECTION_CONFLICT'],
            });
            continue;
          }

          stagedEntries.push({
            rowNumber: row.excelRowNumber,
            rawRollNumber: rawRoll,
            normalizedRollNumber: normRoll,
            seasonMembershipId: member.id,
            expectedStudentRegisterRev: p?.registerRevision ?? 0,
            expectedHasProfile: Boolean(p),
            expectedProgrammeBranch: member.programmeBranch,
            hasPopulatedInputs,
            uploadedFullName: nameCheck.value,
            validationOutcome: hasChanges ? 'MATCHED_CHANGED' : 'MATCHED_UNCHANGED',
            severity: hasChanges && mRoles.length > 0 ? 'WARNING' : 'OK',
            isBlocking: false,
            hasChanges,
            hasCorrectionConflict: false,
            proposedValues: proposed,
            diffs,
            conflictCorrectionIds: [],
            affectedRoleIds: mRoles,
            message: !hasChanges
              ? 'Matches current verified record (blank cells preserve existing values).'
              : mRoles.length > 0
                ? `${diffs.length} ${diffs.length === 1 ? 'field' : 'fields'} will update; ${mRoles.length} active drive ${mRoles.length === 1 ? 'roster' : 'rosters'} will be flagged for review (no auto-rejection or emails).`
                : `${diffs.length} ${diffs.length === 1 ? 'field' : 'fields'} will update.`,
            reasonCodes: hasChanges ? ['VERIFIED_REGISTER_UPDATE'] : [],
          });
        }

        // Summary counts
        const counts = emptyCounts(parsedBook.dataRows.length);
        counts.matchedStudents = matchedMemberIds.size;
        counts.omittedUntouchedCount = Math.max(0, seasonMembers.length - matchedMemberIds.size);
        counts.affectedStudentsWithActiveDrives = affectedStudentsWithActiveDrives;
        counts.affectedDrivesCount = affectedDriveIdsSet.size;
        counts.affectedRolesCount = affectedRoleIdsSet.size;
        for (const e of stagedEntries) {
          if (e.isBlocking) counts.blockingErrorCount += 1;
          if (e.hasCorrectionConflict) counts.conflictCount += 1;
          if (e.validationOutcome === 'SELF_CONFLICT_BLOCKED') counts.selfConflictCount += 1;
          if (!e.isBlocking && e.severity === 'WARNING') counts.warningCount += 1;
          if (e.validationOutcome === 'MATCHED_CHANGED') {
            counts.changedStudents += 1;
            counts.totalFieldChanges += e.diffs.length;
          } else if (e.validationOutcome === 'MATCHED_UNCHANGED') {
            counts.unchangedStudents += 1;
          }
        }

        const memberByIdForFreshness = new Map(seasonMembers.map((m) => [m.id, m]));
        const changedTargets: FreshnessTarget[] = [];
        for (const e of stagedEntries) {
          if (!e.hasChanges || !e.seasonMembershipId) continue;
          const mem = memberByIdForFreshness.get(e.seasonMembershipId);
          changedTargets.push({
            registerRevision: mem?.profile?.registerRevision ?? 0,
            lastSyncedAt: mem?.profile?.lastSyncedAt ?? null,
          });
        }
        const { staleWarning, externalSourceRegressed, staleReasons } =
          evaluateRegisterSyncFreshness({
            explicitAsOf,
            effectiveAcademicRev,
            latestConfirmedAsOf: latestConfirmedBatches[0]?.asOf ?? null,
            maxLiveRegRev,
            changedTargets,
          });
        if (staleWarning) counts.warningCount += 1;

        // A06: Deterministic hash of exact affected (driveRoleId, seasonMembershipId) pairs at stage time
        const affectedPairs = new Set<string>();
        for (const e of stagedEntries) {
          if (e.hasChanges && e.seasonMembershipId) {
            for (const rid of e.affectedRoleIds) affectedPairs.add(`${rid}:${e.seasonMembershipId}`);
          }
        }
        const affectedRolesHash = sha256Hex(Array.from(affectedPairs).sort().join('|'));

        const status: RegisterSyncBatchStatus =
          counts.blockingErrorCount > 0 ? 'REJECTED' : 'STAGED_PREVIEW';
        const previewToken =
          status === 'STAGED_PREVIEW' && counts.changedStudents > 0
            ? crypto.randomBytes(24).toString('base64url')
            : null;
        const batchCode = `RS-${season.code}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const errorSummary =
          counts.blockingErrorCount > 0
            ? `${counts.blockingErrorCount} blocking ${counts.blockingErrorCount === 1 ? 'issue' : 'issues'} must be resolved before confirming this sync.`
            : selfConflictDetected
              ? 'Blocked because your own student record would be modified.'
              : null;

        const [batch] = await tx
          .insert(registerSyncBatches)
          .values({
            batchCode,
            seasonId: season.id,
            sourceFilename: safeFilename,
            sourceRevision: meta.sourceRevision,
            academicRegisterRev: effectiveAcademicRev,
            asOf: explicitAsOf,
            fileSha256,
            status,
            expectedBaseRevision: maxLiveRegRev,
            previewTokenSha256: previewToken ? sha256Hex(previewToken) : null,
            staleWarning,
            externalSourceRegressed,
            staleReasons,
            errorSummary,
            affectedRolesHash,
            affectedDriveIds: Array.from(affectedDriveIdsSet),
            affectedDriveRoleIds: Array.from(affectedRoleIdsSet),
            stagedByUserId: auth.userId,
            rejectedReason: status === 'REJECTED' ? errorSummary : null,
            rejectedAt: status === 'REJECTED' ? now : null,
            rejectedByUserId: status === 'REJECTED' ? auth.userId : null,
            summaryCounts: counts as unknown as Record<string, unknown>,
          })
          .returning();

        // Chunked insert for large cohorts (10,000 rows safe)
        const CHUNK = ACADEMIC_VALIDATION_BOUNDS.chunkInsertSize;
        for (let i = 0; i < stagedEntries.length; i += CHUNK) {
          const slice = stagedEntries.slice(i, i + CHUNK);
          await tx.insert(registerSyncEntries).values(
            slice.map((e) => ({
              batchId: batch!.id,
              seasonId: season.id,
              rowNumber: e.rowNumber,
              rawRollNumber: e.rawRollNumber,
              normalizedRollNumber: e.normalizedRollNumber,
              seasonMembershipId: e.seasonMembershipId,
              expectedStudentRegisterRev: e.expectedStudentRegisterRev,
              expectedHasProfile: e.expectedHasProfile,
              expectedProgrammeBranch: e.expectedProgrammeBranch,
              hasPopulatedInputs: e.hasPopulatedInputs,
              uploadedFullName: e.uploadedFullName,
              validationOutcome: e.validationOutcome,
              severity: e.severity,
              isBlocking: e.isBlocking,
              hasChanges: e.hasChanges,
              hasCorrectionConflict: e.hasCorrectionConflict,
              proposedValuesJson: e.proposedValues as unknown as Record<string, unknown>,
              fieldDiffsJson: e.diffs as unknown as Array<Record<string, unknown>>,
              conflictCorrectionIds: e.conflictCorrectionIds,
              affectedDriveRoleIds: e.affectedRoleIds,
              message: e.message,
              reasonCodes: e.reasonCodes,
            })),
          );
        }

        await tx.insert(auditEvents).values({
          seasonId: season.id,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'register_sync_batch',
          entityId: batch!.id,
          action:
            status === 'REJECTED'
              ? 'ACADEMIC_REGISTER_SYNC_STAGE_REJECTED'
              : 'ACADEMIC_REGISTER_SYNC_STAGED',
          reason: `Staged ${safeFilename} (source rev=${meta.sourceRevision}, changed=${counts.changedStudents}, conflicts=${counts.conflictCount}, errors=${counts.blockingErrorCount}).`,
          metadataRedacted: {
            batch_code: batchCode,
            total_rows: counts.totalRows,
            changed_students: counts.changedStudents,
            blocking_errors: counts.blockingErrorCount,
            correction_conflicts: counts.conflictCount,
            affected_drives: counts.affectedDrivesCount,
            stale_warning: staleWarning,
          },
          requestId,
          occurredAt: now,
        });

        return this.buildBatchPreviewInTx(tx, batch!.id, 'all', '', 'rowNumber', 'asc', 1, 50, previewToken);
      }),
    );
  }

  private async buildBatchPreviewInTx(
    tx: Tx,
    batchId: string,
    filter: RegisterSyncPreviewFilter,
    search: string,
    sortBy: RegisterSyncSortField,
    sortDir: 'asc' | 'desc',
    page: number,
    pageSize: number,
    freshPreviewToken: string | null = null,
    viewerUserId?: string,
  ): Promise<RegisterSyncPreviewView> {
    const [batch] = await tx
      .select()
      .from(registerSyncBatches)
      .where(eq(registerSyncBatches.id, batchId));
    if (!batch) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'BATCH_NOT_FOUND', 'Register sync batch not found.');
    }

    const [season] = await tx
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.id, batch.seasonId));

    const userIds = new Set<string>([batch.stagedByUserId]);
    if (batch.confirmedByUserId) userIds.add(batch.confirmedByUserId);

    const [uRows, entryRows, liveMaxRes] = await Promise.all([
      tx
        .select({ id: users.id, fullName: users.fullName, canonicalCode: users.canonicalCode })
        .from(users)
        .where(inArray(users.id, Array.from(userIds))),
      tx
        .select({
          entry: registerSyncEntries,
          matchedFullName: users.fullName,
          matchedBranch: seasonMemberships.programmeBranch,
          programmeType: seasonMemberships.programmeType,
        })
        .from(registerSyncEntries)
        .leftJoin(seasonMemberships, eq(seasonMemberships.id, registerSyncEntries.seasonMembershipId))
        .leftJoin(users, eq(users.id, seasonMemberships.userId))
        .where(eq(registerSyncEntries.batchId, batch.id)),
      tx.execute<{ max_rev: string }>(sql`
        SELECT COALESCE(MAX(sp."register_revision"), 0)::text AS max_rev
        FROM "app"."student_profiles" sp
        JOIN "app"."season_memberships" sm ON sm."id" = sp."season_membership_id"
        WHERE sm."season_id" = ${batch.seasonId}
      `),
    ]);
    const userById = new Map(uRows.map((u) => [u.id, u]));
    const currentSeasonMaxRevision = Number(liveMaxRes.rows[0]?.max_rev ?? '0');

    // Compute affected drives breakdown cleanly
    const roleHitCounts = new Map<string, number>();
    let selfConflictBlocked = false;
    for (const r of entryRows) {
      if (r.entry.validationOutcome === 'SELF_CONFLICT_BLOCKED') selfConflictBlocked = true;
      for (const rid of r.entry.affectedDriveRoleIds ?? []) {
        roleHitCounts.set(rid, (roleHitCounts.get(rid) ?? 0) + 1);
      }
    }
    const roleIds = Array.from(roleHitCounts.keys());
    const affectedDrives: RegisterSyncAffectedDriveView[] = [];
    if (roleIds.length > 0) {
      const rInfo = await tx
        .select({
          roleId: driveRoles.id,
          roleCode: driveRoles.roleCode,
          title: driveRoles.title,
          status: driveRoles.status,
          driveId: drives.id,
          driveCode: drives.driveCode,
          companyName: drives.companyName,
        })
        .from(driveRoles)
        .innerJoin(drives, eq(drives.id, driveRoles.driveId))
        .where(inArray(driveRoles.id, roleIds));
      const grouped = new Map<string, RegisterSyncAffectedDriveView>();
      for (const ri of rInfo) {
        const g = grouped.get(ri.driveId) ?? {
          driveId: ri.driveId,
          driveCode: ri.driveCode,
          companyName: ri.companyName,
          roles: [],
        };
        g.roles.push({
          roleId: ri.roleId,
          roleCode: ri.roleCode,
          title: ri.title,
          status: ri.status,
          affectedStudentsCount: roleHitCounts.get(ri.roleId) ?? 0,
        });
        grouped.set(ri.driveId, g);
      }
      affectedDrives.push(...Array.from(grouped.values()).sort((a, b) => a.companyName.localeCompare(b.companyName)));
    }

    const mapped: RegisterSyncEntryView[] = entryRows.map((r) => ({
      id: r.entry.id,
      rowNumber: r.entry.rowNumber,
      rawRollNumber: r.entry.rawRollNumber,
      normalizedRollNumber: r.entry.normalizedRollNumber,
      uploadedFullName: r.entry.uploadedFullName,
      matchedFullName: r.matchedFullName ?? null,
      matchedBranch: r.matchedBranch ?? null,
      programmeType: (r.programmeType as 'B_TECH' | 'M_TECH' | null) ?? null,
      validationOutcome: r.entry.validationOutcome as RegisterSyncValidationOutcome,
      severity: r.entry.severity as RegisterSyncSeverity,
      isBlocking: r.entry.isBlocking,
      hasChanges: r.entry.hasChanges,
      hasCorrectionConflict: r.entry.hasCorrectionConflict,
      diffs: (r.entry.fieldDiffsJson as unknown as RegisterFieldDiff[]) ?? [],
      conflictCorrectionIds: r.entry.conflictCorrectionIds ?? [],
      affectedRolesCount: (r.entry.affectedDriveRoleIds ?? []).length,
      message: r.entry.message,
      reasonCodes: r.entry.reasonCodes ?? [],
    }));

    const q = search.trim().toLowerCase();
    const filtered = mapped.filter((e) => {
      if (filter === 'changed' && e.validationOutcome !== 'MATCHED_CHANGED') return false;
      if (filter === 'unchanged' && e.validationOutcome !== 'MATCHED_UNCHANGED') return false;
      if (filter === 'errors' && !e.isBlocking) return false;
      if (filter === 'conflicts' && !e.hasCorrectionConflict) return false;
      if (filter === 'warnings' && (e.isBlocking || e.severity !== 'WARNING')) return false;
      if (q) {
        return (
          e.rawRollNumber.toLowerCase().includes(q) ||
          e.normalizedRollNumber.toLowerCase().includes(q) ||
          (e.matchedFullName ?? '').toLowerCase().includes(q) ||
          (e.uploadedFullName ?? '').toLowerCase().includes(q) ||
          e.message.toLowerCase().includes(q)
        );
      }
      return true;
    });

    filtered.sort((a, b) => {
      let cmp: number;
      if (sortBy === 'rollNumber') cmp = a.normalizedRollNumber.localeCompare(b.normalizedRollNumber);
      else if (sortBy === 'fullName') cmp = (a.matchedFullName ?? a.uploadedFullName ?? '').localeCompare(b.matchedFullName ?? b.uploadedFullName ?? '');
      else if (sortBy === 'outcome') cmp = a.validationOutcome.localeCompare(b.validationOutcome) || a.rowNumber - b.rowNumber;
      else {
        const rank = (x: RegisterSyncEntryView) => (x.isBlocking ? 0 : x.severity === 'WARNING' ? 1 : x.hasChanges ? 2 : 3);
        const d = rank(a) - rank(b);
        cmp = d !== 0 ? d : a.rowNumber - b.rowNumber;
      }
      return sortDir === 'desc' ? -cmp : cmp;
    });

    const counts = parseCounts(batch.summaryCounts);
    const currentSeasonAcademicChangeSeq = season?.academicChangeSeq ?? 0;

    // A05 / A06: Check BOTH per-row revisions/profiles/branches for ALL populated matched rows
    // (including previously unchanged rows!) AND live affected-drive roster set hash.
    const populatedMemberIds = Array.from(
      new Set(
        entryRows
          .filter((r) => (r.entry.hasPopulatedInputs || r.entry.hasChanges) && r.entry.seasonMembershipId !== null)
          .map((r) => r.entry.seasonMembershipId!),
      ),
    );
    const changedMemberIdsForPreview = Array.from(
      new Set(
        entryRows
          .filter((r) => r.entry.hasChanges && r.entry.seasonMembershipId !== null)
          .map((r) => r.entry.seasonMembershipId!),
      ),
    );
    const staleRowsSummary: string[] = [];
    let affectedDrivesChanged = false;
    let previewFreshness: ReturnType<typeof evaluateRegisterSyncFreshness> | null = null;
    if (batch.status === 'STAGED_PREVIEW' && populatedMemberIds.length > 0) {
      const [liveProfs, liveMems, liveActiveRosters, latestConfRows] = await Promise.all([
        tx
          .select({
            seasonMembershipId: studentProfiles.seasonMembershipId,
            registerRevision: studentProfiles.registerRevision,
            lastSyncedAt: studentProfiles.lastSyncedAt,
          })
          .from(studentProfiles)
          .where(inArray(studentProfiles.seasonMembershipId, populatedMemberIds)),
        tx
          .select({
            id: seasonMemberships.id,
            programmeBranch: seasonMemberships.programmeBranch,
          })
          .from(seasonMemberships)
          .where(inArray(seasonMemberships.id, populatedMemberIds)),
        changedMemberIdsForPreview.length > 0
          ? tx
              .select({
                driveRoleId: rosterEntries.driveRoleId,
                seasonMembershipId: rosterEntries.seasonMembershipId,
              })
              .from(rosterEntries)
              .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
              .innerJoin(drives, eq(drives.id, driveRoles.driveId))
              .where(
                and(
                  inArray(rosterEntries.seasonMembershipId, changedMemberIdsForPreview),
                  ne(drives.status, 'CANCELLED'),
                  ne(driveRoles.status, 'CANCELLED'),
                  inArray(rosterEntries.status, [
                    'ELIGIBLE_APPROVED',
                    'NEEDS_REVIEW',
                    'ELIGIBLE_FLAGGED_FOR_REVIEW',
                  ]),
                ),
              )
          : Promise.resolve([]),
        tx
          .select({ asOf: registerSyncBatches.asOf })
          .from(registerSyncBatches)
          .where(
            and(
              eq(registerSyncBatches.seasonId, batch.seasonId),
              eq(registerSyncBatches.status, 'CONFIRMED'),
              sql`${registerSyncBatches.asOf} IS NOT NULL`,
            ),
          )
          .orderBy(desc(registerSyncBatches.asOf))
          .limit(1),
      ]);
      const profByMem = new Map(liveProfs.map((lp) => [lp.seasonMembershipId, lp]));
      const memBranchById = new Map(liveMems.map((lm) => [lm.id, lm.programmeBranch]));
      previewFreshness = evaluateRegisterSyncFreshness({
        explicitAsOf: batch.asOf,
        effectiveAcademicRev: batch.academicRegisterRev,
        latestConfirmedAsOf: latestConfRows[0]?.asOf ?? null,
        maxLiveRegRev: currentSeasonMaxRevision,
        changedTargets: changedMemberIdsForPreview.map((mid) => {
          const lp = profByMem.get(mid);
          return {
            registerRevision: lp?.registerRevision ?? 0,
            lastSyncedAt: lp?.lastSyncedAt ?? null,
          };
        }),
      });
      for (const r of entryRows) {
        if ((!r.entry.hasPopulatedInputs && !r.entry.hasChanges) || !r.entry.seasonMembershipId) continue;
        const lp = profByMem.get(r.entry.seasonMembershipId);
        const liveRev = lp?.registerRevision ?? 0;
        const liveHasProfile = Boolean(lp);
        const liveBranch = memBranchById.get(r.entry.seasonMembershipId);
        if (r.entry.expectedStudentRegisterRev !== null && liveRev !== r.entry.expectedStudentRegisterRev) {
          staleRowsSummary.push(`${r.entry.normalizedRollNumber} (rev ${r.entry.expectedStudentRegisterRev} → ${liveRev})`);
        } else if (r.entry.expectedHasProfile !== liveHasProfile) {
          staleRowsSummary.push(`${r.entry.normalizedRollNumber} (profile record added after preview)`);
        } else if (r.entry.expectedProgrammeBranch && liveBranch && liveBranch !== r.entry.expectedProgrammeBranch) {
          staleRowsSummary.push(`${r.entry.normalizedRollNumber} (branch changed after preview)`);
        }
      }
      if (batch.affectedRolesHash) {
        const livePairs = Array.from(
          new Set(liveActiveRosters.map((rr) => `${rr.driveRoleId}:${rr.seasonMembershipId}`)),
        ).sort();
        const liveRolesHash = sha256Hex(livePairs.join('|'));
        if (liveRolesHash !== batch.affectedRolesHash) affectedDrivesChanged = true;
      }
    }

    const isStaleRelativeToLiveRegister =
      batch.status === 'STAGED_PREVIEW' &&
      (batch.expectedBaseRevision !== currentSeasonMaxRevision ||
        staleRowsSummary.length > 0 ||
        affectedDrivesChanged);
    const confirmBlockers: string[] = [];
    if (batch.status !== 'STAGED_PREVIEW') {
      confirmBlockers.push(`Batch status is ${batch.status}.`);
    }
    if (counts.blockingErrorCount > 0) {
      confirmBlockers.push(`Resolve ${counts.blockingErrorCount} blocking issue(s) before applying.`);
    }
    if (counts.changedStudents === 0) {
      confirmBlockers.push('No academic field changes detected in this workbook.');
    }
    if (selfConflictBlocked) {
      confirmBlockers.push('Self-impact detected — another administrator must review and apply.');
    }
    if (staleRowsSummary.length > 0) {
      confirmBlockers.push(
        `Supplied student record(s) changed after this preview: ${staleRowsSummary.slice(0, 5).join(', ')}${staleRowsSummary.length > 5 ? ` (+${staleRowsSummary.length - 5} more)` : ''}. Re-upload to generate a fresh preview.`,
      );
    } else if (batch.status === 'STAGED_PREVIEW' && batch.expectedBaseRevision !== currentSeasonMaxRevision) {
      confirmBlockers.push(
        `Student academic records changed after this preview (preview max rev ${batch.expectedBaseRevision}, current max rev ${currentSeasonMaxRevision}). Re-upload to generate a fresh preview.`,
      );
    }
    if (affectedDrivesChanged) {
      confirmBlockers.push(
        'Affected active recruitment drive rosters changed after this preview was created. Re-upload to review the updated drive impact.',
      );
    }

    const tokenOut =
      freshPreviewToken && (!viewerUserId || viewerUserId === batch.stagedByUserId)
        ? freshPreviewToken
        : null;

    const effectiveBatchForPreview = previewFreshness
      ? {
          ...batch,
          staleWarning: batch.staleWarning || previewFreshness.staleWarning,
          externalSourceRegressed:
            batch.externalSourceRegressed || previewFreshness.externalSourceRegressed,
          staleReasons: Array.from(
            new Set([...(batch.staleReasons ?? []), ...previewFreshness.staleReasons]),
          ),
        }
      : batch;

    return {
      batch: this.mapBatchSummary(
        effectiveBatchForPreview,
        season?.code ?? '',
        userById,
        tokenOut,
      ),
      currentSeasonMaxRevision,
      currentSeasonAcademicChangeSeq,
      isStaleRelativeToLiveRegister,
      affectedDrivesChanged,
      staleRowsSummary,
      canConfirm: confirmBlockers.length === 0,
      confirmBlockers,
      selfConflictBlocked,
      affectedDrives,
      totalMatchingEntries: filtered.length,
      page,
      pageSize,
      sortBy,
      sortDir,
      entries: filtered.slice((page - 1) * pageSize, page * pageSize),
    };
  }

  async getBatchPreview(
    auth: RequestAuthContext,
    rawBatchId: string,
    query: Record<string, unknown>,
  ): Promise<RegisterSyncPreviewView> {
    const batchId = parseUuid(rawBatchId, 'INVALID_BATCH_ID', 'Invalid sync batch identifier.');
    const filterParsed = RegisterSyncPreviewFilterSchema.safeParse(query.filter ?? 'all');
    const filter = filterParsed.success ? filterParsed.data : 'all';
    const sortByParsed = RegisterSyncSortFieldSchema.safeParse(query.sortBy ?? 'rowNumber');
    const sortBy = sortByParsed.success ? sortByParsed.data : 'rowNumber';
    const sortDirParsed = RosterSortDirSchema.safeParse(query.sortDir ?? 'asc');
    const sortDir = sortDirParsed.success ? sortDirParsed.data : 'asc';
    const search = typeof query.search === 'string' ? query.search : '';
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(10, Number.parseInt(String(query.pageSize ?? '25'), 10) || 25));

    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, false);
        return this.buildBatchPreviewInTx(tx, batchId, filter, search, sortBy, sortDir, page, pageSize, null, auth.userId);
      }),
    );
  }

  async downloadValidationReport(
    auth: RequestAuthContext,
    rawBatchId: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const batchId = parseUuid(rawBatchId, 'INVALID_BATCH_ID', 'Invalid sync batch identifier.');
    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, false);
        const preview = await this.buildBatchPreviewInTx(
          tx,
          batchId,
          'all',
          '',
          'rowNumber',
          'asc',
          1,
          this.env.excelUploadLimits.maxDataRows + 50,
        );
        const buffer = await buildAcademicRegisterValidationReportXlsx({
          batchCode: preview.batch.batchCode,
          seasonCode: preview.batch.seasonCode,
          sourceRevision: preview.batch.sourceRevision,
          entries: preview.entries,
          totalExpectedRows: preview.totalMatchingEntries,
        });
        return {
          buffer,
          filename: `Register-Sync-Report-${preview.batch.batchCode}.xlsx`,
        };
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Atomic Bulk Confirmation (PM-05 + PM-07 + Zero PlaceD / Zero Auto-Email) */
  /* ------------------------------------------------------------------------ */

  async confirmBatch(
    auth: RequestAuthContext,
    rawBatchId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{
    workspace: RegisterSyncWorkspaceView;
    batch: RegisterSyncBatchSummaryView;
    idempotentReplay: boolean;
  }> {
    const batchId = parseUuid(rawBatchId, 'INVALID_BATCH_ID', 'Invalid sync batch identifier.');
    const parsed = ConfirmRegisterSyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid confirmation request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        // Lock ordering: user_role_assignments (SHARE) -> placement_seasons (UPDATE) -> register_sync_batches (UPDATE) -> student_profiles (UPDATE sorted)
        await this.assertAdminGrant(tx, auth, true);

        const [season] = await tx
          .select()
          .from(placementSeasons)
          .where(eq(placementSeasons.id, input.seasonId))
          .for('update');
        if (!season) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'SEASON_NOT_FOUND', 'Placement season not found.');
        }

        const [batch] = await tx
          .select()
          .from(registerSyncBatches)
          .where(
            and(
              eq(registerSyncBatches.id, batchId),
              eq(registerSyncBatches.seasonId, season.id),
            ),
          )
          .for('update');
        if (!batch) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'BATCH_NOT_FOUND',
            'Staged academic register sync batch not found for this season.',
          );
        }

        const suppliedTokenHash = sha256Hex(input.previewToken);
        const storedTokenHash = batch.previewTokenSha256 ?? '';
        const tokenValid =
          storedTokenHash.length === 64 &&
          crypto.timingSafeEqual(
            Buffer.from(suppliedTokenHash, 'hex'),
            Buffer.from(storedTokenHash, 'hex'),
          );
        if (!tokenValid) {
          throw new AccessError(
            HttpStatus.FORBIDDEN,
            'INVALID_PREVIEW_TOKEN',
            'Preview confirmation token does not match this staged batch.',
          );
        }
        if (batch.fileSha256.toLowerCase() !== input.fileSha256.toLowerCase()) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'FILE_DIGEST_MISMATCH',
            'File digest does not match the staged workbook.',
          );
        }

        // A09: Safe idempotent replay — load applied batch directly by ID (never depend on latest 25 list!)
        if (batch.status === 'CONFIRMED') {
          const ws = await this.getWorkspaceInTx(tx, season.id);
          const replayUsers = new Set<string>([batch.stagedByUserId]);
          if (batch.confirmedByUserId) replayUsers.add(batch.confirmedByUserId);
          const ruRows = await tx
            .select({ id: users.id, fullName: users.fullName, canonicalCode: users.canonicalCode })
            .from(users)
            .where(inArray(users.id, Array.from(replayUsers)));
          const hit = this.mapBatchSummary(batch, season.code, new Map(ruRows.map((u) => [u.id, u])), null);
          return { workspace: ws, batch: hit, idempotentReplay: true };
        }
        if (batch.status !== 'STAGED_PREVIEW') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'BATCH_NOT_CONFIRMABLE',
            `Cannot confirm batch in status ${batch.status}.`,
          );
        }

        // A02: Known stale or regressed external sources require explicit separate acknowledgement + reason.
        if ((batch.staleWarning || batch.externalSourceRegressed) && !input.allowStaleOverride) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_SOURCE_ACK_REQUIRED',
            'This academic extract carries a stale or regressed source warning. Provide an explicit stale-source override acknowledgement and reason (at least 10 characters) to proceed.',
          );
        }

        const entries = await tx
          .select()
          .from(registerSyncEntries)
          .where(eq(registerSyncEntries.batchId, batch.id));

        if (entries.some((e) => e.isBlocking || e.validationOutcome === 'SELF_CONFLICT_BLOCKED' || e.hasCorrectionConflict)) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'BLOCKING_ERRORS_PRESENT',
            'Cannot apply a register sync batch that contains blocking errors, conflicts, or self-impact rows.',
          );
        }

        const liveMaxRes = await tx.execute<{ max_rev: string }>(sql`
          SELECT COALESCE(MAX(sp."register_revision"), 0)::text AS max_rev
          FROM "app"."student_profiles" sp
          JOIN "app"."season_memberships" sm ON sm."id" = sp."season_membership_id"
          WHERE sm."season_id" = ${season.id}
        `);
        const liveMaxRegRev = Number(liveMaxRes.rows[0]?.max_rev ?? '0');
        if (
          batch.expectedBaseRevision !== input.expectedBaseRevision ||
          batch.expectedBaseRevision !== liveMaxRegRev
        ) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_PREVIEW',
            `Student records changed after this preview was created (preview rev ${batch.expectedBaseRevision}, current rev ${liveMaxRegRev}). Upload again for a fresh preview.`,
          );
        }

        const changedEntries = entries
          .filter((e) => e.hasChanges && e.seasonMembershipId !== null)
          .sort((a, b) => a.seasonMembershipId!.localeCompare(b.seasonMembershipId!));
        if (changedEntries.length === 0) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'NO_CHANGES_DETECTED',
            'This staged batch has no academic field changes to apply.',
          );
        }

        // A05: Lock ALL matched rows with populated inputs (changed OR previously matching!) in sorted UUID order.
        const populatedEntries = entries
          .filter((e) => (e.hasPopulatedInputs || e.hasChanges) && e.seasonMembershipId !== null)
          .sort((a, b) => a.seasonMembershipId!.localeCompare(b.seasonMembershipId!));
        const populatedMemberIds = Array.from(
          new Set(populatedEntries.map((e) => e.seasonMembershipId!)),
        ).sort();
        const changedMemberIds = changedEntries.map((e) => e.seasonMembershipId!);

        // A10: Strict consistent lock order: placement_seasons (held FOR UPDATE) -> season_memberships (sorted FOR UPDATE) -> student_profiles (sorted FOR UPDATE).
        const memberRows = await tx
          .select()
          .from(seasonMemberships)
          .where(inArray(seasonMemberships.id, populatedMemberIds))
          .orderBy(seasonMemberships.id)
          .for('update');
        const memberById = new Map(memberRows.map((m) => [m.id, m]));

        // Live anti-self-impact check on changed rows
        if (changedMemberIds.some((mid) => memberById.get(mid)?.userId === auth.userId)) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'SELF_ACTION_FORBIDDEN',
              'You cannot apply bulk academic updates affecting your own student record.',
            ),
            {
              seasonId: season.id,
              actorUserId: auth.userId,
              actingRoleContext: auth.activeRoleContext,
              targetStudentUserId: auth.userId,
              entityType: 'register_sync_batch',
              entityId: batch.id,
              action: 'REGISTER_SYNC_SELF_APPLY_DENIED',
              reason: 'Blocked self-impact during bulk academic register sync confirmation.',
              requestId,
            },
          );
        }

        // Lock ALL populated student_profiles rows deterministically (sorted UUIDs)
        const lockedProfiles = await tx
          .select()
          .from(studentProfiles)
          .where(inArray(studentProfiles.seasonMembershipId, populatedMemberIds))
          .orderBy(studentProfiles.seasonMembershipId)
          .for('update');
        const profileByMemberId = new Map(lockedProfiles.map((p) => [p.seasonMembershipId, p]));

        // A02: Transactional freshness revalidation under lock (never trust stage-time flags alone).
        const [latestConfForConfirm] = await tx
          .select({ asOf: registerSyncBatches.asOf })
          .from(registerSyncBatches)
          .where(
            and(
              eq(registerSyncBatches.seasonId, season.id),
              eq(registerSyncBatches.status, 'CONFIRMED'),
              sql`${registerSyncBatches.asOf} IS NOT NULL`,
            ),
          )
          .orderBy(desc(registerSyncBatches.asOf))
          .limit(1);
        const liveFreshness = evaluateRegisterSyncFreshness({
          explicitAsOf: batch.asOf,
          effectiveAcademicRev: batch.academicRegisterRev,
          latestConfirmedAsOf: latestConfForConfirm?.asOf ?? null,
          maxLiveRegRev: liveMaxRegRev,
          changedTargets: changedMemberIds.map((mid) => {
            const lp = profileByMemberId.get(mid);
            return {
              registerRevision: lp?.registerRevision ?? 0,
              lastSyncedAt: lp?.lastSyncedAt ?? null,
            };
          }),
        });
        const effectiveStaleWarning = batch.staleWarning || liveFreshness.staleWarning;
        const effectiveExternalRegressed =
          batch.externalSourceRegressed || liveFreshness.externalSourceRegressed;
        const mergedStaleReasons = Array.from(
          new Set([...(batch.staleReasons ?? []), ...liveFreshness.staleReasons]),
        );
        if ((effectiveStaleWarning || effectiveExternalRegressed) && !input.allowStaleOverride) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_SOURCE_ACK_REQUIRED',
            'This academic extract carries a stale, regressed, or incomplete source-provenance warning under current records. Provide an explicit stale-source override acknowledgement and reason (at least 10 characters) to proceed.',
          );
        }

        // A05: Verify per-row revision, profile existence & branch on ALL populated rows (including MATCHED_UNCHANGED!)
        for (const e of populatedEntries) {
          const liveProf = profileByMemberId.get(e.seasonMembershipId!);
          const liveRev = liveProf?.registerRevision ?? 0;
          const liveHasProfile = Boolean(liveProf);
          const liveBranch = memberById.get(e.seasonMembershipId!)?.programmeBranch;
          if (e.expectedStudentRegisterRev !== null && liveRev !== e.expectedStudentRegisterRev) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_PREVIEW',
              `Student ${e.normalizedRollNumber}'s record changed since preview (rev ${e.expectedStudentRegisterRev} -> ${liveRev}). Re-upload to refresh.`,
            );
          }
          if (e.expectedHasProfile !== liveHasProfile) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_PREVIEW',
              `Student ${e.normalizedRollNumber}'s academic profile was created after preview. Re-upload to refresh.`,
            );
          }
          if (e.expectedProgrammeBranch && liveBranch && liveBranch !== e.expectedProgrammeBranch) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_PREVIEW',
              `Student ${e.normalizedRollNumber}'s branch changed after preview. Re-upload to refresh.`,
            );
          }
        }

        // Live re-check of open individual correction conflicts
        const liveOpenCorrs = await tx
          .select({
            id: academicCorrectionRequests.id,
            seasonMembershipId: academicCorrectionRequests.seasonMembershipId,
            fieldName: academicCorrectionRequests.fieldName,
            semesterNumber: academicCorrectionRequests.semesterNumber,
          })
          .from(academicCorrectionRequests)
          .where(
            and(
              eq(academicCorrectionRequests.seasonId, season.id),
              inArray(academicCorrectionRequests.seasonMembershipId, changedMemberIds),
              inArray(academicCorrectionRequests.status, [
                'SUBMITTED',
                'APPROVED_PENDING_REGISTER_SYNC',
              ]),
            ),
          );
        const openCorrKeys = new Set(
          liveOpenCorrs.map((c) => `${c.seasonMembershipId}:${c.fieldName}:${c.semesterNumber ?? 0}`),
        );

        for (const e of changedEntries) {
          const diffs = (e.fieldDiffsJson as unknown as RegisterFieldDiff[]) ?? [];
          for (const d of diffs) {
            const sem = d.fieldName === 'semester_cgpa' ? (d.semesterNumber ?? 0) : 0;
            if (openCorrKeys.has(`${e.seasonMembershipId}:${d.fieldName}:${sem}`)) {
              throw new AccessError(
                HttpStatus.CONFLICT,
                'CORRECTION_CONFLICT',
                `A conflicting open individual correction request appeared for ${e.normalizedRollNumber} (${d.label}). Resolve it in Record Corrections first.`,
              );
            }
          }
        }

        // A06: Lock target roster_entries rows directly (sorted UUIDs) before reading joined active drive/role status!
        await tx
          .select({ id: rosterEntries.id })
          .from(rosterEntries)
          .where(inArray(rosterEntries.seasonMembershipId, changedMemberIds))
          .orderBy(rosterEntries.id)
          .for('update');
        const allAffectedRosters = await tx
          .select({
            id: rosterEntries.id,
            driveId: driveRoles.driveId,
            driveRoleId: rosterEntries.driveRoleId,
            seasonMembershipId: rosterEntries.seasonMembershipId,
            status: rosterEntries.status,
            staleReasonTypes: rosterEntries.staleReasonTypes,
            version: rosterEntries.version,
          })
          .from(rosterEntries)
          .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
          .innerJoin(drives, eq(drives.id, driveRoles.driveId))
          .where(
            and(
              inArray(rosterEntries.seasonMembershipId, changedMemberIds),
              ne(drives.status, 'CANCELLED'),
              ne(driveRoles.status, 'CANCELLED'),
              inArray(rosterEntries.status, [
                'ELIGIBLE_APPROVED',
                'NEEDS_REVIEW',
                'ELIGIBLE_FLAGGED_FOR_REVIEW',
              ]),
            ),
          );

        const livePairsHash = sha256Hex(
          Array.from(new Set(allAffectedRosters.map((rr) => `${rr.driveRoleId}:${rr.seasonMembershipId}`)))
            .sort()
            .join('|'),
        );
        if (batch.affectedRolesHash && livePairsHash !== batch.affectedRolesHash) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'AFFECTED_DRIVES_CHANGED',
            'Active recruitment drive rosters affected by this update changed after the preview was created. Re-upload to review the updated affected drives before applying.',
          );
        }

        const affectedRostersByMember = new Map<string, typeof allAffectedRosters>();
        const appliedDriveIdsSet = new Set<string>();
        const appliedRoleIdsSet = new Set<string>();
        const appliedAffectedMembersSet = new Set<string>();
        for (const rr of allAffectedRosters) {
          const list = affectedRostersByMember.get(rr.seasonMembershipId) ?? [];
          list.push(rr);
          affectedRostersByMember.set(rr.seasonMembershipId, list);
          appliedDriveIdsSet.add(rr.driveId);
          appliedRoleIdsSet.add(rr.driveRoleId);
          appliedAffectedMembersSet.add(rr.seasonMembershipId);
        }

        const now = await this.getDbClock(tx);
        let flaggedRosterEntriesCount = 0;

        for (const e of changedEntries) {
          const memberId = e.seasonMembershipId!;
          const member = memberById.get(memberId)!;
          const prevProfile = profileByMemberId.get(memberId);
          const proposed = (e.proposedValuesJson as ProposedAcademicValues) ?? {};
          const nextRev = (prevProfile?.registerRevision ?? 0) + 1;

          // Update branch on season_memberships (immutable registration_receipt_snapshot stays 100% untouched!)
          if (proposed.programmeBranch !== undefined) {
            await tx
              .update(seasonMemberships)
              .set({ programmeBranch: proposed.programmeBranch, updatedAt: now })
              .where(eq(seasonMemberships.id, memberId));
          }

          // Upsert student_profiles keeping blank/omitted fields intact!
          const profileUpdates: Record<string, unknown> = {
            registerRevision: nextRev,
            lastSyncedAt: now,
            updatedAt: now,
          };
          if (proposed.hasActiveBacklog !== undefined) profileUpdates.hasActiveBacklog = proposed.hasActiveBacklog;
          if (proposed.tenthPassingYear !== undefined) profileUpdates.tenthPassingYear = proposed.tenthPassingYear;
          if (proposed.tenthScore !== undefined) profileUpdates.tenthScore = proposed.tenthScore;
          if (proposed.tenthScoreScale !== undefined) profileUpdates.tenthScoreScale = proposed.tenthScoreScale;
          if (proposed.tenthBoard !== undefined) profileUpdates.tenthBoard = proposed.tenthBoard;
          if (proposed.twelfthPassingYear !== undefined) profileUpdates.twelfthPassingYear = proposed.twelfthPassingYear;
          if (proposed.twelfthScore !== undefined) profileUpdates.twelfthScore = proposed.twelfthScore;
          if (proposed.twelfthScoreScale !== undefined) profileUpdates.twelfthScoreScale = proposed.twelfthScoreScale;
          if (proposed.twelfthBoard !== undefined) profileUpdates.twelfthBoard = proposed.twelfthBoard;
          if (proposed.isPwd !== undefined) profileUpdates.isPwd = proposed.isPwd;
          if (proposed.ugBranch !== undefined) profileUpdates.ugBranch = proposed.ugBranch;
          if (proposed.ugPassingYear !== undefined) profileUpdates.ugPassingYear = proposed.ugPassingYear;
          if (proposed.ugInstitutionName !== undefined) profileUpdates.ugInstitutionName = proposed.ugInstitutionName;
          if (proposed.ugCgpa !== undefined) profileUpdates.ugCgpa = proposed.ugCgpa;
          if (proposed.ugScoreScale !== undefined) profileUpdates.ugScoreScale = proposed.ugScoreScale;
          if (proposed.postUgWorkExperience !== undefined) profileUpdates.postUgWorkExperience = proposed.postUgWorkExperience;
          if (proposed.academicGaps !== undefined) profileUpdates.academicGaps = proposed.academicGaps;

          if (prevProfile) {
            await tx
              .update(studentProfiles)
              .set(profileUpdates)
              .where(eq(studentProfiles.seasonMembershipId, memberId));
          } else {
            await tx.insert(studentProfiles).values({
              seasonMembershipId: memberId,
              ...profileUpdates,
            });
          }

          // Append versioned academic_semester_records row (never overwrites history; preserves latest semester for earlier-sem updates!)
          if (proposed.semesterNumber !== undefined && proposed.semesterCgpa !== undefined) {
            const [curLatest] = await tx
              .select()
              .from(academicSemesterRecords)
              .where(
                and(
                  eq(academicSemesterRecords.seasonMembershipId, memberId),
                  eq(academicSemesterRecords.isLatest, true),
                ),
              );
            const becomesLatest = !curLatest || proposed.semesterNumber >= curLatest.semesterNumber;
            if (becomesLatest && curLatest) {
              await tx
                .update(academicSemesterRecords)
                .set({ isLatest: false })
                .where(eq(academicSemesterRecords.id, curLatest.id));
            }
            await tx.insert(academicSemesterRecords).values({
              seasonMembershipId: memberId,
              programmeType: member.programmeType,
              semesterNumber: proposed.semesterNumber,
              cgpaValue: proposed.semesterCgpa,
              registerRevision: nextRev,
              isLatest: becomesLatest,
              verifiedByUserId: auth.userId,
              verifiedAt: now,
            });
          }

          // Flag affected active roster_entries for review — NEVER auto-reject, withdraw, or send emails!
          const affectedRosters = affectedRostersByMember.get(memberId) ?? [];

          for (const rr of affectedRosters) {
            flaggedRosterEntriesCount += 1;
            const nextReasonTypes = Array.from(
              new Set([...(rr.staleReasonTypes ?? []), 'ACADEMIC_SYNC']),
            );
            await tx
              .update(rosterEntries)
              .set({
                staleSyncPending: true,
                staleReasonTypes: nextReasonTypes,
                flagReason: `Academic record updated by ${batch.batchCode} (${batch.sourceRevision}) — review required`,
                version: rr.version + 1,
                updatedAt: now,
              })
              .where(eq(rosterEntries.id, rr.id));
            await tx.insert(eligibilityReviewEvents).values({
              rosterEntryId: rr.id,
              driveRoleId: rr.driveRoleId,
              seasonMembershipId: memberId,
              previousStatus: rr.status,
              newStatus: rr.status,
              action: 'MARKED_STALE_ACADEMIC_SYNC',
              actorUserId: auth.userId,
              actingRoleContext: auth.activeRoleContext,
              reason: `Academic record updated by Bulk Register Sync ${batch.batchCode} (student rev ${prevProfile?.registerRevision ?? 0} -> ${nextRev}). Revalidation required; no automatic rejection or email.`,
              sourceRevision: batch.sourceRevision,
              createdAt: now,
            });
          }
        }

        // Advance monotonic season academic_change_seq (A05)
        await tx
          .update(placementSeasons)
          .set({
            academicChangeSeq: season.academicChangeSeq + 1,
            updatedAt: now,
          })
          .where(eq(placementSeasons.id, season.id));

        // Cancel any other open STAGED_PREVIEW batches in this season so stale previews cannot race
        await tx
          .update(registerSyncBatches)
          .set({
            status: 'CANCELLED',
            rejectedByUserId: auth.userId,
            rejectedReason: `Superseded by confirmed batch ${batch.batchCode}.`,
            rejectedAt: now,
          })
          .where(
            and(
              eq(registerSyncBatches.seasonId, season.id),
              eq(registerSyncBatches.status, 'STAGED_PREVIEW'),
              ne(registerSyncBatches.id, batch.id),
            ),
          );

        const committedCounts: RegisterSyncSummaryCounts = {
          ...parseCounts(batch.summaryCounts),
          changedStudents: changedEntries.length,
          affectedStudentsWithActiveDrives: appliedAffectedMembersSet.size,
          affectedDrivesCount: appliedDriveIdsSet.size,
          affectedRolesCount: appliedRoleIdsSet.size,
        };
        const staleOverrideApplied = Boolean(
          (effectiveStaleWarning || effectiveExternalRegressed) && input.allowStaleOverride,
        );

        const [updatedBatchRow] = await tx
          .update(registerSyncBatches)
          .set({
            status: 'CONFIRMED',
            confirmedByUserId: auth.userId,
            confirmedAt: now,
            appliedAffectedDriveIds: Array.from(appliedDriveIdsSet),
            appliedAffectedDriveRoleIds: Array.from(appliedRoleIdsSet),
            appliedSummaryCounts: committedCounts as unknown as Record<string, unknown>,
            staleWarning: effectiveStaleWarning,
            externalSourceRegressed: effectiveExternalRegressed,
            staleReasons: mergedStaleReasons,
            staleOverrideApplied,
            staleOverrideReason: staleOverrideApplied ? (input.staleOverrideReason?.trim() ?? null) : null,
            staleOverrideByUserId: staleOverrideApplied ? auth.userId : null,
            staleOverrideAt: staleOverrideApplied ? now : null,
          })
          .where(eq(registerSyncBatches.id, batch.id))
          .returning();

        await tx.insert(auditEvents).values({
          seasonId: season.id,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'register_sync_batch',
          entityId: batch.id,
          action: 'ACADEMIC_REGISTER_SYNC_CONFIRMED',
          reason: staleOverrideApplied
            ? `Applied bulk verified academic register sync ${batch.batchCode} with stale-source override: ${input.staleOverrideReason}`
            : `Applied bulk verified academic register sync ${batch.batchCode} (${changedEntries.length} students updated, ${flaggedRosterEntriesCount} active roster entries flagged for review; zero auto-rejections or emails).`,
          metadataRedacted: {
            batch_code: batch.batchCode,
            source_revision: batch.sourceRevision,
            updated_students: changedEntries.length,
            affected_drives: appliedDriveIdsSet.size,
            affected_roles: appliedRoleIdsSet.size,
            flagged_roster_entries: flaggedRosterEntriesCount,
            stale_override_applied: staleOverrideApplied,
            external_source_regressed: effectiveExternalRegressed,
            auto_rejections: 0,
            auto_withdrawals: 0,
            auto_emails: 0,
          },
          requestId,
          occurredAt: now,
        });

        // A09: Return applied batch mapped directly from RETURNING row (independent of latest-25 list!)
        const ws = await this.getWorkspaceInTx(tx, season.id);
        const actorIds = new Set<string>([updatedBatchRow!.stagedByUserId, auth.userId]);
        const actorRows = await tx
          .select({ id: users.id, fullName: users.fullName, canonicalCode: users.canonicalCode })
          .from(users)
          .where(inArray(users.id, Array.from(actorIds)));
        const confirmed = this.mapBatchSummary(
          updatedBatchRow!,
          season.code,
          new Map(actorRows.map((u) => [u.id, u])),
          null,
        );
        return { workspace: ws, batch: confirmed, idempotentReplay: false };
      }),
    );
  }

  async cancelBatch(
    auth: RequestAuthContext,
    rawBatchId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<RegisterSyncWorkspaceView> {
    const batchId = parseUuid(rawBatchId, 'INVALID_BATCH_ID', 'Invalid sync batch identifier.');
    const parsed = CancelRegisterSyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Provide a cancellation reason.',
      );
    }
    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertAdminGrant(tx, auth, true);
        const [batch] = await tx
          .select()
          .from(registerSyncBatches)
          .where(eq(registerSyncBatches.id, batchId))
          .for('update');
        if (!batch) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'BATCH_NOT_FOUND', 'Register sync batch not found.');
        }
        if (batch.status === 'CONFIRMED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'BATCH_ALREADY_CONFIRMED',
            'Confirmed academic register sync batches cannot be cancelled.',
          );
        }
        const now = await this.getDbClock(tx);
        await tx
          .update(registerSyncBatches)
          .set({
            status: 'CANCELLED',
            rejectedByUserId: auth.userId,
            rejectedReason: parsed.data.reason,
            rejectedAt: now,
          })
          .where(eq(registerSyncBatches.id, batch.id));
        await tx.insert(auditEvents).values({
          seasonId: batch.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'register_sync_batch',
          entityId: batch.id,
          action: 'ACADEMIC_REGISTER_SYNC_CANCELLED',
          reason: parsed.data.reason,
          requestId,
          occurredAt: now,
        });
        return this.getWorkspaceInTx(tx, batch.seasonId);
      }),
    );
  }
}
