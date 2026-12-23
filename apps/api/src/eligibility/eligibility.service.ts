import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ConfirmEligibilityRunRequestSchema,
  DiscardEligibilityRunRequestSchema,
  PreviewFilterSchema,
  RosterSortDirSchema,
  RosterSortFieldSchema,
  StageEligibilityMetaSchema,
  type EligibilityDiffSummary,
  type EligibilityImportMode,
  type EligibilityRunEntryView,
  type EligibilityRunPreviewView,
  type EligibilityRunSummaryView,
  type EligibilityValidationOutcome,
  type EligibilityValidationSeverity,
  type HandoffProducer,
  type HandoffRunStatus,
  type HandoffVerdict,
  type PreviewFilter,
  type RoleEligibilityWorkspaceView,
  type RosterEntryStatus,
  type RosterRevisionComparisonView,
  type RosterRevisionSummaryView,
  type RosterSortDir,
  type RosterSortField,
} from '@placemd/contracts';
import {
  academicCorrectionRequests,
  and,
  applications,
  auditEvents,
  desc,
  driveAssignments,
  driveRoleRevisions,
  driveRoles,
  drives,
  eligibilityHandoffEntries,
  eligibilityHandoffRuns,
  eligibilityReviewEvents,
  eq,
  inArray,
  isNull,
  ne,
  placementSeasons,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  sql,
  studentProfiles,
  userRoleAssignments,
  users,
  verifiedOffers,
  type DatabaseClient,
} from '@placemd/db';
import type { RequestAuthContext } from '../auth/decorators.js';
import { DenialWithAuditError, runWithDenialAudit } from '../auth/denial-audit.js';
import { AccessError } from '../auth/errors.js';
import type { ApiEnv } from '../env.js';
import { decodeExcelMetaHeader, sanitizeXlsxFilename } from '../excel/excel-limits.js';
import {
  buildEligibilityTemplateXlsx,
  buildValidationReportXlsx,
} from '../excel/excel-writer.js';
import {
  parseEligibilityWorkbookIsolated,
  type ParsedExcelCell,
} from '../excel/ooxml-parser.js';
import { ExcelSecurityError } from '../excel/zip-preflight.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../tokens.js';

type Tx = Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLL_SAFE_RE = /^[A-Z0-9][A-Z0-9._/-]{1,39}$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseUuid(raw: string, code: string, msg: string): string {
  if (!UUID_RE.test(raw)) throw new AccessError(HttpStatus.BAD_REQUEST, code, msg);
  return raw;
}

function normalizeText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeRollValue(raw: string): string {
  return raw.trim().toUpperCase();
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

/**
 * Shared hold-revalidation rule used identically in both stageImport preview and
 * confirmRun transactional finalization (A03).
 * A server-defaulted clock_timestamp() MUST NEVER clear an unresolved review hold.
 */
function canClearMemberHoldWithProvenance(params: {
  hasExplicitPreparedAt: boolean;
  asOf: Date;
  academicRegisterRev: number | null;
  liveRegisterRevision: number;
  liveLastSyncedAt: Date | null;
  liveLatestOfferMs: number | null;
  liveOpenCorrectionCount: number;
}): boolean {
  if (!params.hasExplicitPreparedAt) return false;
  if (params.liveOpenCorrectionCount > 0) return false;
  if (
    params.liveLastSyncedAt &&
    params.asOf.getTime() <= params.liveLastSyncedAt.getTime()
  ) {
    return false;
  }
  if (
    params.liveLatestOfferMs !== null &&
    params.asOf.getTime() <= params.liveLatestOfferMs
  ) {
    return false;
  }
  if (
    params.liveRegisterRevision > 0 &&
    (params.academicRegisterRev === null ||
      params.academicRegisterRev < params.liveRegisterRevision)
  ) {
    return false;
  }
  return true;
}

function diffBucketFor(
  outcome: EligibilityValidationOutcome,
  verdict: HandoffVerdict,
  isBlocking: boolean,
  alreadyApproved: boolean,
): EligibilityRunEntryView['diffBucket'] {
  if (isBlocking) return 'ERROR';
  if (outcome === 'OMITTED_FROM_NEW_LIST') return 'OMITTED';
  if (verdict === 'NEEDS_REVIEW') return 'NEEDS_REVIEW';
  if (verdict === 'INELIGIBLE') return 'INELIGIBLE';
  return alreadyApproved ? 'RETAINED' : 'ADDED';
}

function parseAuthoritativeCell(
  cell: ParsedExcelCell | undefined,
  fieldLabel: string,
): { ok: true; value: string } | { ok: false; code: string; message: string } {
  if (!cell || cell.kind === 'empty') {
    return {
      ok: false,
      code: 'BLANK_VALUE',
      message: `${fieldLabel} is blank.`,
    };
  }
  if (cell.isFormula) {
    return {
      ok: false,
      code: 'FORMULA_NOT_ALLOWED',
      message: `${fieldLabel} contains an Excel formula. Paste plain Text values (@) instead.`,
    };
  }
  if (cell.kind === 'number') {
    return {
      ok: false,
      code: 'AMBIGUOUS_NUMERIC_IDENTIFIER',
      message: `${fieldLabel} is stored as a numeric/scientific value ("${cell.rawValue}"). Format the column as Text (@) so leading zeros and exact digits are preserved.`,
    };
  }
  if (cell.kind === 'boolean' || cell.kind === 'error') {
    return {
      ok: false,
      code: 'INVALID_CELL_TYPE',
      message: `${fieldLabel} contains an unsupported Excel value ("${cell.rawValue}").`,
    };
  }
  const trimmed = cell.rawValue.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'BLANK_VALUE',
      message: `${fieldLabel} is blank.`,
    };
  }
  if (FORMULA_PREFIX_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'FORMULA_PREFIX_NOT_ALLOWED',
      message: `${fieldLabel} starts with a formula-like prefix ("${trimmed[0]}"). Remove it before importing.`,
    };
  }
  return { ok: true, value: trimmed };
}

interface RoleAccessContext {
  drive: typeof drives.$inferSelect;
  role: typeof driveRoles.$inferSelect;
  season: typeof placementSeasons.$inferSelect;
  isAdmin: boolean;
  isAssigned: boolean;
  isLegacyViewOnly: boolean;
  isSelfParticipant: boolean;
  canManage: boolean;
  peerDataHiddenForSelfConflict: boolean;
}

@Injectable()
export class EligibilityService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Eligibility service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async getDbClock(tx: Tx): Promise<Date> {
    const res = await tx.execute<{ now: Date }>(sql`SELECT clock_timestamp() AS now`);
    return new Date(res.rows[0]?.now ?? new Date());
  }

  /**
   * Detects post-stage changes to material role eligibility inputs (eligibility criteria,
   * job type, CTC/stipend disclosure, PPO terms) recorded in `drive_role_revisions`.
   * Cannot be bypassed with `allowStaleOverride`.
   */
  private async hasMaterialRoleInputDrift(
    tx: Tx,
    driveRoleId: string,
    stagedAt: Date,
  ): Promise<boolean> {
    const hit = await tx
      .select({ id: driveRoleRevisions.id })
      .from(driveRoleRevisions)
      .where(
        and(
          eq(driveRoleRevisions.driveRoleId, driveRoleId),
          sql`${driveRoleRevisions.changedAt} > ${stagedAt}`,
          sql`${driveRoleRevisions.changeCategories} && ARRAY['ELIGIBILITY', 'COMPENSATION']::text[]`,
        ),
      )
      .limit(1);
    return hit.length > 0;
  }

  private async isSelfParticipantOnDrive(
    tx: Tx | DatabaseClient['db'],
    userId: string,
    driveId: string,
  ): Promise<boolean> {
    const r = await tx.execute<{ hit: number }>(sql`
      SELECT 1 AS hit
      FROM "app"."season_memberships" sm
      WHERE sm."user_id" = ${userId}
        AND (
          EXISTS (
            SELECT 1 FROM "app"."roster_entries" re
            JOIN "app"."drive_roles" dr ON dr."id" = re."drive_role_id"
            WHERE dr."drive_id" = ${driveId} AND re."season_membership_id" = sm."id"
          )
          OR EXISTS (
            SELECT 1 FROM "app"."applications" a
            WHERE a."drive_id" = ${driveId} AND a."season_membership_id" = sm."id"
          )
        )
      LIMIT 1
    `);
    return r.rows.length > 0;
  }

  /**
   * Consistent global lock ordering (`PM-07`, `A08`, `A10`):
   * `user_role_assignments` (FOR SHARE) -> `placement_seasons` (FOR UPDATE on write)
   * -> `drives` (FOR SHARE) -> `drive_roles` (FOR UPDATE on write).
   * Holding `placement_seasons` FOR UPDATE on writes serializes eligibility
   * finalization against academic register sync and individual corrections,
   * eliminating READ COMMITTED phantom gaps and lock-order inversions.
   */
  private async resolveRoleAccess(
    tx: Tx,
    auth: RequestAuthContext,
    driveId: string,
    roleId: string,
    requireWrite: boolean,
    requestId?: string,
  ): Promise<RoleAccessContext> {
    const grants = await tx
      .select({
        id: userRoleAssignments.id,
        seasonId: userRoleAssignments.seasonId,
      })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, auth.userId),
          eq(userRoleAssignments.role, auth.activeRoleContext),
          isNull(userRoleAssignments.revokedAt),
        ),
      )
      .for('share');

    if (grants.length === 0) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'ROLE_GRANT_REVOKED',
        'Your active staff role assignment is no longer valid.',
      );
    }

    const [driveSeasonRef] = await tx
      .select({ seasonId: drives.seasonId })
      .from(drives)
      .where(eq(drives.id, driveId))
      .limit(1);
    if (!driveSeasonRef) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
    }

    const seasonQuery = tx
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.id, driveSeasonRef.seasonId));
    const [season] = requireWrite ? await seasonQuery.for('update') : await seasonQuery;
    if (!season) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'SEASON_NOT_FOUND', 'Season not found.');
    }

    const driveQuery = tx.select().from(drives).where(eq(drives.id, driveId));
    const [drive] = requireWrite ? await driveQuery.for('share') : await driveQuery;
    if (!drive) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
    }

    const roleQuery = tx
      .select()
      .from(driveRoles)
      .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)));
    const [role] = requireWrite ? await roleQuery.for('update') : await roleQuery;
    if (!role) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
    }

    const isAdmin = auth.activeRoleContext === 'ADMIN';
    const [assign] = await tx
      .select()
      .from(driveAssignments)
      .where(
        and(
          eq(driveAssignments.driveId, drive.id),
          eq(driveAssignments.userId, auth.userId),
          isNull(driveAssignments.revokedAt),
        ),
      );
    const hasSeasonGrant = isAdmin || grants.some((g) => g.seasonId === drive.seasonId);
    const isSelfParticipant =
      !isAdmin && (await this.isSelfParticipantOnDrive(tx, auth.userId, drive.id));
    const isAssigned = Boolean(assign);
    const isLegacyViewOnly = Boolean(assign && assign.scope === 'VIEW_ONLY');
    const peerDataHiddenForSelfConflict = !isAdmin && isSelfParticipant;
    const canManage = isAdmin
      ? true
      : Boolean(
          assign &&
            assign.scope === 'FULL_COORDINATOR' &&
            assign.status === 'ACTIVE' &&
            hasSeasonGrant &&
            !isSelfParticipant,
        );

    if (requireWrite && !canManage) {
      let code = 'UNASSIGNED_DRIVE_FORBIDDEN';
      let msg = 'Only assigned coordinators and administrators can manage eligibility rosters.';
      let action = 'ELIGIBILITY_UNASSIGNED_DENIED';
      if (isSelfParticipant) {
        code = 'CONFLICT_OF_INTEREST_DRIVE_LOCK';
        msg = 'You cannot manage eligibility on a drive where you participate as a student.';
        action = 'ELIGIBILITY_COI_DENIED';
      } else if (isLegacyViewOnly) {
        code = 'VIEW_ONLY_ASSIGNMENT_FORBIDDEN';
        msg = 'Legacy read-only assignments cannot import or approve eligibility rosters.';
        action = 'ELIGIBILITY_VIEW_ONLY_DENIED';
      } else if (!hasSeasonGrant) {
        code = 'CROSS_SEASON_ACCESS_FORBIDDEN';
        msg = 'Your coordinator assignment does not cover this placement season.';
        action = 'ELIGIBILITY_CROSS_SEASON_DENIED';
      }
      throw new DenialWithAuditError(new AccessError(HttpStatus.FORBIDDEN, code, msg), {
        seasonId: drive.seasonId,
        actorUserId: auth.userId,
        actingRoleContext: auth.activeRoleContext,
        effectiveDriveId: drive.id,
        entityType: 'drive_role',
        entityId: role.id,
        action,
        reason: msg,
        requestId,
      });
    }

    return {
      drive,
      role,
      season,
      isAdmin,
      isAssigned,
      isLegacyViewOnly,
      isSelfParticipant,
      canManage,
      peerDataHiddenForSelfConflict,
    };
  }

  private mapRunSummary(
    run: typeof eligibilityHandoffRuns.$inferSelect,
    userById: Map<string, { fullName: string; canonicalCode: string }>,
    previewToken: string | null = null,
    impact?: {
      currentlyEligibleCount?: number;
      retainedUnlistedCount?: number;
      explicitlyExcludedFromApprovedCount?: number;
      projectedApprovedCountOverride?: number;
    },
  ): EligibilityRunSummaryView {
    const stager = userById.get(run.stagedByUserId);
    const approver = run.approvedByUserId ? userById.get(run.approvedByUserId) : undefined;
    // A04: Use immutable persisted baseline/impact columns for finalized runs so later
    // roster changes never rewrite historical before/after breakdowns.
    const usePersistedSnapshot = run.status === 'APPROVED';
    const currentlyEligibleCount = usePersistedSnapshot
      ? run.baselineEligibleCount
      : (impact?.currentlyEligibleCount ?? (run.retainedCount + run.omittedFlaggedCount));
    const explicitlyExcludedFromApprovedCount = usePersistedSnapshot
      ? run.excludedFromApprovedCount
      : (impact?.explicitlyExcludedFromApprovedCount ?? 0);
    const retainedUnlistedCount = usePersistedSnapshot
      ? run.retainedUnlistedCount
      : (impact?.retainedUnlistedCount ??
        (run.importMode === 'INCREMENTAL'
          ? Math.max(0, currentlyEligibleCount - run.retainedCount - explicitlyExcludedFromApprovedCount)
          : 0));
    const retainedTotalCount = run.retainedCount + retainedUnlistedCount;
    const totalEligibleAfterApproval = usePersistedSnapshot
      ? run.projectedApprovedCount
      : (impact?.projectedApprovedCountOverride ??
        (run.importMode === 'INCREMENTAL'
          ? Math.max(0, currentlyEligibleCount + run.addedCount - explicitlyExcludedFromApprovedCount)
          : run.validEligibleCount));
    const diff: EligibilityDiffSummary = {
      totalRows: run.totalRows,
      validEligibleCount: run.validEligibleCount,
      addedCount: run.addedCount,
      retainedCount: run.retainedCount,
      omittedNeedsReviewCount: run.omittedFlaggedCount,
      explicitNeedsReviewCount: run.explicitNeedsReviewCount,
      explicitIneligibleCount: run.explicitIneligibleCount,
      blockingErrorCount: run.blockingErrorCount,
      warningCount: run.warningCount,
      netNewInviteForecast: run.addedCount,
      projectedApprovedRosterCount: totalEligibleAfterApproval,
      currentlyEligibleCount,
      newlyEligibleCount: run.addedCount,
      retainedInFileCount: run.retainedCount,
      retainedUnlistedCount,
      retainedTotalCount,
      explicitlyExcludedCount: run.explicitIneligibleCount,
      explicitlyExcludedFromApprovedCount,
      unresolvedCount: run.explicitNeedsReviewCount,
      totalEligibleAfterApproval,
    };
    // Manual Excel imports are self-reported even if producer metadata says PLACED (no authenticated API handoff yet)
    const isVerifiedPlaceDHandoff = false;
    const metadataTrustLabel =
      run.producer === 'PLACED'
        ? 'Self-reported PlaceD label (unverified)'
        : 'Manual Excel upload (self-reported)';
    return {
      id: run.id,
      handoffRunCode: run.handoffRunCode,
      producer: run.producer as HandoffProducer,
      isVerifiedPlaceDHandoff,
      metadataTrustLabel,
      importMode: run.importMode as EligibilityImportMode,
      status: run.status as HandoffRunStatus,
      sourceFilename: run.sourceFilename,
      sourceRevision: run.sourceRevision,
      policyRevision: run.policyRevision,
      academicRegisterRev: run.academicRegisterRev,
      asOfUtc: run.asOf.toISOString(),
      fileSha256: run.fileSha256,
      payloadSha256: run.payloadSha256,
      expectedBaseRosterRev: run.expectedBaseRosterRev,
      staleWarning: run.staleWarning,
      staleReasons: run.staleReasons ?? [],
      diff,
      errorSummary: run.errorSummary,
      stagedByName: stager?.fullName ?? 'Former Staff',
      stagedByCode: stager?.canonicalCode ?? 'UNKNOWN',
      approvedByName: approver?.fullName ?? null,
      approvedAt: run.approvedAt ? run.approvedAt.toISOString() : null,
      createdAt: run.createdAt.toISOString(),
      previewToken,
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Template Download (.xlsx, @ text format, formula-safe)                   */
  /* ------------------------------------------------------------------------ */

  async downloadTemplate(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    requestId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        // Up to 2 synthetic-cohort sample rows (or blank guidance if none)
        const sampleRows = await tx
          .select({
            rollNumber: seasonMemberships.rollNumber,
            fullName: users.fullName,
            branch: seasonMemberships.programmeBranch,
          })
          .from(seasonMemberships)
          .innerJoin(users, eq(users.id, seasonMemberships.userId))
          .where(
            and(
              eq(seasonMemberships.seasonId, ctx.drive.seasonId),
              eq(seasonMemberships.registrationStatus, 'VERIFIED_ACTIVE'),
              ne(seasonMemberships.userId, auth.userId),
            ),
          )
          .limit(2);

        const buffer = await buildEligibilityTemplateXlsx({
          seasonCode: ctx.season.code,
          driveCode: ctx.drive.driveCode,
          companyName: ctx.drive.companyName,
          roleCode: ctx.role.roleCode,
          roleTitle: ctx.role.title,
          sampleStudents: sampleRows,
        });
        const safeCode = ctx.role.roleCode.replace(/[^A-Za-z0-9_-]/g, '_');
        return {
          buffer,
          filename: `Eligibility-Template-${ctx.season.code}-${safeCode}.xlsx`,
        };
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Workspace Read (Role Roster, Revisions, Staged Runs — paginated)         */
  /* ------------------------------------------------------------------------ */

  async getWorkspace(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    query: Record<string, unknown>,
  ): Promise<RoleEligibilityWorkspaceView> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
    const statusFilter = typeof query.status === 'string' ? query.status.trim() : '';
    const sortByParsed = RosterSortFieldSchema.safeParse(query.sortBy ?? 'rollNumber');
    const sortBy: RosterSortField = sortByParsed.success ? sortByParsed.data : 'rollNumber';
    const sortDirParsed = RosterSortDirSchema.safeParse(query.sortDir ?? 'asc');
    const sortDir: RosterSortDir = sortDirParsed.success ? sortDirParsed.data : 'asc';
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(10, Number.parseInt(String(query.pageSize ?? '25'), 10) || 25),
    );

    const { db } = this.requireDb();
    return db.transaction(async (tx) => {
      const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, false);

      // Dual-role self-participants get zero peer counts, revision numbers, history, or import metadata (no misleading zeros)
      if (ctx.peerDataHiddenForSelfConflict) {
        return {
          driveId: ctx.drive.id,
          driveRoleId: ctx.role.id,
          roleCode: ctx.role.roleCode,
          roleTitle: ctx.role.title,
          seasonId: ctx.season.id,
          seasonCode: ctx.season.code,
          activeRosterRevisionNo: null,
          uploadLimits: this.env.excelUploadLimits,
          canManage: false,
          peerDataHiddenForSelfConflict: true,
          isReadOnlyCrossDrive: false,
          counts: null,
          rosterEntries: [],
          totalRosterEntries: 0,
          rosterPage: 1,
          rosterPageSize: pageSize,
          rosterSortBy: sortBy,
          rosterSortDir: sortDir,
          revisions: [],
          stagedRuns: [],
        };
      }

      const [revRows, entryRows, runRows, appRows] = await Promise.all([
        tx
          .select()
          .from(rosterRevisions)
          .where(
            and(
              eq(rosterRevisions.driveRoleId, ctx.role.id),
              eq(rosterRevisions.isFinalized, true),
            ),
          )
          .orderBy(desc(rosterRevisions.revisionNo)),
        tx
          .select({
            entry: rosterEntries,
            rollNumber: seasonMemberships.rollNumber,
            fullName: users.fullName,
            branch: seasonMemberships.programmeBranch,
          })
          .from(rosterEntries)
          .innerJoin(
            seasonMemberships,
            eq(seasonMemberships.id, rosterEntries.seasonMembershipId),
          )
          .innerJoin(users, eq(users.id, seasonMemberships.userId))
          .where(eq(rosterEntries.driveRoleId, ctx.role.id)),
        ctx.canManage
          ? tx
              .select()
              .from(eligibilityHandoffRuns)
              .where(eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id))
              .orderBy(desc(eligibilityHandoffRuns.createdAt))
              .limit(25)
          : Promise.resolve([]),
        tx
          .select({ seasonMembershipId: applications.seasonMembershipId })
          .from(applications)
          .where(
            and(
              eq(applications.driveRoleId, ctx.role.id),
              ne(applications.status, 'CANCELLED_BY_DRIVE'),
            ),
          ),
      ]);

      // Fetch handoff runs referenced by revisions for producer/importMode metadata
      const refRunIds = revRows
        .map((r) => r.sourceHandoffRunId)
        .filter((id): id is string => Boolean(id));
      const allRunIds = Array.from(new Set([...refRunIds, ...runRows.map((r) => r.id)]));
      const refRuns =
        allRunIds.length > 0
          ? await tx
              .select()
              .from(eligibilityHandoffRuns)
              .where(inArray(eligibilityHandoffRuns.id, allRunIds))
          : [];
      const refRunById = new Map(refRuns.map((r) => [r.id, r]));

      const userIds = new Set<string>();
      for (const r of revRows) userIds.add(r.approvedByUserId);
      for (const r of runRows) {
        userIds.add(r.stagedByUserId);
        if (r.approvedByUserId) userIds.add(r.approvedByUserId);
      }
      const userRows =
        userIds.size > 0
          ? await tx
              .select({
                id: users.id,
                fullName: users.fullName,
                canonicalCode: users.canonicalCode,
                status: users.status,
              })
              .from(users)
              .where(inArray(users.id, Array.from(userIds)))
          : [];
      const userById = new Map(userRows.map((u) => [u.id, u]));
      const revNoById = new Map(revRows.map((r) => [r.id, r.revisionNo]));
      const appMemberSet = new Set(appRows.map((a) => a.seasonMembershipId));

      const counts = {
        eligibleApproved: 0,
        eligibleReadyCount: 0,
        staleSyncReviewCount: 0,
        omittedNeedsReview: 0,
        needsReview: 0,
        ineligibleInternal: 0,
        removedWithReason: 0,
      };
      for (const row of entryRows) {
        if (row.entry.status === 'ELIGIBLE_APPROVED') {
          counts.eligibleApproved += 1;
          if (row.entry.staleSyncPending) counts.staleSyncReviewCount += 1;
          else counts.eligibleReadyCount += 1;
        } else if (row.entry.status === 'ELIGIBLE_FLAGGED_FOR_REVIEW') {
          counts.omittedNeedsReview += 1;
        } else if (row.entry.status === 'NEEDS_REVIEW') {
          counts.needsReview += 1;
        } else if (row.entry.status === 'INELIGIBLE_INTERNAL') {
          counts.ineligibleInternal += 1;
        } else if (row.entry.status === 'ELIGIBLE_REMOVED_WITH_REASON') {
          counts.removedWithReason += 1;
        }
      }

      // Unassigned read-only coordinators do NOT see internal-only INELIGIBLE rows
      const visibleEntries = entryRows.filter((row) => {
        if (!ctx.canManage && row.entry.status === 'INELIGIBLE_INTERNAL') return false;
        if (statusFilter === 'STALE_SYNC_PENDING') {
          if (!row.entry.staleSyncPending) return false;
        } else if (statusFilter && statusFilter !== 'ALL' && row.entry.status !== statusFilter) {
          return false;
        }
        if (search) {
          return (
            row.rollNumber.toLowerCase().includes(search) ||
            row.fullName.toLowerCase().includes(search) ||
            row.branch.toLowerCase().includes(search)
          );
        }
        return true;
      });
      visibleEntries.sort((a, b) => {
        let cmp: number;
        if (sortBy === 'fullName') cmp = a.fullName.localeCompare(b.fullName);
        else if (sortBy === 'branch') cmp = a.branch.localeCompare(b.branch) || a.rollNumber.localeCompare(b.rollNumber);
        else if (sortBy === 'status') cmp = a.entry.status.localeCompare(b.entry.status) || a.rollNumber.localeCompare(b.rollNumber);
        else if (sortBy === 'updatedAt') cmp = a.entry.updatedAt.getTime() - b.entry.updatedAt.getTime();
        else cmp = a.rollNumber.localeCompare(b.rollNumber);
        return sortDir === 'desc' ? -cmp : cmp;
      });
      const slice = visibleEntries.slice((page - 1) * pageSize, page * pageSize);

      const revisions: RosterRevisionSummaryView[] = revRows.map((rev) => {
        const approver = userById.get(rev.approvedByUserId);
        const refRun = rev.sourceHandoffRunId ? refRunById.get(rev.sourceHandoffRunId) : undefined;
        return {
          id: rev.id,
          revisionNo: rev.revisionNo,
          sourceHandoffRunId: rev.sourceHandoffRunId,
          sourceHandoffRunCode: refRun?.handoffRunCode ?? null,
          producer: (refRun?.producer as HandoffProducer | undefined) ?? null,
          importMode: (refRun?.importMode as EligibilityImportMode | undefined) ?? null,
          sourceRevision: rev.sourceRevision,
          sourcePreparedAt: rev.sourcePreparedAt.toISOString(),
          academicRegisterRevAtApproval: rev.academicRegisterRevAtApproval,
          normalizedSetHash: rev.normalizedSetHash,
          approvedCount: rev.approvedCount,
          addedCount: rev.addedCount,
          omittedFlaggedCount: rev.omittedFlaggedCount,
          approvedByName: approver?.fullName ?? 'Former Staff',
          approvedByCode: approver?.canonicalCode ?? 'UNKNOWN',
          approvedByStatus: (approver?.status as 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED') ?? 'DEACTIVATED',
          approvedAt: rev.approvedAt.toISOString(),
        };
      });

      return {
        driveId: ctx.drive.id,
        driveRoleId: ctx.role.id,
        roleCode: ctx.role.roleCode,
        roleTitle: ctx.role.title,
        seasonId: ctx.season.id,
        seasonCode: ctx.season.code,
        activeRosterRevisionNo: ctx.role.activeRosterRevisionNo,
        uploadLimits: this.env.excelUploadLimits,
        canManage: ctx.canManage,
        peerDataHiddenForSelfConflict: ctx.peerDataHiddenForSelfConflict,
        isReadOnlyCrossDrive: !ctx.canManage && !ctx.peerDataHiddenForSelfConflict,
        counts: ctx.canManage
          ? counts
          : { ...counts, ineligibleInternal: 0 },
        rosterEntries: slice.map((r) => ({
          id: r.entry.id,
          rollNumber: r.rollNumber,
          fullName: r.fullName,
          branch: r.branch,
          status: r.entry.status as RosterEntryStatus,
          sourceRegisterRev: r.entry.sourceRegisterRev,
          latestRevisionNo: r.entry.latestRosterRevisionId
            ? (revNoById.get(r.entry.latestRosterRevisionId) ?? null)
            : null,
          flagReason: r.entry.flagReason,
          staleSyncPending: r.entry.staleSyncPending,
          staleReasonTypes: r.entry.staleReasonTypes ?? [],
          hasExistingApplication: appMemberSet.has(r.entry.seasonMembershipId),
          updatedAt: r.entry.updatedAt.toISOString(),
        })),
        totalRosterEntries: visibleEntries.length,
        rosterPage: page,
        rosterPageSize: pageSize,
        rosterSortBy: sortBy,
        rosterSortDir: sortDir,
        revisions,
        stagedRuns: runRows.map((r) => {
          const rev = revRows.find((rv) => rv.sourceHandoffRunId === r.id);
          return this.mapRunSummary(r, userById, null, {
            currentlyEligibleCount:
              r.status === 'STAGED_PREVIEW'
                ? counts.eligibleApproved
                : r.retainedCount + r.omittedFlaggedCount,
            projectedApprovedCountOverride:
              rev?.approvedCount ??
              (r.importMode === 'INCREMENTAL' && r.status === 'STAGED_PREVIEW'
                ? undefined
                : r.validEligibleCount),
          });
        }),
      };
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Stage .xlsx Import (Worker-Thread Pre-Flight + Zero Side Effects)        */
  /* ------------------------------------------------------------------------ */

  async stageImport(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawMetaHeader: string | undefined,
    rawXlsxBody: unknown,
    requestId?: string,
  ): Promise<EligibilityRunPreviewView> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const parsedMeta = StageEligibilityMetaSchema.safeParse(decodeExcelMetaHeader(rawMetaHeader));
    if (!parsedMeta.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsedMeta.error.issues[0]?.message ?? 'Invalid eligibility import metadata.',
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

    // Parse inside isolated worker thread (yauzl streaming pre-flight + OOXML formula inspector + read-excel-file check)
    let parsedBook;
    try {
      parsedBook = await parseEligibilityWorkbookIsolated(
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

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        if (ctx.drive.status === 'CANCELLED' || ctx.role.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_CANCELLED',
            'Cannot import eligibility for a cancelled drive or job role.',
          );
        }

        // Cross-check optional _HANDOFF_META sheet strictly against target workspace
        const wbMeta = parsedBook.meta;
        if (wbMeta.schema_version && wbMeta.schema_version !== '1.0') {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'UNSUPPORTED_SCHEMA_VERSION',
            `Unsupported handoff schema_version "${wbMeta.schema_version}" (expected "1.0").`,
          );
        }
        if (
          wbMeta.season_id &&
          wbMeta.season_id !== ctx.season.code &&
          wbMeta.season_id !== ctx.season.id
        ) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'WRONG_SEASON',
            `Workbook targets season "${wbMeta.season_id}", but you are importing into "${ctx.season.code}".`,
          );
        }
        if (
          wbMeta.drive_id &&
          wbMeta.drive_id !== ctx.drive.driveCode &&
          wbMeta.drive_id !== ctx.drive.id
        ) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'WRONG_DRIVE',
            `Workbook targets drive "${wbMeta.drive_id}", not "${ctx.drive.driveCode}".`,
          );
        }
        if (
          wbMeta.drive_role_id &&
          wbMeta.drive_role_id !== ctx.role.roleCode &&
          wbMeta.drive_role_id !== ctx.role.id
        ) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'WRONG_ROLE',
            `Workbook targets role "${wbMeta.drive_role_id}", not "${ctx.role.roleCode}".`,
          );
        }

        const effectiveProducer: HandoffProducer =
          wbMeta.producer === 'PLACED' || meta.producer === 'PLACED' ? 'PLACED' : 'MANUAL_EXCEL';
        const effectivePolicyRev =
          meta.policyRevision || wbMeta.policy_revision || null;
        if (effectiveProducer === 'PLACED' && !effectivePolicyRev) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'POLICY_REVISION_REQUIRED',
            'PlaceD handoff imports must include a policy_revision identifier.',
          );
        }

        // A15: Resolve import mode AFTER reading workbook metadata; never silently fall back
        // from INCREMENTAL to FULL_REPLACEMENT, and surface disagreements explicitly.
        const wbModeRaw = wbMeta.import_mode?.trim().toUpperCase();
        let wbMode: EligibilityImportMode | null = null;
        if (wbModeRaw) {
          if (wbModeRaw !== 'FULL_REPLACEMENT' && wbModeRaw !== 'INCREMENTAL') {
            throw new AccessError(
              HttpStatus.UNPROCESSABLE_ENTITY,
              'INVALID_IMPORT_MODE',
              `Workbook _HANDOFF_META specifies unsupported import_mode "${wbMeta.import_mode}". Use FULL_REPLACEMENT or INCREMENTAL.`,
            );
          }
          wbMode = wbModeRaw;
        }
        let effectiveImportMode: EligibilityImportMode;
        let importModeSource: 'REQUEST' | 'WORKBOOK_META' | 'DEFAULT' | 'REQUEST_OVERRIDE';
        if (meta.importMode && wbMode && meta.importMode !== wbMode) {
          if (!meta.overrideWorkbookImportMode) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'IMPORT_MODE_MISMATCH',
              `Workbook metadata declares "${wbMode}", but this upload requested "${meta.importMode}". Choose the matching Import Method or explicitly confirm overriding the workbook mode.`,
            );
          }
          effectiveImportMode = meta.importMode;
          importModeSource = 'REQUEST_OVERRIDE';
        } else if (meta.importMode) {
          effectiveImportMode = meta.importMode;
          importModeSource = 'REQUEST';
        } else if (wbMode) {
          effectiveImportMode = wbMode;
          importModeSource = 'WORKBOOK_META';
        } else {
          effectiveImportMode = 'FULL_REPLACEMENT';
          importModeSource = 'DEFAULT';
        }

        const now = await this.getDbClock(tx);
        const explicitAsOf = parseExplicitPreparedAt(
          meta.preparedAtUtc || wbMeta.prepared_at_utc,
        );
        const hasExplicitPreparedAt = explicitAsOf !== null;
        const asOf = explicitAsOf ?? now;
        const effectiveSourceRev =
          meta.sourceRevision || wbMeta.source_revision || 'MANUAL-REV';
        const effectiveAcademicRev =
          meta.academicRegisterRev ??
          (wbMeta.academic_register_rev && /^\d+$/.test(wbMeta.academic_register_rev)
            ? Number.parseInt(wbMeta.academic_register_rev, 10)
            : null);

        // Load cohort memberships in target season, other seasons, offers, open corrections, current entries, latest revision
        const [
          seasonMembers,
          otherSeasonMembers,
          currentEntries,
          latestRevs,
          seasonOffers,
          seasonOpenCorrs,
        ] = await Promise.all([
          tx
            .select({
              id: seasonMemberships.id,
              userId: seasonMemberships.userId,
              rollNumber: seasonMemberships.rollNumber,
              branch: seasonMemberships.programmeBranch,
              registrationStatus: seasonMemberships.registrationStatus,
              fullName: users.fullName,
              registerRevision: studentProfiles.registerRevision,
              lastSyncedAt: studentProfiles.lastSyncedAt,
            })
            .from(seasonMemberships)
            .innerJoin(users, eq(users.id, seasonMemberships.userId))
            .leftJoin(
              studentProfiles,
              eq(studentProfiles.seasonMembershipId, seasonMemberships.id),
            )
            .where(eq(seasonMemberships.seasonId, ctx.drive.seasonId)),
          tx
            .select({ rollNumber: seasonMemberships.rollNumber })
            .from(seasonMemberships)
            .where(ne(seasonMemberships.seasonId, ctx.drive.seasonId)),
          tx
            .select()
            .from(rosterEntries)
            .where(eq(rosterEntries.driveRoleId, ctx.role.id)),
          tx
            .select()
            .from(rosterRevisions)
            .where(
              and(
                eq(rosterRevisions.driveRoleId, ctx.role.id),
                eq(rosterRevisions.isFinalized, true),
              ),
            )
            .orderBy(desc(rosterRevisions.revisionNo))
            .limit(1),
          tx
            .select({
              seasonMembershipId: verifiedOffers.seasonMembershipId,
              updatedAt: verifiedOffers.updatedAt,
            })
            .from(verifiedOffers)
            .where(eq(verifiedOffers.seasonId, ctx.drive.seasonId)),
          tx
            .select({
              seasonMembershipId: academicCorrectionRequests.seasonMembershipId,
            })
            .from(academicCorrectionRequests)
            .where(
              and(
                eq(academicCorrectionRequests.seasonId, ctx.drive.seasonId),
                inArray(academicCorrectionRequests.status, [
                  'SUBMITTED',
                  'APPROVED_PENDING_REGISTER_SYNC',
                ]),
              ),
            ),
        ]);

        const memberByRoll = new Map(
          seasonMembers.map((m) => [normalizeRollValue(m.rollNumber), m]),
        );
        const memberById = new Map(seasonMembers.map((m) => [m.id, m]));
        const offerStatsByMember = new Map<string, { count: number; latestMs: number; latestIso: string }>();
        for (const o of seasonOffers) {
          const ms = o.updatedAt.getTime();
          const cur = offerStatsByMember.get(o.seasonMembershipId);
          if (!cur) offerStatsByMember.set(o.seasonMembershipId, { count: 1, latestMs: ms, latestIso: o.updatedAt.toISOString() });
          else {
            cur.count += 1;
            if (ms > cur.latestMs) { cur.latestMs = ms; cur.latestIso = o.updatedAt.toISOString(); }
          }
        }
        const openCorrCountByMember = new Map<string, number>();
        for (const c of seasonOpenCorrs) {
          openCorrCountByMember.set(c.seasonMembershipId, (openCorrCountByMember.get(c.seasonMembershipId) ?? 0) + 1);
        }
        const existingEntryByMemberId = new Map(
          currentEntries.map((e) => [e.seasonMembershipId, e]),
        );
        const otherSeasonRollSet = new Set(
          otherSeasonMembers.map((m) => normalizeRollValue(m.rollNumber)),
        );
        const currentlyApprovedByMemberId = new Map(
          currentEntries
            .filter((e) => e.status === 'ELIGIBLE_APPROVED')
            .map((e) => [e.seasonMembershipId, e]),
        );
        const latestRev = latestRevs[0] ?? null;

        // Validate every single data row strictly
        const cm = parsedBook.columnMap;
        const seenRolls = new Map<string, number>();
        const stagedEntries: Array<{
          rowNumber: number;
          rawRollNumber: string;
          normalizedRollNumber: string;
          seasonMembershipId: string | null;
          verdict: HandoffVerdict;
          validationOutcome: EligibilityValidationOutcome;
          severity: EligibilityValidationSeverity;
          isBlocking: boolean;
          uploadedFullName: string | null;
          uploadedBranch: string | null;
          message: string;
          reasonCodes: string[];
        }> = [];

        const validEligibleRolls: string[] = [];
        const validEligibleMemberIds = new Set<string>();
        const explicitlyListedMemberIds = new Set<string>();
        const canonicalPayloadPairs: string[] = [];
        const affectedMemberUserIds = new Set<string>();
        let selfImpactDetected = false;
        let maxDataRowNo = 0;

        for (const row of parsedBook.dataRows) {
          maxDataRowNo = Math.max(maxDataRowNo, row.excelRowNumber);
          const rollRes = parseAuthoritativeCell(row.cells.get(cm.rollNumber), 'Roll Number');
          const nameCell = cm.fullName !== undefined ? row.cells.get(cm.fullName) : undefined;
          const branchCell = cm.branch !== undefined ? row.cells.get(cm.branch) : undefined;
          const uploadedName =
            nameCell && nameCell.kind === 'string' && !nameCell.isFormula
              ? nameCell.rawValue.trim() || null
              : null;
          const uploadedBranch =
            branchCell && branchCell.kind === 'string' && !branchCell.isFormula
              ? branchCell.rawValue.trim() || null
              : null;

          const reasonCell = cm.reasonCode !== undefined ? row.cells.get(cm.reasonCode) : undefined;
          const importedReasons =
            reasonCell && reasonCell.kind === 'string' && !reasonCell.isFormula
              ? reasonCell.rawValue
                  .split(/[,;|]/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 10)
              : [];

          if (!rollRes.ok) {
            const rawDisplay = row.cells.get(cm.rollNumber)?.rawValue ?? '(blank)';
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawDisplay.slice(0, 60),
              normalizedRollNumber: '',
              seasonMembershipId: null,
              verdict: 'NEEDS_REVIEW',
              validationOutcome: 'MALFORMED_IDENTIFIER',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: rollRes.message,
              reasonCodes: [rollRes.code],
            });
            continue;
          }

          const rawRoll = rollRes.value;
          const normRoll = normalizeRollValue(rawRoll);
          if (!ROLL_SAFE_RE.test(normRoll)) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll.slice(0, 60),
              normalizedRollNumber: normRoll.slice(0, 40),
              seasonMembershipId: null,
              verdict: 'NEEDS_REVIEW',
              validationOutcome: 'MALFORMED_IDENTIFIER',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: 'Roll Number contains invalid characters or exceeds length limits.',
              reasonCodes: ['INVALID_ROLL_FORMAT'],
            });
            continue;
          }

          // Cross-check optional Season / Drive ID / Role ID columns strictly
          if (cm.season !== undefined) {
            const sCell = parseAuthoritativeCell(row.cells.get(cm.season), 'Season');
            if (!sCell.ok) {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: sCell.code === 'BLANK_VALUE' ? 'WRONG_SEASON' : 'MALFORMED_IDENTIFIER',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: sCell.message,
                reasonCodes: [sCell.code],
              });
              continue;
            }
            if (sCell.value !== ctx.season.code && sCell.value !== ctx.season.id) {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: 'WRONG_SEASON',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: `Row specifies season "${sCell.value}", expected "${ctx.season.code}".`,
                reasonCodes: ['ROW_SEASON_MISMATCH'],
              });
              continue;
            }
          }

          if (cm.driveId !== undefined) {
            const dCell = parseAuthoritativeCell(row.cells.get(cm.driveId), 'Drive ID');
            if (!dCell.ok || (dCell.value !== ctx.drive.driveCode && dCell.value !== ctx.drive.id)) {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: dCell.ok ? 'WRONG_DRIVE' : 'MALFORMED_IDENTIFIER',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: dCell.ok
                  ? `Row specifies drive "${dCell.value}", expected "${ctx.drive.driveCode}".`
                  : dCell.message,
                reasonCodes: [dCell.ok ? 'ROW_DRIVE_MISMATCH' : dCell.code],
              });
              continue;
            }
          }

          if (cm.roleId !== undefined) {
            const rCell = parseAuthoritativeCell(row.cells.get(cm.roleId), 'Role ID');
            if (!rCell.ok || (rCell.value !== ctx.role.roleCode && rCell.value !== ctx.role.id)) {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: rCell.ok ? 'WRONG_ROLE' : 'MALFORMED_IDENTIFIER',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: rCell.ok
                  ? `Row specifies role "${rCell.value}", expected "${ctx.role.roleCode}".`
                  : rCell.message,
                reasonCodes: [rCell.ok ? 'ROW_ROLE_MISMATCH' : rCell.code],
              });
              continue;
            }
          }

          // Duplicate roll number check
          if (seenRolls.has(normRoll)) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: memberByRoll.get(normRoll)?.id ?? null,
              verdict: 'NEEDS_REVIEW',
              validationOutcome: 'DUPLICATE_IN_FILE',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: `Duplicate roll number (already appears on row ${seenRolls.get(normRoll)}). Remove duplicates before approving.`,
              reasonCodes: ['DUPLICATE_IN_FILE'],
            });
            continue;
          }
          seenRolls.set(normRoll, row.excelRowNumber);

          // Parse Eligibility Verdict (defaults to ELIGIBLE only when column is absent)
          let verdict: HandoffVerdict = 'ELIGIBLE';
          if (cm.verdict !== undefined) {
            const vRes = parseAuthoritativeCell(row.cells.get(cm.verdict), 'Eligibility Verdict');
            if (!vRes.ok) {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: memberByRoll.get(normRoll)?.id ?? null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: 'MALFORMED_IDENTIFIER',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: `${vRes.message} Allowed values: ELIGIBLE, NEEDS_REVIEW, INELIGIBLE.`,
                reasonCodes: [vRes.code],
              });
              continue;
            }
            const upperV = vRes.value.toUpperCase();
            if (upperV === 'ELIGIBLE' || upperV === 'NEEDS_REVIEW' || upperV === 'INELIGIBLE') {
              verdict = upperV;
            } else {
              stagedEntries.push({
                rowNumber: row.excelRowNumber,
                rawRollNumber: rawRoll,
                normalizedRollNumber: normRoll,
                seasonMembershipId: memberByRoll.get(normRoll)?.id ?? null,
                verdict: 'NEEDS_REVIEW',
                validationOutcome: 'MALFORMED_IDENTIFIER',
                severity: 'BLOCKING_ERROR',
                isBlocking: true,
                uploadedFullName: uploadedName,
                uploadedBranch,
                message: `Unsupported Eligibility Verdict "${vRes.value}". Allowed values: ELIGIBLE, NEEDS_REVIEW, INELIGIBLE.`,
                reasonCodes: ['INVALID_VERDICT'],
              });
              continue;
            }
          }

          // Match against target season cohort
          const member = memberByRoll.get(normRoll);
          if (!member) {
            const inOtherSeason = otherSeasonRollSet.has(normRoll);
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: null,
              verdict,
              validationOutcome: inOtherSeason ? 'WRONG_SEASON' : 'UNKNOWN_ROLL_NUMBER',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: inOtherSeason
                ? `Roll number belongs to a different placement season, not ${ctx.season.code}.`
                : `Roll number "${normRoll}" was not found in the ${ctx.season.code} cohort.`,
              reasonCodes: [inOtherSeason ? 'STUDENT_WRONG_SEASON' : 'UNKNOWN_ROLL_NUMBER'],
            });
            continue;
          }

          // Reject formula cells in optional name/branch columns as well
          if (nameCell?.isFormula || branchCell?.isFormula) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict,
              validationOutcome: 'MALFORMED_IDENTIFIER',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: 'Formula values are not permitted in Full Name or Branch columns.',
              reasonCodes: ['FORMULA_NOT_ALLOWED'],
            });
            continue;
          }

          // Cross-check optional Full Name / Branch to detect swapped IDs
          if (uploadedName && normalizeText(uploadedName) !== normalizeText(member.fullName)) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict,
              validationOutcome: 'AMBIGUOUS_MATCH',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: `Full Name mismatch: sheet says "${uploadedName}", registered record says "${member.fullName}".`,
              reasonCodes: ['NAME_MISMATCH'],
            });
            continue;
          }
          if (uploadedBranch && normalizeText(uploadedBranch) !== normalizeText(member.branch)) {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict,
              validationOutcome: 'AMBIGUOUS_MATCH',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: `Branch mismatch: sheet says "${uploadedBranch}", registered record says "${member.branch}".`,
              reasonCodes: ['BRANCH_MISMATCH'],
            });
            continue;
          }

          // Reject unregistered/unverified registrations from approved invite list
          if (member.registrationStatus !== 'VERIFIED_ACTIVE' && verdict === 'ELIGIBLE') {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict,
              validationOutcome: 'UNREGISTERED_OR_UNVERIFIED',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: `Student registration is currently ${member.registrationStatus} (must be VERIFIED_ACTIVE before eligibility approval).`,
              reasonCodes: ['REGISTRATION_NOT_VERIFIED'],
            });
            continue;
          }

          // Anti-self-impact check on included rows
          affectedMemberUserIds.add(member.userId);
          explicitlyListedMemberIds.add(member.id);
          if (member.userId === auth.userId) {
            selfImpactDetected = true;
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict,
              validationOutcome: 'SELF_CONFLICT_BLOCKED',
              severity: 'BLOCKING_ERROR',
              isBlocking: true,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: 'You cannot import or modify your own student eligibility record. Ask another coordinator or administrator.',
              reasonCodes: ['SELF_ACTION_FORBIDDEN'],
            });
            continue;
          }

          canonicalPayloadPairs.push(`${normRoll}:${verdict}`);
          if (verdict === 'ELIGIBLE') {
            validEligibleRolls.push(normRoll);
            validEligibleMemberIds.add(member.id);
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict: 'ELIGIBLE',
              validationOutcome: 'MATCHED_ELIGIBLE',
              severity: 'OK',
              isBlocking: false,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: currentlyApprovedByMemberId.has(member.id)
                ? 'Already eligible — retained in roster.'
                : 'Newly eligible student (will be added upon approval; zero emails sent automatically).',
              reasonCodes: importedReasons,
            });
          } else if (verdict === 'NEEDS_REVIEW') {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict: 'NEEDS_REVIEW',
              validationOutcome: 'MATCHED_ELIGIBLE',
              severity: 'WARNING',
              isBlocking: false,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: 'Held for manual T&P review (will NOT be marked eligible or invited automatically).',
              reasonCodes: importedReasons.length > 0 ? importedReasons : ['NEEDS_REVIEW'],
            });
          } else {
            stagedEntries.push({
              rowNumber: row.excelRowNumber,
              rawRollNumber: rawRoll,
              normalizedRollNumber: normRoll,
              seasonMembershipId: member.id,
              verdict: 'INELIGIBLE',
              validationOutcome: 'MATCHED_ELIGIBLE',
              severity: 'WARNING',
              isBlocking: false,
              uploadedFullName: uploadedName,
              uploadedBranch,
              message: 'Explicitly marked ineligible (stored internally only — never exported to recruiters or auto-emailed).',
              reasonCodes: importedReasons.length > 0 ? importedReasons : ['EXPLICIT_INELIGIBLE'],
            });
          }
        }

        // Omitted previously-approved students check (FULL_REPLACEMENT flags for review; INCREMENTAL retains)
        // Skip ALL explicitly listed members (ELIGIBLE, NEEDS_REVIEW, INELIGIBLE, or self-conflict) so explicit verdicts are never overwritten as omissions.
        let omittedFlaggedCount = 0;
        if (effectiveImportMode === 'FULL_REPLACEMENT') {
          let syntheticRowOffset = maxDataRowNo + 1;
          for (const [memberId] of currentlyApprovedByMemberId.entries()) {
            if (validEligibleMemberIds.has(memberId) || explicitlyListedMemberIds.has(memberId)) continue;
            const mem = memberById.get(memberId);
            if (!mem) continue;
            affectedMemberUserIds.add(mem.userId);
            const isSelfOmitted = mem.userId === auth.userId;
            if (isSelfOmitted) selfImpactDetected = true;
            omittedFlaggedCount += 1;
            stagedEntries.push({
              rowNumber: syntheticRowOffset++,
              rawRollNumber: mem.rollNumber,
              normalizedRollNumber: normalizeRollValue(mem.rollNumber),
              seasonMembershipId: mem.id,
              verdict: 'NEEDS_REVIEW',
              validationOutcome: isSelfOmitted ? 'SELF_CONFLICT_BLOCKED' : 'OMITTED_FROM_NEW_LIST',
              severity: isSelfOmitted ? 'BLOCKING_ERROR' : 'WARNING',
              isBlocking: isSelfOmitted,
              uploadedFullName: null,
              uploadedBranch: null,
              message: isSelfOmitted
                ? 'Your own previously eligible record is omitted from this replacement list. Ask another coordinator or administrator.'
                : 'Previously eligible student omitted from Full Replacement list. Flagged for review — NOT marked rejected.',
              reasonCodes: [isSelfOmitted ? 'SELF_ACTION_FORBIDDEN' : 'OMITTED_FLAGGED_FOR_REVIEW'],
            });
          }
        }

        // Compute exact diff counts
        let addedCount = 0;
        let retainedCount = 0;
        let explicitNeedsReviewCount = 0;
        let explicitIneligibleCount = 0;
        let blockingErrorCount = 0;
        let warningCount = 0;

        for (const e of stagedEntries) {
          if (e.isBlocking) blockingErrorCount += 1;
          else if (e.severity === 'WARNING') warningCount += 1;
          if (!e.isBlocking && e.validationOutcome === 'MATCHED_ELIGIBLE') {
            if (e.verdict === 'ELIGIBLE') {
              if (e.seasonMembershipId && currentlyApprovedByMemberId.has(e.seasonMembershipId)) {
                retainedCount += 1;
              } else {
                addedCount += 1;
              }
            } else if (e.verdict === 'NEEDS_REVIEW') explicitNeedsReviewCount += 1;
            else if (e.verdict === 'INELIGIBLE') explicitIneligibleCount += 1;
          }
        }

        const projectedApprovedRolls = new Set<string>(validEligibleRolls);
        if (effectiveImportMode === 'INCREMENTAL') {
          for (const [mid] of currentlyApprovedByMemberId.entries()) {
            const mem = memberById.get(mid);
            if (mem) projectedApprovedRolls.add(normalizeRollValue(mem.rollNumber));
          }
          // Explicit non-ELIGIBLE verdicts in INCREMENTAL mode remove that student from the approved set
          for (const e of stagedEntries) {
            if (
              !e.isBlocking &&
              e.validationOutcome === 'MATCHED_ELIGIBLE' &&
              e.verdict !== 'ELIGIBLE' &&
              e.normalizedRollNumber
            ) {
              projectedApprovedRolls.delete(e.normalizedRollNumber);
            }
          }
        }
        const sortedApprovedRolls = Array.from(projectedApprovedRolls).sort();
        const normalizedSetHash = sha256Hex(sortedApprovedRolls.join('|'));
        const payloadSha256 = sha256Hex(canonicalPayloadPairs.sort().join('|') || 'EMPTY');

        // A04: Persist exact baseline/retained/excluded/projected counts at stage time
        const baselineEligibleCount = currentlyApprovedByMemberId.size;
        const excludedFromApprovedCount = stagedEntries.filter(
          (e) =>
            !e.isBlocking &&
            e.validationOutcome === 'MATCHED_ELIGIBLE' &&
            e.verdict !== 'ELIGIBLE' &&
            e.seasonMembershipId !== null &&
            currentlyApprovedByMemberId.has(e.seasonMembershipId),
        ).length;
        const retainedUnlistedCount =
          effectiveImportMode === 'INCREMENTAL'
            ? Math.max(0, baselineEligibleCount - retainedCount - excludedFromApprovedCount)
            : 0;
        const projectedApprovedCount = sortedApprovedRolls.length;

        // A03: Per-member freshness & pre-existing hold checks (sync, offer, open corrections)
        // using the exact same clearance rule as confirmRun. Server-defaulted timestamps NEVER prove freshness.
        let staleAgainstMemberSyncCount = 0;
        let staleAgainstOfferCount = 0;
        let missingTimestampOnSyncedOrOfferCount = 0;
        let unresolvedHoldPreservedCount = 0;
        let unresolvedHoldClearableCount = 0;
        let openCorrMemberCount = 0;
        for (const e of stagedEntries) {
          if (!e.seasonMembershipId || e.validationOutcome !== 'MATCHED_ELIGIBLE') continue;
          const mem = memberById.get(e.seasonMembershipId);
          const off = offerStatsByMember.get(e.seasonMembershipId);
          const openCorrs = openCorrCountByMember.get(e.seasonMembershipId) ?? 0;
          const prevEntry = existingEntryByMemberId.get(e.seasonMembershipId);
          if (hasExplicitPreparedAt) {
            if (mem?.lastSyncedAt && asOf.getTime() < mem.lastSyncedAt.getTime()) {
              staleAgainstMemberSyncCount += 1;
            }
            if (off && asOf.getTime() < off.latestMs) {
              staleAgainstOfferCount += 1;
            }
          } else if (mem?.lastSyncedAt || off) {
            missingTimestampOnSyncedOrOfferCount += 1;
          }
          if (openCorrs > 0) openCorrMemberCount += 1;
          if (prevEntry?.staleSyncPending) {
            const clearable = canClearMemberHoldWithProvenance({
              hasExplicitPreparedAt,
              asOf,
              academicRegisterRev: effectiveAcademicRev,
              liveRegisterRevision: mem?.registerRevision ?? 0,
              liveLastSyncedAt: mem?.lastSyncedAt ?? null,
              liveLatestOfferMs: off?.latestMs ?? null,
              liveOpenCorrectionCount: openCorrs,
            });
            if (clearable) unresolvedHoldClearableCount += 1;
            else unresolvedHoldPreservedCount += 1;
          }
        }

        // Stale-source warnings (100% aligned with confirmRun hold-clearance decisions)
        const staleReasons: string[] = [];
        if (hasExplicitPreparedAt && latestRev && asOf.getTime() < latestRev.sourcePreparedAt.getTime()) {
          staleReasons.push(
            `Uploaded preparation timestamp (${asOf.toISOString()}) is older than active Roster Revision v${latestRev.revisionNo} (${latestRev.sourcePreparedAt.toISOString()}).`,
          );
        }
        if (effectiveAcademicRev !== null) {
          const maxLiveRegRev = seasonMembers.reduce(
            (mx, m) => Math.max(mx, m.registerRevision ?? 0),
            0,
          );
          if (effectiveAcademicRev < maxLiveRegRev) {
            staleReasons.push(
              `Uploaded academic register revision (${effectiveAcademicRev}) is older than the latest verified student record revision (${maxLiveRegRev}).`,
            );
          }
        }
        if (missingTimestampOnSyncedOrOfferCount > 0) {
          staleReasons.push(
            `No external preparation timestamp (preparedAtUtc) was provided for ${missingTimestampOnSyncedOrOfferCount} matched ${missingTimestampOnSyncedOrOfferCount === 1 ? 'student' : 'students'} with existing verified academic or offer records; server upload time cannot prove freshness.`,
          );
        }
        if (staleAgainstMemberSyncCount > 0) {
          staleReasons.push(
            `${staleAgainstMemberSyncCount} matched ${staleAgainstMemberSyncCount === 1 ? 'student has' : 'students have'} a newer verified academic update than this file's preparation timestamp.`,
          );
        }
        if (staleAgainstOfferCount > 0) {
          staleReasons.push(
            `${staleAgainstOfferCount} matched ${staleAgainstOfferCount === 1 ? 'student has' : 'students have'} a newer verified offer record than this file's preparation timestamp.`,
          );
        }
        if (unresolvedHoldPreservedCount > 0) {
          staleReasons.push(
            `${unresolvedHoldPreservedCount} matched ${unresolvedHoldPreservedCount === 1 ? 'student carries' : 'students carry'} an unresolved review hold that will stay active after approval because this upload lacks fresh verified provenance.`,
          );
        }
        if (unresolvedHoldClearableCount > 0) {
          staleReasons.push(
            `${unresolvedHoldClearableCount} matched ${unresolvedHoldClearableCount === 1 ? 'student carries' : 'students carry'} an unresolved review hold that will be cleared and audited by this revalidated upload.`,
          );
        }
        if (openCorrMemberCount > 0) {
          staleReasons.push(
            `${openCorrMemberCount} matched ${openCorrMemberCount === 1 ? 'student has' : 'students have'} an open individual correction request pending resolution.`,
          );
        }
        if (wbMeta.row_count && /^\d+$/.test(wbMeta.row_count)) {
          const declared = Number.parseInt(wbMeta.row_count, 10);
          if (declared !== parsedBook.dataRows.length) {
            staleReasons.push(
              `_HANDOFF_META declared row_count=${declared}, but worksheet contains ${parsedBook.dataRows.length} rows.`,
            );
          }
        }
        const staleWarning = staleReasons.length > 0;

        const isNoChanges =
          blockingErrorCount === 0 &&
          latestRev !== null &&
          normalizedSetHash === latestRev.normalizedSetHash &&
          omittedFlaggedCount === 0 &&
          explicitNeedsReviewCount === 0 &&
          explicitIneligibleCount === 0 &&
          addedCount === 0 &&
          unresolvedHoldPreservedCount === 0 &&
          unresolvedHoldClearableCount === 0;

        const status: HandoffRunStatus =
          blockingErrorCount > 0
            ? 'REJECTED_ERRORS'
            : isNoChanges
              ? 'NO_CHANGES_DETECTED'
              : 'STAGED_PREVIEW';

        const previewToken =
          status === 'STAGED_PREVIEW' ? crypto.randomBytes(24).toString('base64url') : null;
        const previewTokenSha256 = previewToken ? sha256Hex(previewToken) : null;
        const handoffRunCode = `HR-${ctx.season.code}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const errorSummary =
          blockingErrorCount > 0
            ? `${blockingErrorCount} blocking ${blockingErrorCount === 1 ? 'error' : 'errors'} must be resolved before approving this roster.`
            : selfImpactDetected
              ? 'Blocked because your own student record is affected.'
              : null;

        const [run] = await tx
          .insert(eligibilityHandoffRuns)
          .values({
            handoffRunCode,
            schemaVersion: '1.0',
            producer: effectiveProducer,
            seasonId: ctx.drive.seasonId,
            driveId: ctx.drive.id,
            driveRoleId: ctx.role.id,
            sourceRevision: effectiveSourceRev,
            academicRegisterRev: effectiveAcademicRev,
            policyRevision: effectivePolicyRev,
            asOf,
            hasExplicitPreparedAt,
            fileSha256,
            payloadSha256,
            status,
            previewTokenSha256,
            importMode: effectiveImportMode,
            sourceFilename: safeFilename,
            normalizedSetHash,
            expectedBaseRosterRev: ctx.role.activeRosterRevisionNo,
            totalRows: parsedBook.dataRows.length,
            validEligibleCount: validEligibleRolls.length,
            addedCount,
            retainedCount,
            omittedFlaggedCount,
            explicitNeedsReviewCount,
            explicitIneligibleCount,
            baselineEligibleCount,
            retainedUnlistedCount,
            excludedFromApprovedCount,
            projectedApprovedCount,
            importModeSource,
            staleReasons,
            errorSummary,
            blockingErrorCount,
            warningCount: warningCount + (staleWarning ? 1 : 0),
            staleWarning,
            stagedByUserId: auth.userId,
          })
          .returning();

        // Batch-insert staged entries (chunked for large 10,000-row cohorts!)
        const CHUNK_SIZE = 500;
        for (let i = 0; i < stagedEntries.length; i += CHUNK_SIZE) {
          const chunk = stagedEntries.slice(i, i + CHUNK_SIZE);
          await tx.insert(eligibilityHandoffEntries).values(
            chunk.map((e) => {
              const mem = e.seasonMembershipId ? memberById.get(e.seasonMembershipId) : undefined;
              const off = e.seasonMembershipId ? offerStatsByMember.get(e.seasonMembershipId) : undefined;
              const openCorrs = e.seasonMembershipId ? (openCorrCountByMember.get(e.seasonMembershipId) ?? 0) : 0;
              const prevEntry = e.seasonMembershipId ? existingEntryByMemberId.get(e.seasonMembershipId) : undefined;
              const snapshot = mem
                ? {
                    registerRevision: mem.registerRevision ?? 0,
                    lastSyncedAt: mem.lastSyncedAt ? mem.lastSyncedAt.toISOString() : null,
                    offerCount: off?.count ?? 0,
                    latestOfferUpdatedAt: off?.latestIso ?? null,
                    openCorrectionCount: openCorrs,
                    staleSyncPending: prevEntry?.staleSyncPending ?? false,
                  }
                : null;
              return {
                handoffRunId: run!.id,
                rowNumber: e.rowNumber,
                rawRollNumber: e.rawRollNumber,
                normalizedRollNumber: e.normalizedRollNumber,
                seasonMembershipId: e.seasonMembershipId,
                verdict: e.verdict,
                validationOutcome: e.validationOutcome,
                severity: e.severity,
                isBlocking: e.isBlocking,
                uploadedFullName: e.uploadedFullName,
                uploadedBranch: e.uploadedBranch,
                message: e.message,
                reasonCodes: e.reasonCodes,
                sourceSnapshotJson: snapshot,
              };
            }),
          );
        }

        await tx.insert(auditEvents).values({
          seasonId: ctx.drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: ctx.drive.id,
          entityType: 'eligibility_handoff_run',
          entityId: run!.id,
          action: selfImpactDetected
            ? 'ELIGIBILITY_STAGE_SELF_IMPACT_BLOCKED'
            : blockingErrorCount > 0
              ? 'ELIGIBILITY_STAGE_REJECTED_ERRORS'
              : isNoChanges
                ? 'ELIGIBILITY_STAGE_NO_CHANGES'
                : 'ELIGIBILITY_STAGED_PREVIEW',
          reason: `Staged ${safeFilename} (${effectiveImportMode}, rev=${effectiveSourceRev}).`,
          metadataRedacted: {
            handoff_run_code: handoffRunCode,
            producer: effectiveProducer,
            import_mode: effectiveImportMode,
            total_rows: parsedBook.dataRows.length,
            valid_eligible: validEligibleRolls.length,
            added_count: addedCount,
            retained_count: retainedCount,
            omitted_flagged_count: omittedFlaggedCount,
            blocking_error_count: blockingErrorCount,
            stale_warning: staleWarning,
            has_explicit_prepared_at: hasExplicitPreparedAt,
            affected_count: affectedMemberUserIds.size,
          },
          requestId,
          occurredAt: now,
        });

        return this.buildRunPreviewInTx(tx, auth, ctx, run!.id, 'all', '', 1, 50, previewToken);
      }),
    );
  }

  private async buildRunPreviewInTx(
    tx: Tx,
    auth: RequestAuthContext,
    ctx: RoleAccessContext,
    runId: string,
    filter: PreviewFilter,
    search: string,
    page: number,
    pageSize: number,
    freshPreviewToken: string | null = null,
  ): Promise<EligibilityRunPreviewView> {
    const [run] = await tx
      .select()
      .from(eligibilityHandoffRuns)
      .where(
        and(
          eq(eligibilityHandoffRuns.id, runId),
          eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id),
        ),
      );
    if (!run) {
      throw new AccessError(
        HttpStatus.NOT_FOUND,
        'HANDOFF_RUN_NOT_FOUND',
        'Staged eligibility import run not found.',
      );
    }

    const userIds = new Set<string>([run.stagedByUserId]);
    if (run.approvedByUserId) userIds.add(run.approvedByUserId);
    const [uRows, rawEntries, approvedMembers] = await Promise.all([
      tx
        .select({
          id: users.id,
          fullName: users.fullName,
          canonicalCode: users.canonicalCode,
        })
        .from(users)
        .where(inArray(users.id, Array.from(userIds))),
      tx
        .select({
          entry: eligibilityHandoffEntries,
          matchedFullName: users.fullName,
          matchedBranch: seasonMemberships.programmeBranch,
        })
        .from(eligibilityHandoffEntries)
        .leftJoin(
          seasonMemberships,
          eq(seasonMemberships.id, eligibilityHandoffEntries.seasonMembershipId),
        )
        .leftJoin(users, eq(users.id, seasonMemberships.userId))
        .where(eq(eligibilityHandoffEntries.handoffRunId, run.id)),
      tx
        .select({ seasonMembershipId: rosterEntries.seasonMembershipId })
        .from(rosterEntries)
        .where(
          and(
            eq(rosterEntries.driveRoleId, ctx.role.id),
            eq(rosterEntries.status, 'ELIGIBLE_APPROVED'),
          ),
        ),
    ]);
    const userById = new Map(uRows.map((u) => [u.id, u]));
    const approvedSet = new Set(approvedMembers.map((a) => a.seasonMembershipId));

    let selfConflictBlocked = false;
    const mapped: EligibilityRunEntryView[] = rawEntries.map((r) => {
      if (r.entry.validationOutcome === 'SELF_CONFLICT_BLOCKED') {
        selfConflictBlocked = true;
      }
      const alreadyApproved = Boolean(
        r.entry.seasonMembershipId && approvedSet.has(r.entry.seasonMembershipId),
      );
      return {
        id: r.entry.id,
        rowNumber: r.entry.rowNumber,
        rawRollNumber: r.entry.rawRollNumber,
        normalizedRollNumber: r.entry.normalizedRollNumber,
        uploadedFullName: r.entry.uploadedFullName,
        uploadedBranch: r.entry.uploadedBranch,
        matchedFullName: r.matchedFullName ?? null,
        matchedBranch: r.matchedBranch ?? null,
        verdict: r.entry.verdict as HandoffVerdict,
        validationOutcome: r.entry.validationOutcome as EligibilityValidationOutcome,
        severity: r.entry.severity as EligibilityValidationSeverity,
        isBlocking: r.entry.isBlocking,
        reasonCodes: r.entry.reasonCodes ?? [],
        message: r.entry.message,
        diffBucket: diffBucketFor(
          r.entry.validationOutcome as EligibilityValidationOutcome,
          r.entry.verdict as HandoffVerdict,
          r.entry.isBlocking,
          alreadyApproved,
        ),
      };
    });

    const q = search.trim().toLowerCase();
    const filtered = mapped.filter((e) => {
      if (filter === 'errors' && !e.isBlocking) return false;
      if (filter === 'warnings' && (e.isBlocking || e.severity !== 'WARNING')) return false;
      if (filter === 'added' && e.diffBucket !== 'ADDED') return false;
      if (filter === 'retained' && e.diffBucket !== 'RETAINED') return false;
      if (filter === 'omitted' && e.diffBucket !== 'OMITTED') return false;
      if (filter === 'needs_review' && e.diffBucket !== 'NEEDS_REVIEW') return false;
      if (filter === 'ineligible' && e.diffBucket !== 'INELIGIBLE') return false;
      if (filter === 'eligible' && (e.isBlocking || e.verdict !== 'ELIGIBLE')) return false;
      if (q) {
        return (
          e.rawRollNumber.toLowerCase().includes(q) ||
          e.normalizedRollNumber.toLowerCase().includes(q) ||
          (e.uploadedFullName ?? '').toLowerCase().includes(q) ||
          (e.matchedFullName ?? '').toLowerCase().includes(q) ||
          e.message.toLowerCase().includes(q)
        );
      }
      return true;
    });
    filtered.sort((a, b) => {
      // Surface blocking errors first, then warnings, then row order
      const rank = (x: EligibilityRunEntryView) =>
        x.isBlocking ? 0 : x.severity === 'WARNING' ? 1 : 2;
      const d = rank(a) - rank(b);
      return d !== 0 ? d : a.rowNumber - b.rowNumber;
    });

    const roleInputDrift =
      run.status === 'STAGED_PREVIEW' &&
      (await this.hasMaterialRoleInputDrift(tx, ctx.role.id, run.createdAt));
    const isStaleRelativeToCurrentRoster =
      run.status === 'STAGED_PREVIEW' &&
      (run.expectedBaseRosterRev !== ctx.role.activeRosterRevisionNo || roleInputDrift);
    const approveBlockers: string[] = [];
    if (run.status !== 'STAGED_PREVIEW') {
      approveBlockers.push(`Run status is ${run.status}.`);
    }
    if (run.blockingErrorCount > 0) {
      approveBlockers.push(`Resolve ${run.blockingErrorCount} blocking row error(s) and re-upload.`);
    }
    if (selfConflictBlocked) {
      approveBlockers.push('Self-impact detected — another authorized coordinator must review this import.');
    }
    if (run.expectedBaseRosterRev !== ctx.role.activeRosterRevisionNo && run.status === 'STAGED_PREVIEW') {
      approveBlockers.push(
        `Roster changed since preview (previewed v${run.expectedBaseRosterRev}, current v${ctx.role.activeRosterRevisionNo}). Re-upload to generate a fresh preview.`,
      );
    }
    if (roleInputDrift) {
      approveBlockers.push(
        'Role eligibility criteria, job type, or compensation changed after this preview was created. Re-upload to generate a fresh preview.',
      );
    }

    const runRevRows =
      run.status === 'APPROVED'
        ? await tx
            .select({ approvedCount: rosterRevisions.approvedCount })
            .from(rosterRevisions)
            .where(eq(rosterRevisions.sourceHandoffRunId, run.id))
            .limit(1)
        : [];
    const liveExcludedFromApproved = rawEntries.filter(
      (r) =>
        !r.entry.isBlocking &&
        r.entry.validationOutcome === 'MATCHED_ELIGIBLE' &&
        r.entry.verdict !== 'ELIGIBLE' &&
        r.entry.seasonMembershipId !== null &&
        approvedSet.has(r.entry.seasonMembershipId),
    ).length;
    const isApprovedHistory = run.status === 'APPROVED';
    const explicitlyExcludedFromApprovedCount = isApprovedHistory
      ? run.excludedFromApprovedCount
      : liveExcludedFromApproved;
    const retainedUnlistedCount = isApprovedHistory
      ? run.retainedUnlistedCount
      : (run.importMode === 'INCREMENTAL'
          ? Math.max(0, approvedSet.size - run.retainedCount - liveExcludedFromApproved)
          : 0);
    const projectedOverride = isApprovedHistory
      ? (runRevRows[0]?.approvedCount ?? run.projectedApprovedCount)
      : (run.importMode === 'INCREMENTAL'
          ? Math.max(0, approvedSet.size + run.addedCount - liveExcludedFromApproved)
          : run.validEligibleCount);

    const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
    return {
      run: this.mapRunSummary(
        run,
        userById,
        freshPreviewToken && auth.userId === run.stagedByUserId ? freshPreviewToken : null,
        {
          currentlyEligibleCount: isApprovedHistory
            ? run.baselineEligibleCount
            : approvedSet.size,
          retainedUnlistedCount,
          explicitlyExcludedFromApprovedCount,
          projectedApprovedCountOverride: projectedOverride,
        },
      ),
      currentRosterRevisionNo: ctx.role.activeRosterRevisionNo,
      isStaleRelativeToCurrentRoster,
      canApprove: ctx.canManage && approveBlockers.length === 0,
      approveBlockers,
      selfConflictBlocked,
      totalMatchingEntries: filtered.length,
      page,
      pageSize,
      entries: slice,
    };
  }

  async getRunPreview(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawRunId: string,
    query: Record<string, unknown>,
    requestId?: string,
  ): Promise<EligibilityRunPreviewView> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const runId = parseUuid(rawRunId, 'INVALID_RUN_ID', 'Invalid handoff run identifier.');
    const filterParsed = PreviewFilterSchema.safeParse(query.filter ?? 'all');
    const filter: PreviewFilter = filterParsed.success ? filterParsed.data : 'all';
    const search = typeof query.search === 'string' ? query.search : '';
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(10, Number.parseInt(String(query.pageSize ?? '50'), 10) || 50),
    );

    const { db } = this.requireDb();
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        return this.buildRunPreviewInTx(tx, auth, ctx, runId, filter, search, page, pageSize);
      }),
    );
  }

  async downloadValidationReport(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawRunId: string,
    requestId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const runId = parseUuid(rawRunId, 'INVALID_RUN_ID', 'Invalid handoff run identifier.');
    const { db } = this.requireDb();

    // A16: Stream ALL stored handoff entries via bounded DB chunks with zero truncation cap.
    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        const [run] = await tx
          .select()
          .from(eligibilityHandoffRuns)
          .where(
            and(
              eq(eligibilityHandoffRuns.id, runId),
              eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id),
            ),
          );
        if (!run) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'HANDOFF_RUN_NOT_FOUND',
            'Staged eligibility import run not found.',
          );
        }
        const [approvedMembers, totalRes] = await Promise.all([
          tx
            .select({ seasonMembershipId: rosterEntries.seasonMembershipId })
            .from(rosterEntries)
            .where(
              and(
                eq(rosterEntries.driveRoleId, ctx.role.id),
                eq(rosterEntries.status, 'ELIGIBLE_APPROVED'),
              ),
            ),
          tx.execute<{ cnt: string }>(sql`
            SELECT COUNT(*)::text AS cnt
            FROM "app"."eligibility_handoff_entries"
            WHERE "handoff_run_id" = ${run.id}
          `),
        ]);
        const approvedSet = new Set(approvedMembers.map((a) => a.seasonMembershipId));
        const totalExpectedRows = Number(totalRes.rows[0]?.cnt ?? '0');

        const allEntries: EligibilityRunEntryView[] = [];
        const REPORT_CHUNK = 500;
        let lastRowNumber = 0;
        while (true) {
          const chunk = await tx
            .select({
              entry: eligibilityHandoffEntries,
              matchedFullName: users.fullName,
              matchedBranch: seasonMemberships.programmeBranch,
            })
            .from(eligibilityHandoffEntries)
            .leftJoin(
              seasonMemberships,
              eq(seasonMemberships.id, eligibilityHandoffEntries.seasonMembershipId),
            )
            .leftJoin(users, eq(users.id, seasonMemberships.userId))
            .where(
              and(
                eq(eligibilityHandoffEntries.handoffRunId, run.id),
                sql`${eligibilityHandoffEntries.rowNumber} > ${lastRowNumber}`,
              ),
            )
            .orderBy(eligibilityHandoffEntries.rowNumber)
            .limit(REPORT_CHUNK);
          if (chunk.length === 0) break;
          for (const r of chunk) {
            lastRowNumber = r.entry.rowNumber;
            const alreadyApproved = Boolean(
              r.entry.seasonMembershipId && approvedSet.has(r.entry.seasonMembershipId),
            );
            allEntries.push({
              id: r.entry.id,
              rowNumber: r.entry.rowNumber,
              rawRollNumber: r.entry.rawRollNumber,
              normalizedRollNumber: r.entry.normalizedRollNumber,
              uploadedFullName: r.entry.uploadedFullName,
              uploadedBranch: r.entry.uploadedBranch,
              matchedFullName: r.matchedFullName ?? null,
              matchedBranch: r.matchedBranch ?? null,
              verdict: r.entry.verdict as HandoffVerdict,
              validationOutcome: r.entry.validationOutcome as EligibilityValidationOutcome,
              severity: r.entry.severity as EligibilityValidationSeverity,
              isBlocking: r.entry.isBlocking,
              reasonCodes: r.entry.reasonCodes ?? [],
              message: r.entry.message,
              diffBucket: diffBucketFor(
                r.entry.validationOutcome as EligibilityValidationOutcome,
                r.entry.verdict as HandoffVerdict,
                r.entry.isBlocking,
                alreadyApproved,
              ),
            });
          }
          if (chunk.length < REPORT_CHUNK) break;
        }
        allEntries.sort((a, b) => {
          const rank = (x: EligibilityRunEntryView) =>
            x.isBlocking ? 0 : x.severity === 'WARNING' ? 1 : 2;
          return rank(a) - rank(b) || a.rowNumber - b.rowNumber;
        });

        const buffer = await buildValidationReportXlsx({
          handoffRunCode: run.handoffRunCode,
          roleTitle: ctx.role.title,
          sourceRevision: run.sourceRevision,
          entries: allEntries,
          totalExpectedRows,
        });
        return {
          buffer,
          filename: `Validation-Report-${run.handoffRunCode}.xlsx`,
        };
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Atomic Roster Finalization (PM-05 + PM-07 + Zero Auto-Notifications)     */
  /* ------------------------------------------------------------------------ */

  async confirmRun(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawRunId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{
    workspace: RoleEligibilityWorkspaceView;
    revisionNo: number;
    idempotentReplay: boolean;
  }> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const runId = parseUuid(rawRunId, 'INVALID_RUN_ID', 'Invalid handoff run identifier.');
    const parsed = ConfirmEligibilityRunRequestSchema.safeParse(rawBody);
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
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        if (ctx.drive.status === 'CANCELLED' || ctx.role.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_CANCELLED',
            'Cannot finalize eligibility on a cancelled drive or role.',
          );
        }

        const [run] = await tx
          .select()
          .from(eligibilityHandoffRuns)
          .where(
            and(
              eq(eligibilityHandoffRuns.id, runId),
              eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id),
              eq(eligibilityHandoffRuns.seasonId, ctx.drive.seasonId),
              eq(eligibilityHandoffRuns.driveId, ctx.drive.id),
            ),
          )
          .for('update');
        if (!run) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'HANDOFF_RUN_NOT_FOUND',
            'Staged eligibility import run not found for this drive role.',
          );
        }

        // Verify preview token & file digest bound to this exact staged run
        const suppliedTokenHash = sha256Hex(input.previewToken);
        const storedTokenHash = run.previewTokenSha256 ?? '';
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
            'Preview confirmation token does not match this staged import.',
          );
        }
        if (run.fileSha256 && run.fileSha256.toLowerCase() !== input.fileSha256.toLowerCase()) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'FILE_DIGEST_MISMATCH',
            'File digest does not match the staged import.',
          );
        }

        // Safe idempotent replay when already approved with matching token & file digest
        if (run.status === 'APPROVED') {
          const [existingRev] = await tx
            .select({ revisionNo: rosterRevisions.revisionNo })
            .from(rosterRevisions)
            .where(eq(rosterRevisions.sourceHandoffRunId, run.id))
            .limit(1);
          const ws = await this.getWorkspaceReadWithCtx(tx, ctx);
          return {
            workspace: ws,
            revisionNo: existingRev?.revisionNo ?? ctx.role.activeRosterRevisionNo,
            idempotentReplay: true,
          };
        }

        if (run.status !== 'STAGED_PREVIEW') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'RUN_NOT_APPROVABLE',
            `Cannot approve run in status ${run.status}.`,
          );
        }
        if (
          ctx.role.activeRosterRevisionNo !== input.expectedRosterRevisionNo ||
          run.expectedBaseRosterRev !== ctx.role.activeRosterRevisionNo
        ) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_PREVIEW',
            `The active roster moved to revision v${ctx.role.activeRosterRevisionNo} after this preview was created. Upload again to preview fresh differences.`,
          );
        }
        if (await this.hasMaterialRoleInputDrift(tx, ctx.role.id, run.createdAt)) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_ROLE_CRITERIA_DRIFT',
            'Role eligibility criteria, job type, or compensation changed after this preview was created. Re-upload to generate a fresh preview.',
          );
        }

        if (run.staleWarning && !input.allowStaleOverride) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_SOURCE_ACK_REQUIRED',
            'This import carries a stale-source warning. Confirm the override and provide a reason to proceed.',
          );
        }
        if (run.blockingErrorCount > 0) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'BLOCKING_ERRORS_PRESENT',
            'Cannot approve a staged import containing blocking validation errors.',
          );
        }

        const entries = await tx
          .select()
          .from(eligibilityHandoffEntries)
          .where(eq(eligibilityHandoffEntries.handoffRunId, run.id));

        if (entries.some((e) => e.isBlocking || e.validationOutcome === 'SELF_CONFLICT_BLOCKED')) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'BLOCKING_ERRORS_PRESENT',
            'Cannot finalize a roster containing blocking or self-impact rows.',
          );
        }

        // Re-verify anti-self-impact on full affected union (included + excluded + omitted!)
        const affectedMemberIds = entries
          .map((e) => e.seasonMembershipId)
          .filter((id): id is string => Boolean(id));
        if (affectedMemberIds.length > 0) {
          const memberRows = await tx
            .select({
              id: seasonMemberships.id,
              userId: seasonMemberships.userId,
              rollNumber: seasonMemberships.rollNumber,
              registrationStatus: seasonMemberships.registrationStatus,
            })
            .from(seasonMemberships)
            .where(inArray(seasonMemberships.id, affectedMemberIds));

          if (memberRows.some((m) => m.userId === auth.userId)) {
            throw new DenialWithAuditError(
              new AccessError(
                HttpStatus.FORBIDDEN,
                'SELF_ACTION_FORBIDDEN',
                'You cannot approve or modify your own eligibility record.',
              ),
              {
                seasonId: ctx.drive.seasonId,
                actorUserId: auth.userId,
                actingRoleContext: auth.activeRoleContext,
                effectiveDriveId: ctx.drive.id,
                targetStudentUserId: auth.userId,
                entityType: 'eligibility_handoff_run',
                entityId: run.id,
                action: 'ELIGIBILITY_SELF_APPROVE_DENIED',
                reason: 'Blocked self-impact during roster revision confirmation.',
                requestId,
              },
            );
          }

          // Re-check VERIFIED_ACTIVE status + mandatory post-stage register/offer drift (cannot be bypassed by allowStaleOverride!)
          const memById = new Map(memberRows.map((m) => [m.id, m]));
          for (const e of entries) {
            if (
              e.validationOutcome === 'MATCHED_ELIGIBLE' &&
              e.verdict === 'ELIGIBLE' &&
              e.seasonMembershipId
            ) {
              const live = memById.get(e.seasonMembershipId);
              if (!live || live.registrationStatus !== 'VERIFIED_ACTIVE') {
                throw new AccessError(
                  HttpStatus.CONFLICT,
                  'REGISTRATION_STATE_CHANGED',
                  `Student ${e.normalizedRollNumber} is no longer verified active. Re-upload to refresh validation.`,
                );
              }
            }
          }

          // A08: Lock affected season_memberships (sorted UUIDs) FOR SHARE before checking
          // authoritative profile/offer/correction drift, under the outer placement_seasons FOR UPDATE lock.
          const sortedAffectedMemberIds = Array.from(new Set(affectedMemberIds)).sort();
          await tx
            .select({ id: seasonMemberships.id })
            .from(seasonMemberships)
            .where(inArray(seasonMemberships.id, sortedAffectedMemberIds))
            .orderBy(seasonMemberships.id)
            .for('share');

          const [profRowsLive, offerRowsLive, corrRowsLive] = await Promise.all([
            tx
              .select({
                seasonMembershipId: studentProfiles.seasonMembershipId,
                registerRevision: studentProfiles.registerRevision,
                lastSyncedAt: studentProfiles.lastSyncedAt,
              })
              .from(studentProfiles)
              .where(inArray(studentProfiles.seasonMembershipId, sortedAffectedMemberIds)),
            tx
              .select({
                seasonMembershipId: verifiedOffers.seasonMembershipId,
                updatedAt: verifiedOffers.updatedAt,
              })
              .from(verifiedOffers)
              .where(
                and(
                  eq(verifiedOffers.seasonId, ctx.drive.seasonId),
                  inArray(verifiedOffers.seasonMembershipId, sortedAffectedMemberIds),
                ),
              ),
            tx
              .select({
                seasonMembershipId: academicCorrectionRequests.seasonMembershipId,
              })
              .from(academicCorrectionRequests)
              .where(
                and(
                  eq(academicCorrectionRequests.seasonId, ctx.drive.seasonId),
                  inArray(academicCorrectionRequests.seasonMembershipId, sortedAffectedMemberIds),
                  inArray(academicCorrectionRequests.status, [
                    'SUBMITTED',
                    'APPROVED_PENDING_REGISTER_SYNC',
                  ]),
                ),
              ),
          ]);
          const liveProfByMember = new Map(profRowsLive.map((p) => [p.seasonMembershipId, p]));
          const liveOffersByMember = new Map<string, { count: number; latestMs: number }>();
          for (const o of offerRowsLive) {
            const ms = o.updatedAt.getTime();
            const cur = liveOffersByMember.get(o.seasonMembershipId);
            if (!cur) liveOffersByMember.set(o.seasonMembershipId, { count: 1, latestMs: ms });
            else {
              cur.count += 1;
              if (ms > cur.latestMs) cur.latestMs = ms;
            }
          }
          const liveOpenCorrByMember = new Map<string, number>();
          for (const c of corrRowsLive) {
            liveOpenCorrByMember.set(c.seasonMembershipId, (liveOpenCorrByMember.get(c.seasonMembershipId) ?? 0) + 1);
          }

          let hasRegisterDrift = false;
          let hasOfferDrift = false;
          for (const e of entries) {
            if (!e.seasonMembershipId) continue;
            const liveProf = liveProfByMember.get(e.seasonMembershipId);
            const liveOff = liveOffersByMember.get(e.seasonMembershipId);
            const snap = (e.sourceSnapshotJson as {
              registerRevision?: number;
              lastSyncedAt?: string | null;
              offerCount?: number;
              latestOfferUpdatedAt?: string | null;
            } | null) ?? null;

            if (snap) {
              if ((liveProf?.registerRevision ?? 0) !== (snap.registerRevision ?? 0)) {
                hasRegisterDrift = true;
              }
              const liveSyncedMs = liveProf?.lastSyncedAt ? liveProf.lastSyncedAt.getTime() : null;
              const snapSyncedMs = snap.lastSyncedAt ? new Date(snap.lastSyncedAt).getTime() : null;
              if (liveSyncedMs !== snapSyncedMs) {
                hasRegisterDrift = true;
              }
              if ((liveOff?.count ?? 0) !== (snap.offerCount ?? 0)) {
                hasOfferDrift = true;
              }
              const snapOffMs = snap.latestOfferUpdatedAt ? new Date(snap.latestOfferUpdatedAt).getTime() : null;
              if ((liveOff?.latestMs ?? null) !== snapOffMs) {
                hasOfferDrift = true;
              }
            } else {
              if (liveProf?.lastSyncedAt && liveProf.lastSyncedAt.getTime() > run.createdAt.getTime()) {
                hasRegisterDrift = true;
              }
              if (!run.staleWarning && run.academicRegisterRev !== null && (liveProf?.registerRevision ?? 0) > run.academicRegisterRev) {
                hasRegisterDrift = true;
              }
              if (liveOff && liveOff.latestMs > run.createdAt.getTime()) {
                hasOfferDrift = true;
              }
            }
          }
          if (hasRegisterDrift) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_REGISTER_DRIFT',
              'Academic records for one or more students changed after this preview was created. Re-upload to generate a fresh preview.',
            );
          }
          if (hasOfferDrift) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_OFFER_DRIFT',
              'Verified offer records for one or more students changed after this preview was created. Re-upload to generate a fresh preview.',
            );
          }

          const existingEntries = await tx
            .select()
            .from(rosterEntries)
            .where(eq(rosterEntries.driveRoleId, ctx.role.id));
          const existingByMemberId = new Map(
            existingEntries.map((e) => [e.seasonMembershipId, e]),
          );

          // A17: Bulk load existing approved member roll numbers in one query (no N+1 loop!)
          const finalApprovedMap = new Map<string, string>();
          if (run.importMode === 'INCREMENTAL') {
            const existingApprovedIds = existingEntries
              .filter((ex) => ex.status === 'ELIGIBLE_APPROVED')
              .map((ex) => ex.seasonMembershipId);
            if (existingApprovedIds.length > 0) {
              const exMems = await tx
                .select({
                  id: seasonMemberships.id,
                  rollNumber: seasonMemberships.rollNumber,
                })
                .from(seasonMemberships)
                .where(inArray(seasonMemberships.id, existingApprovedIds));
              for (const mem of exMems) {
                finalApprovedMap.set(mem.id, normalizeRollValue(mem.rollNumber));
              }
            }
          }
          for (const e of entries) {
            if (e.validationOutcome === 'MATCHED_ELIGIBLE' && e.seasonMembershipId) {
              if (e.verdict === 'ELIGIBLE') {
                finalApprovedMap.set(e.seasonMembershipId, normalizeRollValue(e.normalizedRollNumber));
              } else {
                finalApprovedMap.delete(e.seasonMembershipId);
              }
            }
          }

          const sortedApproved = Array.from(finalApprovedMap.entries()).sort((a, b) =>
            a[1].localeCompare(b[1]),
          );
          const normalizedSetHash = sha256Hex(sortedApproved.map((p) => p[1]).join('|'));
          const nextRevNo = ctx.role.activeRosterRevisionNo + 1;
          const now = await this.getDbClock(tx);

          // 1. Insert unfinalized roster_revision header (deferred trigger asserts finalized + exact count at commit)
          const [newRev] = await tx
            .insert(rosterRevisions)
            .values({
              seasonId: ctx.drive.seasonId,
              driveRoleId: ctx.role.id,
              revisionNo: nextRevNo,
              sourceHandoffRunId: run.id,
              sourceRevision: run.sourceRevision,
              sourcePreparedAt: run.asOf,
              academicRegisterRevAtApproval: run.academicRegisterRev,
              normalizedSetHash,
              approvedCount: sortedApproved.length,
              addedCount: run.addedCount,
              omittedFlaggedCount: run.omittedFlaggedCount,
              isFinalized: false,
              approvedByUserId: auth.userId,
              approvedAt: now,
            })
            .returning();

          // 2. Insert immutable roster_revision_members (chunked)
          const CHUNK = 500;
          for (let i = 0; i < sortedApproved.length; i += CHUNK) {
            const batch = sortedApproved.slice(i, i + CHUNK);
            await tx.insert(rosterRevisionMembers).values(
              batch.map(([seasonMembershipId, rollNumberSnapshot]) => ({
                rosterRevisionId: newRev!.id,
                seasonId: ctx.drive.seasonId,
                driveRoleId: ctx.role.id,
                seasonMembershipId,
                rollNumberSnapshot,
              })),
            );
          }

          // 3. Flip one-way finalization lock (false -> true)
          await tx
            .update(rosterRevisions)
            .set({ isFinalized: true })
            .where(eq(rosterRevisions.id, newRev!.id));

          // A03: NEVER silently wipe unresolved review holds unless explicit verified freshness evidence
          // proves the uploaded source reflects the newer academic/offer/correction state.
          const canClearMemberHold = (memberId: string): boolean => {
            const liveProf = liveProfByMember.get(memberId);
            const liveOff = liveOffersByMember.get(memberId);
            const liveOpenCorrs = liveOpenCorrByMember.get(memberId) ?? 0;
            return canClearMemberHoldWithProvenance({
              hasExplicitPreparedAt: run.hasExplicitPreparedAt,
              asOf: run.asOf,
              academicRegisterRev: run.academicRegisterRev,
              liveRegisterRevision: liveProf?.registerRevision ?? 0,
              liveLastSyncedAt: liveProf?.lastSyncedAt ?? null,
              liveLatestOfferMs: liveOff?.latestMs ?? null,
              liveOpenCorrectionCount: liveOpenCorrs,
            });
          };

          const upsertStatus = async (
            seasonMembershipId: string,
            newStatus: RosterEntryStatus,
            actionLabel: string,
            reason: string,
            flagReason: string | null = null,
            staleSyncPending = false,
            staleReasonTypes: string[] = [],
            isExplicitEntry = false,
          ) => {
            const prev = existingByMemberId.get(seasonMembershipId);
            if (prev) {
              let effectiveFlagReason = flagReason;
              let effectiveStale = staleSyncPending;
              let effectiveReasonTypes = staleReasonTypes;
              let preservedHold = false;
              let clearedHold = false;

              if (prev.staleSyncPending && !staleSyncPending) {
                if (isExplicitEntry && canClearMemberHold(seasonMembershipId)) {
                  clearedHold = true;
                  effectiveStale = false;
                  effectiveFlagReason = null;
                  effectiveReasonTypes = [];
                } else {
                  preservedHold = true;
                  effectiveStale = true;
                  effectiveFlagReason = prev.flagReason;
                  effectiveReasonTypes =
                    prev.staleReasonTypes && prev.staleReasonTypes.length > 0
                      ? prev.staleReasonTypes
                      : ['ACADEMIC_SYNC'];
                }
              } else if (staleSyncPending && prev.staleSyncPending) {
                effectiveReasonTypes = Array.from(
                  new Set([...(prev.staleReasonTypes ?? []), ...staleReasonTypes]),
                );
              }

              const changed =
                prev.status !== newStatus ||
                (newStatus === 'ELIGIBLE_APPROVED' && prev.latestRosterRevisionId !== newRev!.id) ||
                prev.flagReason !== effectiveFlagReason ||
                prev.staleSyncPending !== effectiveStale;
              if (!changed && !preservedHold) return;

              await tx
                .update(rosterEntries)
                .set({
                  status: newStatus,
                  latestRosterRevisionId:
                    newStatus === 'ELIGIBLE_APPROVED' ? newRev!.id : prev.latestRosterRevisionId,
                  sourceRegisterRev:
                    clearedHold || !preservedHold
                      ? (run.academicRegisterRev ?? prev.sourceRegisterRev)
                      : prev.sourceRegisterRev,
                  flagReason: effectiveFlagReason,
                  staleSyncPending: effectiveStale,
                  staleReasonTypes: effectiveReasonTypes,
                  version: prev.version + 1,
                  updatedAt: now,
                })
                .where(eq(rosterEntries.id, prev.id));

              if (clearedHold) {
                await tx.insert(eligibilityReviewEvents).values({
                  rosterEntryId: prev.id,
                  driveRoleId: ctx.role.id,
                  seasonMembershipId,
                  previousStatus: prev.status,
                  newStatus,
                  action: 'STALE_HOLD_CLEARED_BY_REVALIDATED_IMPORT',
                  actorUserId: auth.userId,
                  actingRoleContext: auth.activeRoleContext,
                  reason: `Hold cleared using ${run.handoffRunCode} (${run.sourceRevision}, reg rev=${run.academicRegisterRev ?? 'n/a'}, prepared=${run.asOf.toISOString()}).`,
                  sourceRevision: run.sourceRevision,
                  createdAt: now,
                });
              } else if (preservedHold) {
                await tx.insert(eligibilityReviewEvents).values({
                  rosterEntryId: prev.id,
                  driveRoleId: ctx.role.id,
                  seasonMembershipId,
                  previousStatus: prev.status,
                  newStatus,
                  action: 'HOLD_PRESERVED_UNVERIFIED_SOURCE',
                  actorUserId: auth.userId,
                  actingRoleContext: auth.activeRoleContext,
                  reason: run.hasExplicitPreparedAt
                    ? `Unresolved review hold preserved during ${run.handoffRunCode}: uploaded source lacked verified provenance newer than current academic/offer state.`
                    : `Unresolved review hold preserved during ${run.handoffRunCode}: no explicit preparation timestamp was provided (server upload time cannot verify freshness).`,
                  sourceRevision: run.sourceRevision,
                  createdAt: now,
                });
              } else if (prev.status !== newStatus) {
                await tx.insert(eligibilityReviewEvents).values({
                  rosterEntryId: prev.id,
                  driveRoleId: ctx.role.id,
                  seasonMembershipId,
                  previousStatus: prev.status,
                  newStatus,
                  action: actionLabel,
                  actorUserId: auth.userId,
                  actingRoleContext: auth.activeRoleContext,
                  reason,
                  sourceRevision: run.sourceRevision,
                  createdAt: now,
                });
              }
            } else {
              const [created] = await tx
                .insert(rosterEntries)
                .values({
                  seasonId: ctx.drive.seasonId,
                  driveRoleId: ctx.role.id,
                  seasonMembershipId,
                  status: newStatus,
                  latestRosterRevisionId: newStatus === 'ELIGIBLE_APPROVED' ? newRev!.id : null,
                  sourceRegisterRev: run.academicRegisterRev,
                  flagReason,
                  staleSyncPending,
                  staleReasonTypes,
                  createdAt: now,
                  updatedAt: now,
                })
                .returning();
              await tx.insert(eligibilityReviewEvents).values({
                rosterEntryId: created!.id,
                driveRoleId: ctx.role.id,
                seasonMembershipId,
                previousStatus: null,
                newStatus,
                action: actionLabel,
                actorUserId: auth.userId,
                actingRoleContext: auth.activeRoleContext,
                reason,
                sourceRevision: run.sourceRevision,
                createdAt: now,
              });
            }
          };

          for (const e of entries) {
            if (!e.seasonMembershipId) continue;
            if (e.validationOutcome === 'OMITTED_FROM_NEW_LIST') {
              await upsertStatus(
                e.seasonMembershipId,
                'ELIGIBLE_FLAGGED_FOR_REVIEW',
                'FLAGGED_OMITTED_FROM_IMPORT',
                `Omitted from ${run.handoffRunCode} (${run.sourceRevision}) — flagged for review, never auto-rejected.`,
                `Omitted from ${run.handoffRunCode} (${run.sourceRevision})`,
                true,
                ['OMITTED_FROM_IMPORT'],
                false,
              );
            } else if (e.validationOutcome === 'MATCHED_ELIGIBLE') {
              if (e.verdict === 'ELIGIBLE') {
                await upsertStatus(
                  e.seasonMembershipId,
                  'ELIGIBLE_APPROVED',
                  `APPROVED_REV_${nextRevNo}`,
                  `Approved in Roster Revision v${nextRevNo} (${run.handoffRunCode}).`,
                  null,
                  false,
                  [],
                  true,
                );
              } else if (e.verdict === 'NEEDS_REVIEW') {
                await upsertStatus(
                  e.seasonMembershipId,
                  'NEEDS_REVIEW',
                  'HELD_NEEDS_REVIEW',
                  `Held for T&P review via ${run.handoffRunCode}.`,
                  e.reasonCodes.join(', ') || 'Needs review',
                  false,
                  [],
                  true,
                );
              } else if (e.verdict === 'INELIGIBLE') {
                await upsertStatus(
                  e.seasonMembershipId,
                  'INELIGIBLE_INTERNAL',
                  'RECORDED_INELIGIBLE_INTERNAL',
                  `Internal ineligible verdict recorded via ${run.handoffRunCode}.`,
                  e.reasonCodes.join(', ') || 'Explicit ineligible verdict',
                  false,
                  [],
                  true,
                );
              }
            }
          }

          await tx
            .update(eligibilityHandoffRuns)
            .set({ status: 'SUPERSEDED' })
            .where(
              and(
                eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id),
                eq(eligibilityHandoffRuns.status, 'STAGED_PREVIEW'),
                ne(eligibilityHandoffRuns.id, run.id),
              ),
            );

          await tx
            .update(eligibilityHandoffRuns)
            .set({
              status: 'APPROVED',
              approvedByUserId: auth.userId,
              approvedAt: now,
            })
            .where(eq(eligibilityHandoffRuns.id, run.id));

          await tx
            .update(driveRoles)
            .set({
              activeRosterRevisionNo: nextRevNo,
              version: ctx.role.version + 1,
              updatedAt: now,
            })
            .where(eq(driveRoles.id, ctx.role.id));

          await tx.insert(auditEvents).values({
            seasonId: ctx.drive.seasonId,
            actorUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            effectiveDriveId: ctx.drive.id,
            entityType: 'roster_revision',
            entityId: newRev!.id,
            action: 'ELIGIBILITY_ROSTER_APPROVED',
            reason:
              input.allowStaleOverride && input.staleOverrideReason
                ? `Approved v${nextRevNo} with stale override: ${input.staleOverrideReason}`
                : `Approved Roster Revision v${nextRevNo} from ${run.handoffRunCode} (zero automatic invitations sent).`,
            metadataRedacted: {
              revision_no: nextRevNo,
              handoff_run_code: run.handoffRunCode,
              import_mode: run.importMode,
              approved_count: sortedApproved.length,
              added_count: run.addedCount,
              omitted_flagged_count: run.omittedFlaggedCount,
              stale_override: Boolean(input.allowStaleOverride),
              auto_invitations_sent: 0,
            },
            requestId,
            occurredAt: now,
          });

          const updatedCtx: RoleAccessContext = {
            ...ctx,
            role: { ...ctx.role, activeRosterRevisionNo: nextRevNo },
          };
          const ws = await this.getWorkspaceReadWithCtx(tx, updatedCtx);
          return { workspace: ws, revisionNo: nextRevNo, idempotentReplay: false };
        }
        const nextRevNo = ctx.role.activeRosterRevisionNo + 1;
        const now = await this.getDbClock(tx);
        const [newRev] = await tx
          .insert(rosterRevisions)
          .values({
            seasonId: ctx.drive.seasonId,
            driveRoleId: ctx.role.id,
            revisionNo: nextRevNo,
            sourceHandoffRunId: run.id,
            sourceRevision: run.sourceRevision,
            sourcePreparedAt: run.asOf,
            academicRegisterRevAtApproval: run.academicRegisterRev,
            normalizedSetHash: sha256Hex(''),
            approvedCount: 0,
            addedCount: 0,
            omittedFlaggedCount: 0,
            isFinalized: true,
            approvedByUserId: auth.userId,
            approvedAt: now,
          })
          .returning();
        await tx
          .update(eligibilityHandoffRuns)
          .set({ status: 'APPROVED', approvedByUserId: auth.userId, approvedAt: now })
          .where(eq(eligibilityHandoffRuns.id, run.id));
        await tx
          .update(driveRoles)
          .set({ activeRosterRevisionNo: nextRevNo, version: ctx.role.version + 1, updatedAt: now })
          .where(eq(driveRoles.id, ctx.role.id));
        await tx.insert(auditEvents).values({
          seasonId: ctx.drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: ctx.drive.id,
          entityType: 'roster_revision',
          entityId: newRev!.id,
          action: 'ELIGIBILITY_ROSTER_APPROVED',
          reason: `Approved empty Roster Revision v${nextRevNo} from ${run.handoffRunCode}.`,
          requestId,
          occurredAt: now,
        });
        const ws = await this.getWorkspaceReadWithCtx(tx, {
          ...ctx,
          role: { ...ctx.role, activeRosterRevisionNo: nextRevNo },
        });
        return { workspace: ws, revisionNo: nextRevNo, idempotentReplay: false };
      }),
    );
  }

  private async getWorkspaceReadWithCtx(
    tx: Tx,
    ctx: RoleAccessContext,
  ): Promise<RoleEligibilityWorkspaceView> {
    const [revRows, entryRows, runRows, appRows] = await Promise.all([
      tx
        .select()
        .from(rosterRevisions)
        .where(
          and(
            eq(rosterRevisions.driveRoleId, ctx.role.id),
            eq(rosterRevisions.isFinalized, true),
          ),
        )
        .orderBy(desc(rosterRevisions.revisionNo)),
      tx
        .select({
          entry: rosterEntries,
          rollNumber: seasonMemberships.rollNumber,
          fullName: users.fullName,
          branch: seasonMemberships.programmeBranch,
        })
        .from(rosterEntries)
        .innerJoin(seasonMemberships, eq(seasonMemberships.id, rosterEntries.seasonMembershipId))
        .innerJoin(users, eq(users.id, seasonMemberships.userId))
        .where(eq(rosterEntries.driveRoleId, ctx.role.id)),
      tx
        .select()
        .from(eligibilityHandoffRuns)
        .where(eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id))
        .orderBy(desc(eligibilityHandoffRuns.createdAt))
        .limit(25),
      tx
        .select({ seasonMembershipId: applications.seasonMembershipId })
        .from(applications)
        .where(
          and(
            eq(applications.driveRoleId, ctx.role.id),
            ne(applications.status, 'CANCELLED_BY_DRIVE'),
          ),
        ),
    ]);

    const userIds = new Set<string>();
    for (const r of revRows) userIds.add(r.approvedByUserId);
    for (const r of runRows) {
      userIds.add(r.stagedByUserId);
      if (r.approvedByUserId) userIds.add(r.approvedByUserId);
    }
    const uRows =
      userIds.size > 0
        ? await tx
            .select({
              id: users.id,
              fullName: users.fullName,
              canonicalCode: users.canonicalCode,
              status: users.status,
            })
            .from(users)
            .where(inArray(users.id, Array.from(userIds)))
        : [];
    const userById = new Map(uRows.map((u) => [u.id, u]));
    const runById = new Map(runRows.map((r) => [r.id, r]));
    const revNoById = new Map(revRows.map((r) => [r.id, r.revisionNo]));
    const appSet = new Set(appRows.map((a) => a.seasonMembershipId));

    const counts = {
      eligibleApproved: 0,
      eligibleReadyCount: 0,
      staleSyncReviewCount: 0,
      omittedNeedsReview: 0,
      needsReview: 0,
      ineligibleInternal: 0,
      removedWithReason: 0,
    };
    for (const row of entryRows) {
      if (row.entry.status === 'ELIGIBLE_APPROVED') {
        counts.eligibleApproved += 1;
        if (row.entry.staleSyncPending) counts.staleSyncReviewCount += 1;
        else counts.eligibleReadyCount += 1;
      } else if (row.entry.status === 'ELIGIBLE_FLAGGED_FOR_REVIEW') {
        counts.omittedNeedsReview += 1;
      } else if (row.entry.status === 'NEEDS_REVIEW') {
        counts.needsReview += 1;
      } else if (row.entry.status === 'INELIGIBLE_INTERNAL') {
        counts.ineligibleInternal += 1;
      } else if (row.entry.status === 'ELIGIBLE_REMOVED_WITH_REASON') {
        counts.removedWithReason += 1;
      }
    }
    entryRows.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

    return {
      driveId: ctx.drive.id,
      driveRoleId: ctx.role.id,
      roleCode: ctx.role.roleCode,
      roleTitle: ctx.role.title,
      seasonId: ctx.season.id,
      seasonCode: ctx.season.code,
      activeRosterRevisionNo: ctx.role.activeRosterRevisionNo,
      uploadLimits: this.env.excelUploadLimits,
      canManage: ctx.canManage,
      peerDataHiddenForSelfConflict: ctx.peerDataHiddenForSelfConflict,
      isReadOnlyCrossDrive: !ctx.canManage && !ctx.peerDataHiddenForSelfConflict,
      counts,
      rosterEntries: entryRows.slice(0, 25).map((r) => ({
        id: r.entry.id,
        rollNumber: r.rollNumber,
        fullName: r.fullName,
        branch: r.branch,
        status: r.entry.status as RosterEntryStatus,
        sourceRegisterRev: r.entry.sourceRegisterRev,
        latestRevisionNo: r.entry.latestRosterRevisionId
          ? (revNoById.get(r.entry.latestRosterRevisionId) ?? null)
          : null,
        flagReason: r.entry.flagReason,
        staleSyncPending: r.entry.staleSyncPending,
        staleReasonTypes: r.entry.staleReasonTypes ?? [],
        hasExistingApplication: appSet.has(r.entry.seasonMembershipId),
        updatedAt: r.entry.updatedAt.toISOString(),
      })),
      totalRosterEntries: entryRows.length,
      rosterPage: 1,
      rosterPageSize: 25,
      rosterSortBy: 'rollNumber',
      rosterSortDir: 'asc',
      revisions: revRows.map((rev) => {
        const approver = userById.get(rev.approvedByUserId);
        const rr = rev.sourceHandoffRunId ? runById.get(rev.sourceHandoffRunId) : undefined;
        return {
          id: rev.id,
          revisionNo: rev.revisionNo,
          sourceHandoffRunId: rev.sourceHandoffRunId,
          sourceHandoffRunCode: rr?.handoffRunCode ?? null,
          producer: (rr?.producer as HandoffProducer | undefined) ?? null,
          importMode: (rr?.importMode as EligibilityImportMode | undefined) ?? null,
          sourceRevision: rev.sourceRevision,
          sourcePreparedAt: rev.sourcePreparedAt.toISOString(),
          academicRegisterRevAtApproval: rev.academicRegisterRevAtApproval,
          normalizedSetHash: rev.normalizedSetHash,
          approvedCount: rev.approvedCount,
          addedCount: rev.addedCount,
          omittedFlaggedCount: rev.omittedFlaggedCount,
          approvedByName: approver?.fullName ?? 'Former Staff',
          approvedByCode: approver?.canonicalCode ?? 'UNKNOWN',
          approvedByStatus: (approver?.status as 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED') ?? 'DEACTIVATED',
          approvedAt: rev.approvedAt.toISOString(),
        };
      }),
      stagedRuns: runRows.map((r) => {
        const rev = revRows.find((rv) => rv.sourceHandoffRunId === r.id);
        return this.mapRunSummary(r, userById, null, {
          currentlyEligibleCount:
            r.status === 'STAGED_PREVIEW'
              ? counts.eligibleApproved
              : r.baselineEligibleCount,
          retainedUnlistedCount:
            r.status === 'STAGED_PREVIEW' ? undefined : r.retainedUnlistedCount,
          explicitlyExcludedFromApprovedCount:
            r.status === 'STAGED_PREVIEW' ? undefined : r.excludedFromApprovedCount,
          projectedApprovedCountOverride:
            r.status === 'APPROVED'
              ? (rev?.approvedCount ?? r.projectedApprovedCount)
              : (r.importMode === 'INCREMENTAL' && r.status === 'STAGED_PREVIEW'
                  ? undefined
                  : r.validEligibleCount),
        });
      }),
    };
  }

  async discardRun(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawRunId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<RoleEligibilityWorkspaceView> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const runId = parseUuid(rawRunId, 'INVALID_RUN_ID', 'Invalid handoff run identifier.');
    const parsed = DiscardEligibilityRunRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Provide a reason to discard this preview.',
      );
    }
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, true, requestId);
        const [run] = await tx
          .select()
          .from(eligibilityHandoffRuns)
          .where(
            and(
              eq(eligibilityHandoffRuns.id, runId),
              eq(eligibilityHandoffRuns.driveRoleId, ctx.role.id),
            ),
          )
          .for('update');
        if (!run) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'HANDOFF_RUN_NOT_FOUND', 'Run not found.');
        }
        if (run.status === 'APPROVED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'RUN_ALREADY_APPROVED',
            'Approved eligibility runs cannot be discarded.',
          );
        }
        await tx
          .update(eligibilityHandoffRuns)
          .set({ status: 'SUPERSEDED', errorSummary: `Discarded: ${parsed.data.reason}` })
          .where(eq(eligibilityHandoffRuns.id, run.id));

        await tx.insert(auditEvents).values({
          seasonId: ctx.drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: ctx.drive.id,
          entityType: 'eligibility_handoff_run',
          entityId: run.id,
          action: 'ELIGIBILITY_STAGE_DISCARDED',
          reason: parsed.data.reason,
          requestId,
        });
        return this.getWorkspaceReadWithCtx(tx, ctx);
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Revision Comparison (Set-Exact Diff — H05 Swapped-ID Safety!)            */
  /* ------------------------------------------------------------------------ */

  async compareRevisions(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawTargetRevNo: string,
    rawBaseRevNo?: string,
    query: Record<string, unknown> = {},
  ): Promise<RosterRevisionComparisonView> {
    const driveId = parseUuid(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuid(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const targetNo = Number.parseInt(rawTargetRevNo, 10);
    if (!Number.isInteger(targetNo) || targetNo < 1) {
      throw new AccessError(HttpStatus.BAD_REQUEST, 'INVALID_REVISION_NO', 'Invalid target revision.');
    }
    const baseNo = rawBaseRevNo ? Number.parseInt(rawBaseRevNo, 10) : targetNo > 1 ? targetNo - 1 : null;
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(10, Number.parseInt(String(query.pageSize ?? '25'), 10) || 25));

    const { db } = this.requireDb();
    return db.transaction(async (tx) => {
      const ctx = await this.resolveRoleAccess(tx, auth, driveId, roleId, false);
      if (ctx.peerDataHiddenForSelfConflict) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CONFLICT_OF_INTEREST_DRIVE_LOCK',
          'Peer roster member lists are hidden because you are a participant in this drive.',
        );
      }

      const [targetRev] = await tx
        .select()
        .from(rosterRevisions)
        .where(
          and(
            eq(rosterRevisions.driveRoleId, ctx.role.id),
            eq(rosterRevisions.revisionNo, targetNo),
            eq(rosterRevisions.isFinalized, true),
          ),
        );
      if (!targetRev) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'REVISION_NOT_FOUND', 'Roster revision not found.');
      }

      const [targetMembers, targetRunEntries] = await Promise.all([
        tx
          .select({
            rollNumber: rosterRevisionMembers.rollNumberSnapshot,
            fullName: users.fullName,
            branch: seasonMemberships.programmeBranch,
          })
          .from(rosterRevisionMembers)
          .innerJoin(
            seasonMemberships,
            eq(seasonMemberships.id, rosterRevisionMembers.seasonMembershipId),
          )
          .innerJoin(users, eq(users.id, seasonMemberships.userId))
          .where(eq(rosterRevisionMembers.rosterRevisionId, targetRev.id)),
        targetRev.sourceHandoffRunId
          ? tx
              .select({
                normRoll: eligibilityHandoffEntries.normalizedRollNumber,
                verdict: eligibilityHandoffEntries.verdict,
                outcome: eligibilityHandoffEntries.validationOutcome,
              })
              .from(eligibilityHandoffEntries)
              .where(eq(eligibilityHandoffEntries.handoffRunId, targetRev.sourceHandoffRunId))
          : Promise.resolve([]),
      ]);
      targetMembers.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

      let baseRolls = new Set<string>();
      let resolvedBaseNo: number | null = null;
      if (baseNo && baseNo >= 1) {
        const [baseRev] = await tx
          .select()
          .from(rosterRevisions)
          .where(
            and(
              eq(rosterRevisions.driveRoleId, ctx.role.id),
              eq(rosterRevisions.revisionNo, baseNo),
              eq(rosterRevisions.isFinalized, true),
            ),
          );
        if (baseRev) {
          resolvedBaseNo = baseRev.revisionNo;
          const bRows = await tx
            .select({ rollNumber: rosterRevisionMembers.rollNumberSnapshot })
            .from(rosterRevisionMembers)
            .where(eq(rosterRevisionMembers.rosterRevisionId, baseRev.id));
          baseRolls = new Set(bRows.map((b) => b.rollNumber));
        }
      }

      const targetEntryByRoll = new Map(targetRunEntries.map((e) => [e.normRoll, e]));
      const targetSet = new Set(targetMembers.map((m) => m.rollNumber));
      const addedRolls = targetMembers
        .map((m) => m.rollNumber)
        .filter((r) => !baseRolls.has(r));
      const removedFromSetRolls = Array.from(baseRolls)
        .filter((r) => !targetSet.has(r))
        .sort();

      // A07: Restrict internal classification buckets strictly to authorized managers (`canManage`).
      // Read-only / unassigned / VIEW_ONLY viewers receive neutral `removedFromSetRolls` only.
      const internalClassificationsRedacted = !ctx.canManage;
      const explicitlyExcludedRolls: string[] = [];
      const heldForReviewRolls: string[] = [];
      const omittedFlaggedRolls: string[] = [];
      if (!internalClassificationsRedacted) {
        for (const roll of removedFromSetRolls) {
          const ev = targetEntryByRoll.get(roll);
          if (ev && ev.outcome === 'MATCHED_ELIGIBLE' && ev.verdict === 'INELIGIBLE') {
            explicitlyExcludedRolls.push(roll);
          } else if (ev && ev.outcome === 'MATCHED_ELIGIBLE' && ev.verdict === 'NEEDS_REVIEW') {
            heldForReviewRolls.push(roll);
          } else {
            omittedFlaggedRolls.push(roll);
          }
        }
      }

      const unchangedCount = targetMembers.filter((m) => baseRolls.has(m.rollNumber)).length;
      const filteredMembers = search
        ? targetMembers.filter(
            (m) =>
              m.rollNumber.toLowerCase().includes(search) ||
              m.fullName.toLowerCase().includes(search) ||
              m.branch.toLowerCase().includes(search),
          )
        : targetMembers;

      return {
        baseRevisionNo: resolvedBaseNo,
        targetRevisionNo: targetRev.revisionNo,
        addedRolls,
        explicitlyExcludedRolls,
        omittedFlaggedRolls,
        heldForReviewRolls,
        removedFromSetRolls,
        internalClassificationsRedacted,
        unchangedCount,
        totalTargetMembers: filteredMembers.length,
        page,
        pageSize,
        targetMembers: filteredMembers.slice((page - 1) * pageSize, page * pageSize),
      };
    });
  }
}
