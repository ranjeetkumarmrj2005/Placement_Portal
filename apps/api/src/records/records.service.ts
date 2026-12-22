import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AcknowledgeWritebackSchema,
  canonicalizeCorrectionPayload,
  isContactCorrectionField,
  isScoreCorrectionField,
  isUnchangedCorrectionValue,
  ResolveStaleCorrectionSchema,
  ReviewCorrectionDecisionSchema,
  SubmitCorrectionRequestSchema,
  validateCorrectionFieldValue,
  type CorrectionFieldName,
  type CorrectionRequestItem,
  type ReviewerCorrectionItem,
  type StudentRecordsView,
} from '@placemd/contracts';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  and,
  applications,
  asc,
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
  rosterEntries,
  seasonMemberships,
  sql,
  studentProfiles,
  userRoleAssignments,
  users,
  verifiedOffers,
  writebackRecords,
  type DatabaseClient,
} from '@placemd/db';
import type { RequestAuthContext } from '../auth/decorators.js';
import { AccessError } from '../auth/errors.js';
import { DenialWithAuditError, runWithDenialAudit } from '../auth/denial-audit.js';
import { DB_CLIENT_TOKEN } from '../tokens.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, code: string, message: string): void {
  if (!UUID_RE.test(value)) {
    throw new AccessError(HttpStatus.BAD_REQUEST, code, message);
  }
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function extractPgCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === 'string' ? cause.code : undefined;
}

type TxDb = Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0];

type ScoreScale = 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4';

function readCurrentFieldValueAndScale(params: {
  fieldName: CorrectionFieldName;
  semesterNumber: number | null;
  userFullName: string;
  membershipBranch: string;
  profile: typeof studentProfiles.$inferSelect | undefined;
  semRows: Array<typeof academicSemesterRecords.$inferSelect>;
}): { value: string | null; scale: ScoreScale | null } {
  const { fieldName, semesterNumber, userFullName, membershipBranch, profile, semRows } = params;
  switch (fieldName) {
    case 'full_name':
      return { value: userFullName || null, scale: null };
    case 'programme_branch':
      return { value: membershipBranch || null, scale: null };
    case 'semester_cgpa': {
      const match = semRows
        .filter((s) => s.semesterNumber === semesterNumber)
        .sort((a, b) => b.registerRevision - a.registerRevision)[0];
      return { value: match ? match.cgpaValue : null, scale: match ? 'CGPA_10' : null };
    }
    case 'has_active_backlog':
      return {
        value:
          profile?.hasActiveBacklog === null || profile?.hasActiveBacklog === undefined
            ? null
            : String(profile.hasActiveBacklog),
        scale: null,
      };
    case 'tenth_score':
      return {
        value: profile?.tenthScore ?? null,
        scale: profile?.tenthScore !== null && profile?.tenthScore !== undefined ? (profile.tenthScoreScale ?? null) : null,
      };
    case 'twelfth_score':
      return {
        value: profile?.twelfthScore ?? null,
        scale: profile?.twelfthScore !== null && profile?.twelfthScore !== undefined ? (profile.twelfthScoreScale ?? null) : null,
      };
    case 'ug_cgpa':
      return {
        value: profile?.ugCgpa ?? null,
        scale: profile?.ugCgpa !== null && profile?.ugCgpa !== undefined ? (profile.ugScoreScale ?? null) : null,
      };
    case 'personal_email':
      return { value: profile?.personalEmail ?? null, scale: null };
    case 'contact_number':
      return { value: profile?.contactNumber ?? null, scale: null };
  }
}

function evaluateWritebackStaleness(params: {
  corr: typeof academicCorrectionRequests.$inferSelect;
  wb: typeof writebackRecords.$inferSelect | undefined;
  programmeType: 'B_TECH' | 'M_TECH';
  currentRegisterRevision: number;
  currentContactRevision: number;
  semRows: Array<typeof academicSemesterRecords.$inferSelect>;
}): { isWritebackStale: boolean; staleReason: string | null } {
  const { corr, wb, programmeType, currentRegisterRevision, currentContactRevision, semRows } = params;
  if (corr.status !== 'APPROVED_PENDING_REGISTER_SYNC' || !wb) {
    return { isWritebackStale: false, staleReason: null };
  }
  if (wb.expectedRegisterRev === null || currentRegisterRevision !== wb.expectedRegisterRev) {
    return {
      isWritebackStale: true,
      staleReason: `Official register moved from Rev ${wb.expectedRegisterRev ?? 'unknown'} to Rev ${currentRegisterRevision} after approval.`,
    };
  }
  const fieldName = corr.fieldName as CorrectionFieldName;
  if (fieldName === 'semester_cgpa' && corr.semesterNumber) {
    const maxRevForTargetSem = semRows
      .filter((r) => r.programmeType === programmeType && r.semesterNumber === corr.semesterNumber)
      .reduce((max, r) => Math.max(max, r.registerRevision), 0);
    if (maxRevForTargetSem > wb.expectedRegisterRev) {
      return {
        isWritebackStale: true,
        staleReason: `Semester ${corr.semesterNumber} already has a newer verified record (Rev ${maxRevForTargetSem}).`,
      };
    }
  }
  if (isContactCorrectionField(fieldName)) {
    const delta = wb.payloadDelta ?? {};
    const expectedContactRev =
      typeof delta.source_contact_revision === 'number'
        ? delta.source_contact_revision
        : null;
    // RA-02: Missing legacy contact baseline cannot be assumed unchanged;
    // route safely through audited stale recovery rather than allowing a blind overwrite.
    if (expectedContactRev === null) {
      return {
        isWritebackStale: true,
        staleReason:
          'This approved contact correction predates contact revision tracking and lacks a verified contact baseline. Use stale recovery to review the latest contact details and reissue or close before updating.',
      };
    }
    if (currentContactRevision !== expectedContactRev) {
      return {
        isWritebackStale: true,
        staleReason: `Contact details changed through Season Registration or another update (contact rev ${expectedContactRev} → ${currentContactRevision}) after approval.`,
      };
    }
  }
  return { isWritebackStale: false, staleReason: null };
}

@Injectable()
export class RecordsService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Academic records service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async assertActiveStudentSeasonGrantInTx(
    tx: TxDb,
    actor: RequestAuthContext,
    seasonId: string,
    requestId?: string,
  ): Promise<void> {
    if (actor.activeRoleContext !== 'STUDENT') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Switch to your Student context to view or request academic corrections.',
      );
    }

    const [grant] = await tx
      .select({ id: userRoleAssignments.id })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, actor.userId),
          eq(userRoleAssignments.seasonId, seasonId),
          eq(userRoleAssignments.role, 'STUDENT'),
          isNull(userRoleAssignments.revokedAt),
        ),
      )
      .for('share')
      .limit(1);

    if (!grant) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'CROSS_SEASON_ACCESS_FORBIDDEN',
          'You do not have access to this placement season.',
        ),
        {
          seasonId,
          actorUserId: actor.userId,
          actingRoleContext: actor.activeRoleContext,
          targetStudentUserId: actor.userId,
          entityType: 'placement_season',
          entityId: seasonId,
          action: 'CROSS_SEASON_ACCESS_DENIED',
          reason: 'Student lacks active season role grant for academic records.',
          requestId,
        },
      );
    }
  }

  private async assertActiveAdminInTx(
    tx: TxDb,
    actor: RequestAuthContext,
    auditCtx: {
      entityType: string;
      entityId?: string | null;
      seasonId?: string | null;
      targetStudentUserId?: string | null;
      requestId?: string;
    },
  ): Promise<void> {
    if (actor.activeRoleContext !== 'ADMIN') {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'INSUFFICIENT_ROLE',
          'Academic correction review requires an active Administrator context.',
        ),
        {
          seasonId: auditCtx.seasonId ?? null,
          actorUserId: actor.userId,
          actingRoleContext: actor.activeRoleContext,
          targetStudentUserId: auditCtx.targetStudentUserId ?? null,
          entityType: auditCtx.entityType,
          entityId: auditCtx.entityId ?? 'ALL_SEASONS',
          action: 'ADMIN_ROLE_REQUIRED_DENIED',
          reason: 'Academic correction operation denied without active Administrator context.',
          requestId: auditCtx.requestId,
        },
      );
    }

    const [grant] = await tx
      .select({ id: userRoleAssignments.id })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, actor.userId),
          isNull(userRoleAssignments.seasonId),
          eq(userRoleAssignments.role, 'ADMIN'),
          isNull(userRoleAssignments.revokedAt),
        ),
      )
      .for('share')
      .limit(1);

    if (!grant) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'ROLE_GRANT_REVOKED',
          'Active Administrator authorization is required.',
        ),
        {
          seasonId: auditCtx.seasonId ?? null,
          actorUserId: actor.userId,
          actingRoleContext: actor.activeRoleContext,
          targetStudentUserId: auditCtx.targetStudentUserId ?? null,
          entityType: auditCtx.entityType,
          entityId: auditCtx.entityId ?? 'ALL_SEASONS',
          action: 'ROLE_GRANT_REVOKED_DENIED',
          reason: 'Active Administrator grant was missing or revoked before protected operation.',
          requestId: auditCtx.requestId,
        },
      );
    }
  }

  private async getImpactedDrives(
    dbOrTx: DatabaseClient['db'] | TxDb,
    membershipId: string,
  ): Promise<
    Array<{
      driveCode: string;
      companyName: string;
      roleCode: string;
      roleTitle: string;
      linkType: 'ROSTER' | 'APPLICATION' | 'ROSTER_AND_APPLICATION';
    }>
  > {
    const rosterRows = await dbOrTx
      .select({
        driveCode: drives.driveCode,
        companyName: drives.companyName,
        roleCode: driveRoles.roleCode,
        roleTitle: driveRoles.title,
      })
      .from(rosterEntries)
      .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
      .innerJoin(drives, eq(drives.id, driveRoles.driveId))
      .where(eq(rosterEntries.seasonMembershipId, membershipId));

    const appRows = await dbOrTx
      .select({
        driveCode: drives.driveCode,
        companyName: drives.companyName,
        roleCode: driveRoles.roleCode,
        roleTitle: driveRoles.title,
      })
      .from(applications)
      .innerJoin(driveRoles, eq(driveRoles.id, applications.driveRoleId))
      .innerJoin(drives, eq(drives.id, driveRoles.driveId))
      .where(eq(applications.seasonMembershipId, membershipId));

    const map = new Map<
      string,
      {
        driveCode: string;
        companyName: string;
        roleCode: string;
        roleTitle: string;
        hasRoster: boolean;
        hasApp: boolean;
      }
    >();

    for (const r of rosterRows) {
      const existing = map.get(r.roleCode);
      if (existing) existing.hasRoster = true;
      else map.set(r.roleCode, { ...r, hasRoster: true, hasApp: false });
    }
    for (const a of appRows) {
      const existing = map.get(a.roleCode);
      if (existing) existing.hasApp = true;
      else map.set(a.roleCode, { ...a, hasRoster: false, hasApp: true });
    }

    return Array.from(map.values())
      .sort((a, b) => a.roleCode.localeCompare(b.roleCode))
      .map((item) => ({
        driveCode: item.driveCode,
        companyName: item.companyName,
        roleCode: item.roleCode,
        roleTitle: item.roleTitle,
        linkType:
          item.hasRoster && item.hasApp
            ? 'ROSTER_AND_APPLICATION'
            : item.hasRoster
              ? 'ROSTER'
              : 'APPLICATION',
      }));
  }

  private async resolveReplacementsMap(
    dbOrTx: DatabaseClient['db'] | TxDb,
    rows: Array<typeof academicCorrectionRequests.$inferSelect>,
  ): Promise<Map<string, { id: string; status: CorrectionRequestItem['status'] | null }>> {
    const map = new Map<string, { id: string; status: CorrectionRequestItem['status'] | null }>();
    const supersededRows = rows.filter((r) => r.status === 'SUPERSEDED_STALE');
    if (supersededRows.length === 0) return map;

    const supersededIds = supersededRows.map((r) => r.id);
    const reissueEvents = await dbOrTx
      .select({
        entityId: auditEvents.entityId,
        metadataRedacted: auditEvents.metadataRedacted,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, 'academic_correction_request'),
          eq(auditEvents.action, 'ACADEMIC_CORRECTION_STALE_REISSUED'),
          inArray(auditEvents.entityId, supersededIds),
        ),
      );

    const replacementIdByOldId = new Map<string, string>();
    for (const r of supersededRows) {
      if (r.supersededByCorrectionId) {
        replacementIdByOldId.set(r.id, r.supersededByCorrectionId);
      }
    }
    for (const ev of reissueEvents) {
      const meta = ev.metadataRedacted as Record<string, unknown> | null;
      const repId = typeof meta?.replacement_correction_id === 'string' ? meta.replacement_correction_id : null;
      if (repId) replacementIdByOldId.set(ev.entityId, repId);
    }

    const repIds = Array.from(new Set(replacementIdByOldId.values()));
    if (repIds.length === 0) return map;

    const repRows = await dbOrTx
      .select({
        id: academicCorrectionRequests.id,
        status: academicCorrectionRequests.status,
      })
      .from(academicCorrectionRequests)
      .where(inArray(academicCorrectionRequests.id, repIds));
    const statusById = new Map(repRows.map((r) => [r.id, r.status]));

    for (const [oldId, repId] of replacementIdByOldId.entries()) {
      map.set(oldId, { id: repId, status: statusById.get(repId) ?? null });
    }
    return map;
  }

  private async toCorrectionItem(
    dbOrTx: DatabaseClient['db'] | TxDb,
    row: typeof academicCorrectionRequests.$inferSelect,
    reviewerNameById: Map<string, string>,
    writebackById: Map<string, typeof writebackRecords.$inferSelect>,
    replacementsByOldId?: Map<string, { id: string; status: CorrectionRequestItem['status'] | null }>,
  ): Promise<CorrectionRequestItem> {
    const wb = row.writebackId ? writebackById.get(row.writebackId) : undefined;
    const reviewerLabel = row.reviewedByUserId
      ? reviewerNameById.get(row.reviewedByUserId) ?? 'Authorized T&P Reviewer'
      : null;
    const supersededByLabel = row.supersededByUserId
      ? reviewerNameById.get(row.supersededByUserId) ?? 'Authorized T&P Reviewer'
      : null;
    const replacement = replacementsByOldId?.get(row.id);

    return {
      id: row.id,
      seasonId: row.seasonId,
      fieldName: row.fieldName as CorrectionFieldName,
      semesterNumber: row.semesterNumber ?? null,
      scoreScale: row.scoreScale ?? null,
      sourceRegisterRevision: row.sourceRegisterRevision,
      sourceContactRevision: row.sourceContactRevision ?? null,
      currentValueSnapshot: row.currentValueSnapshot ?? null,
      currentValueScaleSnapshot: row.currentValueScaleSnapshot ?? null,
      proposedValue: row.proposedValue,
      reason: row.reason,
      evidenceRef: row.evidenceRef ?? null,
      status: row.status,
      reviewedByLabel: reviewerLabel,
      reviewReason: row.reviewReason ?? null,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      supersededByLabel,
      supersededReason: row.supersededReason ?? null,
      supersededAt: row.supersededAt ? row.supersededAt.toISOString() : null,
      supersededByCorrectionId: replacement?.id ?? row.supersededByCorrectionId ?? null,
      supersededByCorrectionStatus: replacement?.status ?? null,
      writebackIdempotencyKey: wb?.writebackIdempotencyKey ?? null,
      writebackStatus: wb?.status ?? null,
      ackId: wb?.ackId ?? null,
      acknowledgedRegisterRev:
        row.registerRevisionAcked ?? wb?.acknowledgedRegisterRev ?? null,
      acknowledgedAt: wb?.acknowledgedAt ? wb.acknowledgedAt.toISOString() : null,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getStudentRecordsView(
    actor: RequestAuthContext,
    seasonId: string,
    requestId?: string,
  ): Promise<StudentRecordsView> {
    assertUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveStudentSeasonGrantInTx(tx, actor, seasonId, requestId);

      const [season] = await tx
        .select()
        .from(placementSeasons)
        .where(eq(placementSeasons.id, seasonId))
        .limit(1);
      if (!season) {
        throw new AccessError(
          HttpStatus.NOT_FOUND,
          'SEASON_NOT_FOUND',
          'Placement season was not found.',
        );
      }

      const [membership] = await tx
        .select()
        .from(seasonMemberships)
        .where(
          and(
            eq(seasonMemberships.seasonId, seasonId),
            eq(seasonMemberships.userId, actor.userId),
          ),
        )
        .limit(1);

      const seasonSummary = {
        id: season.id,
        code: season.code,
        name: season.name,
        status: season.status,
      };

      if (!membership) {
        return {
          season: seasonSummary,
          cohortStatus: 'NOT_IN_COHORT',
          academic: null,
          verifiedOffers: [],
          corrections: [],
        };
      }

      const [userRow] = await tx
        .select({
          fullName: users.fullName,
          institutionalEmail: users.institutionalEmail,
        })
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);

      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, membership.id))
        .limit(1);

      const semRows = await tx
        .select()
        .from(academicSemesterRecords)
        .where(eq(academicSemesterRecords.seasonMembershipId, membership.id))
        .orderBy(
          desc(academicSemesterRecords.semesterNumber),
          desc(academicSemesterRecords.registerRevision),
        );

      const latestSem = semRows.find((s) => s.isLatest) ?? semRows[0] ?? null;

      const offers = await tx
        .select()
        .from(verifiedOffers)
        .where(
          and(
            eq(verifiedOffers.seasonId, seasonId),
            eq(verifiedOffers.seasonMembershipId, membership.id),
          ),
        )
        .orderBy(desc(verifiedOffers.verifiedAt));

      const corrRows = await tx
        .select()
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonId, seasonId),
            eq(academicCorrectionRequests.seasonMembershipId, membership.id),
          ),
        )
        .orderBy(desc(academicCorrectionRequests.createdAt));

      const reviewerIds = Array.from(
        new Set(
          corrRows
            .flatMap((c) => [c.reviewedByUserId, c.supersededByUserId])
            .filter((x): x is string => Boolean(x)),
        ),
      );
      const reviewerNameById = new Map<string, string>();
      if (reviewerIds.length > 0) {
        const revUsers = await tx
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, reviewerIds));
        for (const ru of revUsers) reviewerNameById.set(ru.id, ru.fullName);
      }

      const wbIds = Array.from(
        new Set(corrRows.map((c) => c.writebackId).filter((x): x is string => Boolean(x))),
      );
      const writebackById = new Map<string, typeof writebackRecords.$inferSelect>();
      if (wbIds.length > 0) {
        const wbs = await tx
          .select()
          .from(writebackRecords)
          .where(inArray(writebackRecords.id, wbIds));
        for (const wb of wbs) writebackById.set(wb.id, wb);
      }

      const replacementsByOldId = await this.resolveReplacementsMap(tx, corrRows);
      const corrections: CorrectionRequestItem[] = [];
      for (const c of corrRows) {
        corrections.push(
          await this.toCorrectionItem(tx, c, reviewerNameById, writebackById, replacementsByOldId),
        );
      }

      return {
        season: seasonSummary,
        cohortStatus: 'PRELOADED',
        academic: {
          membershipId: membership.id,
          fullName: userRow?.fullName ?? '',
          rollNumber: membership.rollNumber,
          institutionalEmail: userRow?.institutionalEmail ?? '',
          programmeType: membership.programmeType,
          programmeBranch: membership.programmeBranch,
          latestCgpa: latestSem?.cgpaValue ?? null,
          latestSemesterNumber: latestSem?.semesterNumber ?? null,
          semesterHistory: semRows.map((s) => ({
            programmeType: s.programmeType,
            semesterNumber: s.semesterNumber,
            cgpaValue: s.cgpaValue,
            isLatest: s.isLatest,
            registerRevision: s.registerRevision,
            verifiedAt: s.verifiedAt.toISOString(),
          })),
          hasActiveBacklog: profile?.hasActiveBacklog ?? null,
          tenthPassingYear: profile?.tenthPassingYear ?? null,
          tenthScore: profile?.tenthScore ?? null,
          tenthScoreScale: profile?.tenthScoreScale ?? null,
          tenthBoard: profile?.tenthBoard ?? null,
          twelfthPassingYear: profile?.twelfthPassingYear ?? null,
          twelfthScore: profile?.twelfthScore ?? null,
          twelfthScoreScale: profile?.twelfthScoreScale ?? null,
          twelfthBoard: profile?.twelfthBoard ?? null,
          ugBranch: profile?.ugBranch ?? null,
          ugPassingYear: profile?.ugPassingYear ?? null,
          ugInstitutionName: profile?.ugInstitutionName ?? null,
          ugCgpa: profile?.ugCgpa ?? null,
          ugScoreScale: profile?.ugScoreScale ?? null,
          postUgWorkExperience: profile?.postUgWorkExperience ?? null,
          academicGaps: profile?.academicGaps ?? null,
          personalEmail: profile?.personalEmail ?? null,
          contactNumber: profile?.contactNumber ?? null,
          bonafideStatus: profile?.bonafideStatus ?? 'NOT_SUBMITTED',
          bonafideVerifiedAt: profile?.bonafideVerifiedAt
            ? profile.bonafideVerifiedAt.toISOString()
            : null,
          registerRevision: profile?.registerRevision ?? 0,
          lastSyncedAt: profile?.lastSyncedAt ? profile.lastSyncedAt.toISOString() : null,
          registrationStatus: membership.registrationStatus,
        },
        // Raw verified offer facts only — ZERO PlaceD policy columns returned
        verifiedOffers: offers.map((o) => ({
          id: o.id,
          offerCode: o.offerCode,
          companyName: o.companyName,
          jobType: o.jobType,
          isPrefinalPpo: o.isPrefinalPpo,
          offerOrigin: o.offerOrigin,
          annualCtcInr: o.annualCtcInr ?? null,
          monthlyStipendInr: o.monthlyStipendInr ?? null,
          verificationStatus: o.verificationStatus,
          verifiedAt: o.verifiedAt.toISOString(),
          driveCancelledReviewFlag: o.driveCancelledReviewFlag,
        })),
        corrections,
      };
      }),
    );
  }

  async submitCorrectionRequest(
    actor: RequestAuthContext,
    seasonId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ item: CorrectionRequestItem; idempotentReplay: boolean }> {
    assertUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');

    const parsed = SubmitCorrectionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Please review the highlighted correction fields.',
      );
    }
    const dto = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveStudentSeasonGrantInTx(tx, actor, seasonId, requestId);

      // A10: Shared season lock serializes correction creation with bulk register sync & eligibility finalization.
      await tx.execute(
        sql`SELECT "id" FROM "app"."placement_seasons" WHERE "id" = ${seasonId} FOR UPDATE`,
      );

      const memRes = await tx.execute<typeof seasonMemberships.$inferSelect>(
        sql`SELECT * FROM "app"."season_memberships"
            WHERE "season_id" = ${seasonId} AND "user_id" = ${actor.userId}
            FOR UPDATE`,
      );
      const mem = memRes.rows[0];
      if (!mem) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'NOT_IN_COHORT',
          'Your account is not listed on the verified cohort for this season.',
        );
      }

      // Note: pg raw query returns snake_case column names
      const rawMem = mem as unknown as {
        id: string;
        programme_type: 'B_TECH' | 'M_TECH';
        programme_branch: string;
      };

      const validated = validateCorrectionFieldValue({
        fieldName: dto.fieldName,
        proposedValue: dto.proposedValue,
        programmeType: rawMem.programme_type,
        semesterNumber: dto.semesterNumber ?? null,
        scoreScale: dto.scoreScale ?? null,
      });
      if (!validated.ok) {
        throw new AccessError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', validated.message);
      }

      const payloadSha256 = sha256Hex(
        canonicalizeCorrectionPayload({
          seasonId,
          userId: actor.userId,
          fieldName: dto.fieldName,
          semesterNumber: validated.normalizedSemesterNumber,
          scoreScale: validated.normalizedScoreScale,
          proposedValue: validated.normalizedValue,
          reason: dto.reason,
          evidenceRef: dto.evidenceRef,
        }),
      );

      // Idempotency lookup BEFORE checking open duplicates
      const [existingIdem] = await tx
        .select()
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonMembershipId, rawMem.id),
            eq(academicCorrectionRequests.idempotencyKey, dto.idempotencyKey),
          ),
        )
        .limit(1);

      if (existingIdem) {
        if (existingIdem.payloadSha256 === payloadSha256) {
          const item = await this.toCorrectionItem(tx, existingIdem, new Map(), new Map());
          return { item, idempotentReplay: true };
        }
        throw new AccessError(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_CONFLICT',
          'This submission reference was already used for a different correction request.',
        );
      }

      const [userRow] = await tx
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);

      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, rawMem.id))
        .limit(1);

      const semRows = await tx
        .select()
        .from(academicSemesterRecords)
        .where(eq(academicSemesterRecords.seasonMembershipId, rawMem.id));

      const currentSnapshot = readCurrentFieldValueAndScale({
        fieldName: dto.fieldName,
        semesterNumber: validated.normalizedSemesterNumber,
        userFullName: userRow?.fullName ?? '',
        membershipBranch: rawMem.programme_branch,
        profile,
        semRows,
      });

      if (
        isUnchangedCorrectionValue({
          fieldName: dto.fieldName,
          currentValue: currentSnapshot.value,
          currentScale: currentSnapshot.scale,
          proposedValue: validated.normalizedValue,
          proposedScale: validated.normalizedScoreScale,
        })
      ) {
        throw new AccessError(
          HttpStatus.BAD_REQUEST,
          'NO_CHANGE_REQUESTED',
          'The requested value and scale match the current recorded value.',
        );
      }

      const sourceContactRevision = isContactCorrectionField(dto.fieldName)
        ? (profile?.contactRevision ?? 0)
        : null;

      // Check duplicate open SUBMITTED / APPROVED_PENDING_REGISTER_SYNC request cleanly via SAVEPOINT
      let inserted: typeof academicCorrectionRequests.$inferSelect | undefined;
      try {
        await tx.execute(sql`SAVEPOINT sp_insert_correction`);
        const [row] = await tx
          .insert(academicCorrectionRequests)
          .values({
            seasonId,
            seasonMembershipId: rawMem.id,
            requestedByUserId: actor.userId,
            fieldName: dto.fieldName,
            semesterNumber: validated.normalizedSemesterNumber,
            scoreScale: validated.normalizedScoreScale,
            sourceRegisterRevision: profile?.registerRevision ?? 0,
            sourceContactRevision,
            currentValueSnapshot: currentSnapshot.value,
            currentValueScaleSnapshot: currentSnapshot.scale,
            proposedValue: validated.normalizedValue,
            reason: dto.reason,
            evidenceRef: dto.evidenceRef,
            idempotencyKey: dto.idempotencyKey,
            payloadSha256,
            status: 'SUBMITTED',
          })
          .returning();
        await tx.execute(sql`RELEASE SAVEPOINT sp_insert_correction`);
        inserted = row;
      } catch (err) {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT sp_insert_correction`);
        if (extractPgCode(err) === '23505') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DUPLICATE_OPEN_REQUEST',
            'You already have an active correction request for this field (pending review or awaiting register update).',
          );
        }
        throw err;
      }

      if (!inserted) {
        throw new AccessError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'INSERT_FAILED',
          'Unable to record your correction request.',
        );
      }

      await tx.insert(auditEvents).values({
        seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'STUDENT',
        targetStudentUserId: actor.userId,
        entityType: 'academic_correction_request',
        entityId: inserted.id,
        action: 'ACADEMIC_CORRECTION_REQUESTED',
        metadataRedacted: {
          field_name: dto.fieldName,
          semester_number: validated.normalizedSemesterNumber,
          score_scale: validated.normalizedScoreScale,
          source_register_revision: profile?.registerRevision ?? 0,
          has_evidence_ref: Boolean(dto.evidenceRef),
        },
        requestId,
      });

      const item = await this.toCorrectionItem(tx, inserted, new Map(), new Map());
      return { item, idempotentReplay: false };
      }),
    );
  }

  async listReviewQueue(
    actor: RequestAuthContext,
    filters: { seasonId?: string; status?: string },
  ): Promise<ReviewerCorrectionItem[]> {
    const { db } = this.requireDb();
    await runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveAdminInTx(tx, actor, {
          entityType: filters.seasonId ? 'placement_season' : 'academic_correction_queue',
          entityId: filters.seasonId ?? null,
          seasonId: filters.seasonId ?? null,
        });
      }),
    );

    const conditions = [];
    if (filters.seasonId) {
      assertUuid(filters.seasonId, 'INVALID_SEASON_ID', 'Invalid season identifier.');
      conditions.push(eq(academicCorrectionRequests.seasonId, filters.seasonId));
    }
    if (
      filters.status &&
      [
        'SUBMITTED',
        'APPROVED_PENDING_REGISTER_SYNC',
        'RECONCILED_WITH_REGISTER',
        'REJECTED',
        'SUPERSEDED_STALE',
      ].includes(filters.status)
    ) {
      conditions.push(
        eq(
          academicCorrectionRequests.status,
          filters.status as
            | 'SUBMITTED'
            | 'APPROVED_PENDING_REGISTER_SYNC'
            | 'RECONCILED_WITH_REGISTER'
            | 'REJECTED'
            | 'SUPERSEDED_STALE',
        ),
      );
    }

    const rows = await db
      .select()
      .from(academicCorrectionRequests)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(academicCorrectionRequests.createdAt));

    if (rows.length === 0) return [];

    const membershipIds = Array.from(new Set(rows.map((r) => r.seasonMembershipId)));
    const seasonIds = Array.from(new Set(rows.map((r) => r.seasonId)));
    const wbIds = Array.from(
      new Set(rows.map((r) => r.writebackId).filter((x): x is string => Boolean(x))),
    );

    const memberships = await db
      .select()
      .from(seasonMemberships)
      .where(inArray(seasonMemberships.id, membershipIds));
    const membershipById = new Map(memberships.map((m) => [m.id, m]));

    const seasons = await db
      .select({ id: placementSeasons.id, code: placementSeasons.code })
      .from(placementSeasons)
      .where(inArray(placementSeasons.id, seasonIds));
    const seasonCodeById = new Map(seasons.map((s) => [s.id, s.code]));

    const userIds = Array.from(
      new Set([
        ...memberships.map((m) => m.userId),
        ...rows.flatMap((r) => [r.reviewedByUserId, r.supersededByUserId]).filter((x): x is string => Boolean(x)),
      ]),
    );
    const userRows = await db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, userIds));
    const userNameById = new Map(userRows.map((u) => [u.id, u.fullName]));

    const profiles = await db
      .select()
      .from(studentProfiles)
      .where(inArray(studentProfiles.seasonMembershipId, membershipIds));
    const profileByMemId = new Map(profiles.map((p) => [p.seasonMembershipId, p]));

    const semRows = await db
      .select()
      .from(academicSemesterRecords)
      .where(inArray(academicSemesterRecords.seasonMembershipId, membershipIds));
    const semByMemId = new Map<string, Array<typeof academicSemesterRecords.$inferSelect>>();
    for (const sr of semRows) {
      const list = semByMemId.get(sr.seasonMembershipId) ?? [];
      list.push(sr);
      semByMemId.set(sr.seasonMembershipId, list);
    }

    const wbById = new Map<string, typeof writebackRecords.$inferSelect>();
    if (wbIds.length > 0) {
      const wbs = await db
        .select()
        .from(writebackRecords)
        .where(inArray(writebackRecords.id, wbIds));
      for (const wb of wbs) wbById.set(wb.id, wb);
    }

    const replacementsByOldId = await this.resolveReplacementsMap(db, rows);
    const impactedCache = new Map<
      string,
      Awaited<ReturnType<RecordsService['getImpactedDrives']>>
    >();
    const items: ReviewerCorrectionItem[] = [];
    for (const row of rows) {
      const mem = membershipById.get(row.seasonMembershipId);
      if (!mem) continue;
      const profile = profileByMemId.get(mem.id);
      const currentRegisterRevision = profile?.registerRevision ?? 0;
      const currentContactRevision = profile?.contactRevision ?? 0;
      const studentName = userNameById.get(mem.userId) ?? '';
      const memSemRows = semByMemId.get(mem.id) ?? [];
      const liveState = readCurrentFieldValueAndScale({
        fieldName: row.fieldName as CorrectionFieldName,
        semesterNumber: row.semesterNumber ?? null,
        userFullName: studentName,
        membershipBranch: mem.programmeBranch,
        profile,
        semRows: memSemRows,
      });

      const scaleDrifted =
        isScoreCorrectionField(row.fieldName as CorrectionFieldName) &&
        row.currentValueSnapshot !== null &&
        liveState.scale !== row.currentValueScaleSnapshot;
      const missingScaleBaseline =
        isScoreCorrectionField(row.fieldName as CorrectionFieldName) &&
        row.currentValueSnapshot !== null &&
        row.currentValueScaleSnapshot === null;
      const missingContactBaseline =
        isContactCorrectionField(row.fieldName as CorrectionFieldName) &&
        row.sourceContactRevision === null;
      const contactDrifted =
        isContactCorrectionField(row.fieldName as CorrectionFieldName) &&
        row.sourceContactRevision !== null &&
        currentContactRevision !== row.sourceContactRevision;
      const wb = row.writebackId ? wbById.get(row.writebackId) : undefined;
      const wbStale = evaluateWritebackStaleness({
        corr: row,
        wb,
        programmeType: mem.programmeType,
        currentRegisterRevision,
        currentContactRevision,
        semRows: memSemRows,
      });

      let impacted = impactedCache.get(mem.id);
      if (!impacted) {
        impacted = await this.getImpactedDrives(db, mem.id);
        impactedCache.set(mem.id, impacted);
      }

      const base = await this.toCorrectionItem(
        db,
        row,
        userNameById,
        wbById,
        replacementsByOldId,
      );
      const isOpen =
        row.status !== 'RECONCILED_WITH_REGISTER' &&
        row.status !== 'REJECTED' &&
        row.status !== 'SUPERSEDED_STALE';
      items.push({
        ...base,
        seasonCode: seasonCodeById.get(row.seasonId) ?? '',
        studentUserId: mem.userId,
        studentRollNumber: mem.rollNumber,
        studentFullName: studentName,
        programmeType: mem.programmeType,
        programmeBranch: mem.programmeBranch,
        currentLiveValue: liveState.value,
        currentLiveScoreScale: liveState.scale,
        currentRegisterRevision,
        currentContactRevision,
        isStaleSource:
          isOpen &&
          (currentRegisterRevision > row.sourceRegisterRevision ||
            scaleDrifted ||
            missingScaleBaseline ||
            contactDrifted ||
            missingContactBaseline),
        isWritebackStale: wbStale.isWritebackStale,
        staleReason:
          wbStale.staleReason ??
          (isOpen && missingContactBaseline
            ? 'This legacy contact correction lacks a recorded contact revision baseline. No contact revision change is confirmed; compare the current live contact value before deciding.'
            : isOpen &&
                missingScaleBaseline &&
                currentRegisterRevision === row.sourceRegisterRevision
              ? 'This legacy score correction lacks a recorded original score scale. No record revision change is confirmed; compare the original, live, and requested values before deciding.'
              : null),
        impactedDrives: impacted,
      });
    }

    // Order pending review first, then awaiting register sync, then terminal — oldest first within each group
    const statusRank: Record<string, number> = {
      SUBMITTED: 0,
      APPROVED_PENDING_REGISTER_SYNC: 1,
      RECONCILED_WITH_REGISTER: 2,
      REJECTED: 3,
      SUPERSEDED_STALE: 4,
    };
    return items.sort((a, b) => {
      const rankDiff = (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  async decideCorrection(
    actor: RequestAuthContext,
    correctionId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<ReviewerCorrectionItem> {
    assertUuid(correctionId, 'INVALID_CORRECTION_ID', 'Invalid correction request identifier.');
    const parsed = ReviewCorrectionDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid review decision payload.',
      );
    }
    const dto = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveAdminInTx(tx, actor, {
          entityType: 'academic_correction_request',
          entityId: correctionId,
          requestId,
        });

        // A10: Look up seasonId first, then lock placement_seasons FOR UPDATE before correction/member/profile.
        const [corrSeasonRef] = await tx
          .select({ seasonId: academicCorrectionRequests.seasonId })
          .from(academicCorrectionRequests)
          .where(eq(academicCorrectionRequests.id, correctionId))
          .limit(1);
        if (!corrSeasonRef) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'CORRECTION_NOT_FOUND',
            'Correction request was not found.',
          );
        }
        await tx.execute(
          sql`SELECT "id" FROM "app"."placement_seasons" WHERE "id" = ${corrSeasonRef.seasonId} FOR UPDATE`,
        );

        const lockedRes = await tx.execute<{ id: string }>(
          sql`SELECT "id" FROM "app"."academic_correction_requests" WHERE "id" = ${correctionId} FOR UPDATE`,
        );
      if (!lockedRes.rows[0]) {
        throw new AccessError(
          HttpStatus.NOT_FOUND,
          'CORRECTION_NOT_FOUND',
          'Correction request was not found.',
        );
      }

      const [corr] = await tx
        .select()
        .from(academicCorrectionRequests)
        .where(eq(academicCorrectionRequests.id, correctionId))
        .limit(1);
      if (!corr) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'CORRECTION_NOT_FOUND', 'Correction request was not found.');
      }

      // Lock order: academic_correction_requests -> season_memberships -> student_profiles
      await tx.execute(
        sql`SELECT "id" FROM "app"."season_memberships" WHERE "id" = ${corr.seasonMembershipId} FOR UPDATE`,
      );
      const [mem] = await tx
        .select()
        .from(seasonMemberships)
        .where(eq(seasonMemberships.id, corr.seasonMembershipId))
        .limit(1);
      if (!mem) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'RECORD_NOT_FOUND', 'Student membership not found.');
      }

      // CONFIRMED hard ban: reviewer may NEVER decide their own correction request
      if (actor.userId === mem.userId || actor.userId === corr.requestedByUserId) {
        throw new DenialWithAuditError(
          new AccessError(
            HttpStatus.FORBIDDEN,
            'SELF_ACTION_FORBIDDEN',
            'You cannot review or approve a correction request for your own record.',
          ),
          {
            seasonId: corr.seasonId,
            actorUserId: actor.userId,
            actingRoleContext: actor.activeRoleContext,
            targetStudentUserId: mem.userId,
            entityType: 'academic_correction_request',
            entityId: corr.id,
            action: 'SELF_ACTION_DENIED',
            reason: 'Reviewer attempted to decide own academic correction request.',
            requestId,
          },
        );
      }

      if (corr.status !== 'SUBMITTED') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'CORRECTION_ALREADY_DECIDED',
          'This correction request has already been reviewed.',
        );
      }

      if (corr.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'This request was updated in another session. Reload the queue before deciding.',
        );
      }

      await tx.execute(
        sql`SELECT "season_membership_id" FROM "app"."student_profiles" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
      );
      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const currentRegisterRevision = profile?.registerRevision ?? 0;
      const currentContactRevision = profile?.contactRevision ?? 0;
      const [userRow] = await tx
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, mem.userId))
        .limit(1);
      const semRowsForStale = await tx
        .select()
        .from(academicSemesterRecords)
        .where(eq(academicSemesterRecords.seasonMembershipId, mem.id));
      const liveAtDecision = readCurrentFieldValueAndScale({
        fieldName: corr.fieldName as CorrectionFieldName,
        semesterNumber: corr.semesterNumber ?? null,
        userFullName: userRow?.fullName ?? '',
        membershipBranch: mem.programmeBranch,
        profile,
        semRows: semRowsForStale,
      });
      const fieldName = corr.fieldName as CorrectionFieldName;
      const scaleChanged =
        isScoreCorrectionField(fieldName) &&
        corr.currentValueSnapshot !== null &&
        liveAtDecision.scale !== corr.currentValueScaleSnapshot;
      const missingScaleBaseline =
        isScoreCorrectionField(fieldName) &&
        corr.currentValueSnapshot !== null &&
        corr.currentValueScaleSnapshot === null;
      const missingContactBaseline =
        isContactCorrectionField(fieldName) && corr.sourceContactRevision === null;
      const contactChangedSinceSubmit =
        isContactCorrectionField(fieldName) &&
        corr.sourceContactRevision !== null &&
        currentContactRevision !== corr.sourceContactRevision;
      const isStale =
        currentRegisterRevision > corr.sourceRegisterRevision ||
        scaleChanged ||
        missingScaleBaseline ||
        contactChangedSinceSubmit ||
        missingContactBaseline;

      // RA-02: Bind every approval to the exact live revisions & scale displayed to the reviewer.
      // A generic acknowledgeStaleSource checkbox can NEVER authorize unseen concurrent drift.
      if (dto.decision === 'APPROVE') {
        if (dto.expectedRegisterRevision === undefined) {
          throw new AccessError(
            HttpStatus.BAD_REQUEST,
            'VALIDATION_ERROR',
            'Reload the queue before approving so the displayed academic register revision is verified.',
          );
        }
        if (dto.expectedRegisterRevision !== currentRegisterRevision) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_SOURCE_REVISION',
            `The official academic register moved from revision ${dto.expectedRegisterRevision} to revision ${currentRegisterRevision} while this review was open. Reload the queue and review the fresh academic record before approving.`,
          );
        }
        if (isContactCorrectionField(fieldName)) {
          if (dto.expectedContactRevision === undefined) {
            throw new AccessError(
              HttpStatus.BAD_REQUEST,
              'VALIDATION_ERROR',
              'Reload the queue before approving so the displayed contact revision is verified.',
            );
          }
          if (dto.expectedContactRevision !== currentContactRevision) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_SOURCE_REVISION',
              `Contact details changed from contact revision ${dto.expectedContactRevision} to revision ${currentContactRevision} while this review was open. Reload the queue and inspect the latest contact details before approving.`,
            );
          }
        }
        if (isScoreCorrectionField(fieldName)) {
          if (dto.expectedLiveScoreScale === undefined) {
            throw new AccessError(
              HttpStatus.BAD_REQUEST,
              'VALIDATION_ERROR',
              'Reload the queue before approving so the displayed live score scale is verified.',
            );
          }
          if (dto.expectedLiveScoreScale !== liveAtDecision.scale) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'STALE_SOURCE_REVISION',
              'The live recorded score scale changed while this review was open. Reload the queue and compare the fresh scale before approving.',
            );
          }
        }
        if (isStale && !dto.acknowledgeStaleSource) {
          const hasConfirmedRecordDrift =
            currentRegisterRevision > corr.sourceRegisterRevision ||
            contactChangedSinceSubmit ||
            (scaleChanged && !missingScaleBaseline);
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_SOURCE_REVISION',
            missingContactBaseline && !hasConfirmedRecordDrift
              ? 'This legacy contact correction lacks a recorded contact revision baseline. No contact change is confirmed; review the current live contact value and confirm before approving.'
              : missingScaleBaseline && !hasConfirmedRecordDrift
                ? 'This legacy score correction lacks a recorded original score scale. No record revision change is confirmed; review the original, live, and requested values and confirm before approving.'
                : contactChangedSinceSubmit
                  ? 'Contact details changed since this request was submitted. Review the latest contact value and confirm before approving.'
                  : 'The official academic register or score scale changed since this request was submitted. Review the latest value and confirm before approving.',
          );
        }
      }

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());
      const impacted = await this.getImpactedDrives(tx, mem.id);

      let writebackId: string | null = null;
      const nextStatus =
        dto.decision === 'APPROVE'
          ? ('APPROVED_PENDING_REGISTER_SYNC' as const)
          : ('REJECTED' as const);

      if (dto.decision === 'APPROVE') {
        const wbKey = `WB-CORR-${corr.id}`;
        await tx
          .insert(writebackRecords)
          .values({
            writebackIdempotencyKey: wbKey,
            seasonId: corr.seasonId,
            seasonMembershipId: mem.id,
            entityType: 'ACADEMIC_CORRECTION',
            entityId: corr.id,
            payloadDelta: {
              field_name: corr.fieldName,
              semester_number: corr.semesterNumber,
              score_scale: corr.scoreScale,
              current_value_scale_snapshot: corr.currentValueScaleSnapshot,
              proposed_value: corr.proposedValue,
              source_register_revision: corr.sourceRegisterRevision,
              source_contact_revision: isContactCorrectionField(corr.fieldName as CorrectionFieldName)
                ? currentContactRevision
                : null,
            },
            evidenceRef: corr.evidenceRef,
            verifiedByUserId: actor.userId,
            verifiedAt: effectiveAt,
            expectedRegisterRev: currentRegisterRevision,
            status: 'PENDING_WRITEBACK',
          })
          .onConflictDoNothing({ target: writebackRecords.writebackIdempotencyKey });

        const [wb] = await tx
          .select()
          .from(writebackRecords)
          .where(eq(writebackRecords.writebackIdempotencyKey, wbKey))
          .limit(1);
        writebackId = wb?.id ?? null;
      }

      const [updated] = await tx
        .update(academicCorrectionRequests)
        .set({
          status: nextStatus,
          reviewedByUserId: actor.userId,
          reviewReason: dto.reviewReason,
          reviewedAt: effectiveAt,
          writebackId,
          version: corr.version + 1,
          updatedAt: effectiveAt,
        })
        .where(eq(academicCorrectionRequests.id, corr.id))
        .returning();

      await tx.insert(auditEvents).values({
        seasonId: corr.seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'ADMIN',
        targetStudentUserId: mem.userId,
        entityType: 'academic_correction_request',
        entityId: corr.id,
        action:
          dto.decision === 'APPROVE'
            ? 'ACADEMIC_CORRECTION_APPROVED_PENDING_SYNC'
            : 'ACADEMIC_CORRECTION_REJECTED',
        reason: dto.reviewReason,
        metadataRedacted: {
          field_name: corr.fieldName,
          stale_source_acknowledged: Boolean(isStale && dto.acknowledgeStaleSource),
          source_register_revision: corr.sourceRegisterRevision,
          register_revision_at_decision: currentRegisterRevision,
          expected_register_revision_seen: dto.expectedRegisterRevision ?? null,
          source_contact_revision: corr.sourceContactRevision,
          contact_revision_at_decision: isContactCorrectionField(fieldName)
            ? currentContactRevision
            : null,
          expected_contact_revision_seen: dto.expectedContactRevision ?? null,
          expected_live_score_scale_seen: isScoreCorrectionField(fieldName)
            ? (dto.expectedLiveScoreScale ?? null)
            : null,
          missing_contact_baseline: missingContactBaseline,
          missing_scale_baseline: missingScaleBaseline,
          impacted_role_codes: impacted.map((d) => d.roleCode),
        },
        requestId,
      });

      const queueRows = await this.buildSingleReviewerItem(tx, updated!, mem, profile);
      return queueRows;
      }),
    );
  }

  async acknowledgeWriteback(
    actor: RequestAuthContext,
    correctionId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ item: ReviewerCorrectionItem; idempotentReplay: boolean }> {
    assertUuid(correctionId, 'INVALID_CORRECTION_ID', 'Invalid correction request identifier.');
    const parsed = AcknowledgeWritebackSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid register acknowledgement payload.',
      );
    }
    const dto = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveAdminInTx(tx, actor, {
          entityType: 'academic_correction_request',
          entityId: correctionId,
          requestId,
        });

        // A10: Lock placement_seasons FOR UPDATE before academic_correction_requests/member/profile
        const [ackSeasonRef] = await tx
          .select({ seasonId: academicCorrectionRequests.seasonId })
          .from(academicCorrectionRequests)
          .where(eq(academicCorrectionRequests.id, correctionId))
          .limit(1);
        if (!ackSeasonRef) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'CORRECTION_NOT_FOUND',
            'Correction request was not found.',
          );
        }
        await tx.execute(
          sql`SELECT "id" FROM "app"."placement_seasons" WHERE "id" = ${ackSeasonRef.seasonId} FOR UPDATE`,
        );

        await tx.execute(
          sql`SELECT "id" FROM "app"."academic_correction_requests" WHERE "id" = ${correctionId} FOR UPDATE`,
        );
      const [corr] = await tx
        .select()
        .from(academicCorrectionRequests)
        .where(eq(academicCorrectionRequests.id, correctionId))
        .limit(1);
      if (!corr) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'CORRECTION_NOT_FOUND', 'Correction request was not found.');
      }

      // Lock order: academic_correction_requests -> season_memberships -> student_profiles
      await tx.execute(
        sql`SELECT "id" FROM "app"."season_memberships" WHERE "id" = ${corr.seasonMembershipId} FOR UPDATE`,
      );
      const [mem] = await tx
        .select()
        .from(seasonMemberships)
        .where(eq(seasonMemberships.id, corr.seasonMembershipId))
        .limit(1);
      if (!mem) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'RECORD_NOT_FOUND', 'Student membership not found.');
      }

      if (actor.userId === mem.userId || actor.userId === corr.requestedByUserId) {
        throw new DenialWithAuditError(
          new AccessError(
            HttpStatus.FORBIDDEN,
            'SELF_ACTION_FORBIDDEN',
            'You cannot reconcile a correction affecting your own record.',
          ),
          {
            seasonId: corr.seasonId,
            actorUserId: actor.userId,
            actingRoleContext: 'ADMIN',
            targetStudentUserId: mem.userId,
            entityType: 'academic_correction_request',
            entityId: corr.id,
            action: 'SELF_ACTION_DENIED',
            reason: 'Reviewer attempted to acknowledge own academic correction writeback.',
            requestId,
          },
        );
      }

      if (!corr.writebackId) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_STATE',
          'No pending register writeback exists for this correction request.',
        );
      }

      await tx.execute(
        sql`SELECT "id" FROM "app"."writeback_records" WHERE "id" = ${corr.writebackId} FOR UPDATE`,
      );
      const [wb] = await tx
        .select()
        .from(writebackRecords)
        .where(eq(writebackRecords.id, corr.writebackId))
        .limit(1);
      if (!wb) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'WRITEBACK_NOT_FOUND', 'Writeback envelope missing.');
      }

      if (wb.writebackIdempotencyKey !== dto.writebackIdempotencyKey) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'WRITEBACK_KEY_MISMATCH',
          'The supplied register reference key does not match this approved correction.',
        );
      }

      // Bind acknowledgement strictly to this correction, student membership, and season
      if (
        wb.entityType !== 'ACADEMIC_CORRECTION' ||
        wb.entityId !== corr.id ||
        wb.seasonMembershipId !== mem.id ||
        wb.seasonId !== corr.seasonId
      ) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'WRITEBACK_BINDING_MISMATCH',
          'The register update reference does not belong to this correction request.',
        );
      }

      // Idempotent acknowledgement replay
      if (corr.status === 'RECONCILED_WITH_REGISTER') {
        if (
          wb.ackId === dto.ackId &&
          wb.acknowledgedRegisterRev === dto.acknowledgedRegisterRev
        ) {
          const [profile] = await tx
            .select()
            .from(studentProfiles)
            .where(eq(studentProfiles.seasonMembershipId, mem.id))
            .limit(1);
          return {
            item: await this.buildSingleReviewerItem(tx, corr, mem, profile),
            idempotentReplay: true,
          };
        }
        throw new AccessError(
          HttpStatus.CONFLICT,
          'ACK_CONFLICT',
          'This correction was already confirmed with a different reference or revision.',
        );
      }

      if (corr.status !== 'APPROVED_PENDING_REGISTER_SYNC') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_STATE',
          'Only approved corrections awaiting register confirmation can be updated.',
        );
      }
      if (wb.status !== 'PENDING_WRITEBACK' && wb.status !== 'DISPATCHED_UNACKNOWLEDGED') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_WRITEBACK_STATUS',
          'This register update is flagged or blocked and cannot be confirmed automatically.',
        );
      }

      // Verify stored outbound payload matches the immutable approved correction fields
      const delta = wb.payloadDelta ?? {};
      const deltaSemester =
        delta.semester_number === undefined ? null : (delta.semester_number as number | null);
      const deltaScale =
        delta.score_scale === undefined ? null : (delta.score_scale as string | null);
      if (
        delta.field_name !== corr.fieldName ||
        deltaSemester !== (corr.semesterNumber ?? null) ||
        deltaScale !== (corr.scoreScale ?? null) ||
        String(delta.proposed_value ?? '') !== corr.proposedValue
      ) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'WRITEBACK_PAYLOAD_MISMATCH',
          'The queued register update payload does not match the approved correction request.',
        );
      }

      if (corr.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'This record changed in another session. Reload before confirming the register update.',
        );
      }

      // Strict consistent lock order: academic_correction_requests -> writeback_records -> season_memberships -> student_profiles -> academic_semester_records
      await tx.execute(
        sql`SELECT "id" FROM "app"."season_memberships" WHERE "id" = ${mem.id} FOR UPDATE`,
      );
      const [lockedMem] = await tx
        .select()
        .from(seasonMemberships)
        .where(eq(seasonMemberships.id, mem.id))
        .limit(1);

      await tx.execute(
        sql`SELECT "season_membership_id" FROM "app"."student_profiles" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
      );
      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const currentRev = profile?.registerRevision ?? 0;
      const currentContactRev = profile?.contactRevision ?? 0;

      // Reject out-of-order / stale acknowledgements even when writeback key matches and rev > currentRev
      if (wb.expectedRegisterRev === null || currentRev !== wb.expectedRegisterRev) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'REGISTER_STATE_CHANGED',
          `The official record moved from revision ${wb.expectedRegisterRev ?? 'unknown'} to revision ${currentRev} after approval. Use stale recovery to close or reissue this request before updating.`,
        );
      }

      const fieldName = corr.fieldName as CorrectionFieldName;
      if (isContactCorrectionField(fieldName)) {
        const expectedContactRev =
          typeof delta.source_contact_revision === 'number'
            ? delta.source_contact_revision
            : null;
        if (expectedContactRev === null) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'REGISTER_STATE_CHANGED',
            'This approved contact correction predates contact revision tracking and lacks a verified contact baseline. Use stale recovery to review the latest contact details and reissue or close before updating.',
          );
        }
        if (currentContactRev !== expectedContactRev) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'REGISTER_STATE_CHANGED',
            `Contact details changed after approval (contact revision ${expectedContactRev} → ${currentContactRev}). Use stale recovery to review the latest registration contact values before updating.`,
          );
        }
      }

      if (dto.acknowledgedRegisterRev <= currentRev) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'STALE_REGISTER_REVISION',
          `Confirmed revision must exceed the current official revision (${currentRev}).`,
        );
      }

      if (
        (fieldName === 'tenth_score' ||
          fieldName === 'twelfth_score' ||
          fieldName === 'ug_cgpa') &&
        !corr.scoreScale
      ) {
        throw new AccessError(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_ERROR',
          'Missing explicit score scale on approved score correction.',
        );
      }
      let existingSemRows: Array<typeof academicSemesterRecords.$inferSelect> = [];
      if (fieldName === 'semester_cgpa') {
        if (!corr.semesterNumber) {
          throw new AccessError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Missing semester number.');
        }
        await tx.execute(
          sql`SELECT "id" FROM "app"."academic_semester_records" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
        );
        existingSemRows = await tx
          .select()
          .from(academicSemesterRecords)
          .where(eq(academicSemesterRecords.seasonMembershipId, mem.id));

        // Guard against semester-level out-of-order records even if student_profiles revision lagged
        const maxRevForTargetSem = existingSemRows
          .filter(
            (r) =>
              r.programmeType === mem.programmeType && r.semesterNumber === corr.semesterNumber,
          )
          .reduce((max, r) => Math.max(max, r.registerRevision), 0);

        if (
          maxRevForTargetSem > wb.expectedRegisterRev ||
          maxRevForTargetSem >= dto.acknowledgedRegisterRev
        ) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'STALE_REGISTER_REVISION',
            `A newer verified record (Rev ${maxRevForTargetSem}) already exists for Semester ${corr.semesterNumber}.`,
          );
        }
      }

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());

      // Apply strictly to the authoritative record tables (preserving earlier semester rows,
      // registration_receipt_snapshot, application_versions, and approved rosters untouched!)
      if (fieldName === 'semester_cgpa') {
        const currentLatest = existingSemRows.find((r) => r.isLatest);
        const highestExistingSem =
          currentLatest?.semesterNumber ??
          existingSemRows.reduce((max, r) => Math.max(max, r.semesterNumber), 0);
        // Only promote `isLatest = true` when correcting the latest or a newer semester;
        // correcting an earlier semester preserves the higher semester as the latest CGPA!
        const shouldBecomeLatest =
          !currentLatest || corr.semesterNumber! >= highestExistingSem;

        if (shouldBecomeLatest && currentLatest) {
          await tx
            .update(academicSemesterRecords)
            .set({ isLatest: false })
            .where(
              and(
                eq(academicSemesterRecords.seasonMembershipId, mem.id),
                eq(academicSemesterRecords.isLatest, true),
              ),
            );
        }
        await tx.insert(academicSemesterRecords).values({
          seasonMembershipId: mem.id,
          programmeType: mem.programmeType,
          semesterNumber: corr.semesterNumber!,
          cgpaValue: corr.proposedValue,
          registerRevision: dto.acknowledgedRegisterRev,
          isLatest: shouldBecomeLatest,
          verifiedByUserId: actor.userId,
          verifiedAt: effectiveAt,
        });
      } else if (fieldName === 'full_name') {
        await tx
          .update(users)
          .set({ fullName: corr.proposedValue, updatedAt: effectiveAt })
          .where(eq(users.id, mem.userId));
      } else if (fieldName === 'programme_branch') {
        await tx
          .update(seasonMemberships)
          .set({ programmeBranch: corr.proposedValue, updatedAt: effectiveAt })
          .where(eq(seasonMemberships.id, mem.id));
      }

      const profileUpdates: Partial<typeof studentProfiles.$inferInsert> = {
        registerRevision: dto.acknowledgedRegisterRev,
        lastSyncedAt: effectiveAt,
        updatedAt: effectiveAt,
      };
      if (fieldName === 'has_active_backlog') {
        profileUpdates.hasActiveBacklog = corr.proposedValue === 'true';
      } else if (fieldName === 'tenth_score') {
        profileUpdates.tenthScore = corr.proposedValue;
        profileUpdates.tenthScoreScale = corr.scoreScale!;
      } else if (fieldName === 'twelfth_score') {
        profileUpdates.twelfthScore = corr.proposedValue;
        profileUpdates.twelfthScoreScale = corr.scoreScale!;
      } else if (fieldName === 'ug_cgpa') {
        profileUpdates.ugCgpa = corr.proposedValue;
        profileUpdates.ugScoreScale = corr.scoreScale!;
      } else if (fieldName === 'personal_email') {
        profileUpdates.personalEmail = corr.proposedValue;
        profileUpdates.contactRevision = currentContactRev + 1;
      } else if (fieldName === 'contact_number') {
        profileUpdates.contactNumber = corr.proposedValue;
        profileUpdates.contactRevision = currentContactRev + 1;
      }

      if (isContactCorrectionField(fieldName) && lockedMem) {
        // Shared concurrency token (PM-10): advancing season_memberships.version prevents
        // stale open Season Registration tabs from overwriting confirmed contact corrections.
        await tx
          .update(seasonMemberships)
          .set({ version: lockedMem.version + 1, updatedAt: effectiveAt })
          .where(eq(seasonMemberships.id, lockedMem.id));
      }

      if (profile) {
        await tx
          .update(studentProfiles)
          .set(profileUpdates)
          .where(eq(studentProfiles.seasonMembershipId, mem.id));
      } else {
        await tx.insert(studentProfiles).values({
          seasonMembershipId: mem.id,
          ...profileUpdates,
        });
      }

      await tx
        .update(writebackRecords)
        .set({
          status: 'RECONCILED_ACKNOWLEDGED',
          ackId: dto.ackId,
          acknowledgedRegisterRev: dto.acknowledgedRegisterRev,
          acknowledgedAt: effectiveAt,
          updatedAt: effectiveAt,
        })
        .where(eq(writebackRecords.id, wb.id));

      const [updatedCorr] = await tx
        .update(academicCorrectionRequests)
        .set({
          status: 'RECONCILED_WITH_REGISTER',
          registerRevisionAcked: dto.acknowledgedRegisterRev,
          version: corr.version + 1,
          updatedAt: effectiveAt,
        })
        .where(eq(academicCorrectionRequests.id, corr.id))
        .returning();

      const impacted = await this.getImpactedDrives(tx, mem.id);

      // A05 / A11: Advance monotonic season academic_change_seq and flag active roster_entries
      // for academic revalidation when an individual academic correction is reconciled
      // (contact-only updates do not invalidate academic eligibility).
      if (!isContactCorrectionField(fieldName)) {
        await tx
          .update(placementSeasons)
          .set({
            academicChangeSeq: sql`${placementSeasons.academicChangeSeq} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(placementSeasons.id, corr.seasonId));

        await tx.execute(
          sql`SELECT "id" FROM "app"."roster_entries" WHERE "season_membership_id" = ${mem.id} ORDER BY "id" FOR UPDATE`,
        );
        const activeRosters = await tx
          .select({
            id: rosterEntries.id,
            driveRoleId: rosterEntries.driveRoleId,
            status: rosterEntries.status,
            staleReasonTypes: rosterEntries.staleReasonTypes,
            version: rosterEntries.version,
          })
          .from(rosterEntries)
          .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
          .innerJoin(drives, eq(drives.id, driveRoles.driveId))
          .where(
            and(
              eq(rosterEntries.seasonMembershipId, mem.id),
              ne(drives.status, 'CANCELLED'),
              ne(driveRoles.status, 'CANCELLED'),
              inArray(rosterEntries.status, [
                'ELIGIBLE_APPROVED',
                'NEEDS_REVIEW',
                'ELIGIBLE_FLAGGED_FOR_REVIEW',
              ]),
            ),
          );

        for (const rr of activeRosters) {
          const nextReasonTypes = Array.from(
            new Set([...(rr.staleReasonTypes ?? []), 'ACADEMIC_CORRECTION']),
          );
          await tx
            .update(rosterEntries)
            .set({
              staleSyncPending: true,
              staleReasonTypes: nextReasonTypes,
              flagReason: `Academic correction reconciled (${corr.fieldName}, rev ${dto.acknowledgedRegisterRev}) — review required`,
              version: rr.version + 1,
              updatedAt: effectiveAt,
            })
            .where(eq(rosterEntries.id, rr.id));
          await tx.insert(eligibilityReviewEvents).values({
            rosterEntryId: rr.id,
            driveRoleId: rr.driveRoleId,
            seasonMembershipId: mem.id,
            previousStatus: rr.status,
            newStatus: rr.status,
            action: 'MARKED_STALE_ACADEMIC_CORRECTION',
            actorUserId: actor.userId,
            actingRoleContext: 'ADMIN',
            reason: `Individual academic correction ${corr.id} (${corr.fieldName}) reconciled to rev ${dto.acknowledgedRegisterRev}. Revalidation required; no automatic rejection or email.`,
            sourceRevision: `CORR-${dto.acknowledgedRegisterRev}`,
            createdAt: effectiveAt,
          });
        }
      }

      await tx.insert(auditEvents).values({
        seasonId: corr.seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'ADMIN',
        targetStudentUserId: mem.userId,
        entityType: 'academic_correction_request',
        entityId: corr.id,
        action: 'ACADEMIC_CORRECTION_RECONCILED',
        metadataRedacted: {
          field_name: corr.fieldName,
          acknowledged_register_rev: dto.acknowledgedRegisterRev,
          impacted_role_codes: impacted.map((d) => d.roleCode),
        },
        requestId,
      });

      const [updatedProfile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const [updatedMem] = await tx
        .select()
        .from(seasonMemberships)
        .where(eq(seasonMemberships.id, mem.id))
        .limit(1);

      return {
        item: await this.buildSingleReviewerItem(tx, updatedCorr!, updatedMem ?? mem, updatedProfile),
        idempotentReplay: false,
      };
      }),
    );
  }

  async resolveStaleCorrection(
    actor: RequestAuthContext,
    correctionId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ closedItem: ReviewerCorrectionItem; replacementItem: ReviewerCorrectionItem | null }> {
    assertUuid(correctionId, 'INVALID_CORRECTION_ID', 'Invalid correction request identifier.');
    const parsed = ResolveStaleCorrectionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid stale-recovery payload.',
      );
    }
    const dto = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveAdminInTx(tx, actor, {
          entityType: 'academic_correction_request',
          entityId: correctionId,
          requestId,
        });

        // A10: Lock placement_seasons FOR UPDATE first
        const [staleSeasonRef] = await tx
          .select({ seasonId: academicCorrectionRequests.seasonId })
          .from(academicCorrectionRequests)
          .where(eq(academicCorrectionRequests.id, correctionId))
          .limit(1);
        if (!staleSeasonRef) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'CORRECTION_NOT_FOUND',
            'Correction request was not found.',
          );
        }
        await tx.execute(
          sql`SELECT "id" FROM "app"."placement_seasons" WHERE "id" = ${staleSeasonRef.seasonId} FOR UPDATE`,
        );

        // Consistent lock order: placement_seasons -> academic_correction_requests -> writeback_records -> season_memberships -> student_profiles -> academic_semester_records
      await tx.execute(
        sql`SELECT "id" FROM "app"."academic_correction_requests" WHERE "id" = ${correctionId} FOR UPDATE`,
      );
      const [corr] = await tx
        .select()
        .from(academicCorrectionRequests)
        .where(eq(academicCorrectionRequests.id, correctionId))
        .limit(1);
      if (!corr) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'CORRECTION_NOT_FOUND', 'Correction request was not found.');
      }

      if (!corr.writebackId) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_STATE',
          'No pending register writeback exists for this correction request.',
        );
      }

      await tx.execute(
        sql`SELECT "id" FROM "app"."writeback_records" WHERE "id" = ${corr.writebackId} FOR UPDATE`,
      );
      const [wb] = await tx
        .select()
        .from(writebackRecords)
        .where(eq(writebackRecords.id, corr.writebackId))
        .limit(1);
      if (!wb) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'WRITEBACK_NOT_FOUND', 'Writeback envelope missing.');
      }

      await tx.execute(
        sql`SELECT "id" FROM "app"."season_memberships" WHERE "id" = ${corr.seasonMembershipId} FOR UPDATE`,
      );
      const [mem] = await tx
        .select()
        .from(seasonMemberships)
        .where(eq(seasonMemberships.id, corr.seasonMembershipId))
        .limit(1);
      if (!mem) {
        throw new AccessError(HttpStatus.NOT_FOUND, 'RECORD_NOT_FOUND', 'Student membership not found.');
      }

      if (actor.userId === mem.userId || actor.userId === corr.requestedByUserId) {
        throw new DenialWithAuditError(
          new AccessError(
            HttpStatus.FORBIDDEN,
            'SELF_ACTION_FORBIDDEN',
            'You cannot resolve or reissue a correction affecting your own record.',
          ),
          {
            seasonId: corr.seasonId,
            actorUserId: actor.userId,
            actingRoleContext: 'ADMIN',
            targetStudentUserId: mem.userId,
            entityType: 'academic_correction_request',
            entityId: corr.id,
            action: 'SELF_ACTION_DENIED',
            reason: 'Reviewer attempted to resolve own stale correction request.',
            requestId,
          },
        );
      }

      if (corr.status !== 'APPROVED_PENDING_REGISTER_SYNC') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_STATE',
          'Only approved corrections awaiting register confirmation can use stale recovery.',
        );
      }
      if (wb.status !== 'PENDING_WRITEBACK' && wb.status !== 'DISPATCHED_UNACKNOWLEDGED') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'INVALID_WRITEBACK_STATUS',
          'This register update is already closed or reconciled.',
        );
      }
      if (corr.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'This request changed in another session. Reload before resolving.',
        );
      }

      await tx.execute(
        sql`SELECT "season_membership_id" FROM "app"."student_profiles" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
      );
      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const fieldName = corr.fieldName as CorrectionFieldName;
      if (fieldName === 'semester_cgpa') {
        await tx.execute(
          sql`SELECT "id" FROM "app"."academic_semester_records" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
        );
      }
      const semRows = await tx
        .select()
        .from(academicSemesterRecords)
        .where(eq(academicSemesterRecords.seasonMembershipId, mem.id));

      const currentRegisterRevision = profile?.registerRevision ?? 0;
      const currentContactRevision = profile?.contactRevision ?? 0;
      const staleness = evaluateWritebackStaleness({
        corr,
        wb,
        programmeType: mem.programmeType,
        currentRegisterRevision,
        currentContactRevision,
        semRows,
      });
      if (!staleness.isWritebackStale) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'NOT_STALE',
          'This pending update matches the current official record revision and can be confirmed directly instead of closing as stale.',
        );
      }

      const [studentUser] = await tx
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, mem.userId))
        .limit(1);
      const freshLive = readCurrentFieldValueAndScale({
        fieldName,
        semesterNumber: corr.semesterNumber ?? null,
        userFullName: studentUser?.fullName ?? '',
        membershipBranch: mem.programmeBranch,
        profile,
        semRows,
      });

      if (
        dto.action === 'REISSUE_PENDING_APPROVAL' &&
        isUnchangedCorrectionValue({
          fieldName,
          currentValue: freshLive.value,
          currentScale: freshLive.scale,
          proposedValue: corr.proposedValue,
          proposedScale: corr.scoreScale ?? null,
        })
      ) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'NO_CHANGE_NEEDED',
          'The fresh official record already matches the requested value and scale. Use Close Stale Update instead of reissuing.',
        );
      }

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());

      // Close the obsolete pending writeback envelope without overwriting its original key or payload
      await tx
        .update(writebackRecords)
        .set({
          status: 'CONFLICT_REJECTED',
          lastErrorCode:
            dto.action === 'CLOSE_STALE'
              ? 'STALE_CLOSED_BY_ADMIN'
              : 'STALE_SUPERSEDED_FOR_REISSUE',
          updatedAt: effectiveAt,
        })
        .where(eq(writebackRecords.id, wb.id));

      // Close old row first so `uq_academic_correction_active_field` releases inside this transaction
      const [closedRow] = await tx
        .update(academicCorrectionRequests)
        .set({
          status: 'SUPERSEDED_STALE',
          supersededByUserId: actor.userId,
          supersededReason: dto.resolutionReason,
          supersededAt: effectiveAt,
          version: corr.version + 1,
          updatedAt: effectiveAt,
        })
        .where(eq(academicCorrectionRequests.id, corr.id))
        .returning();

      let replacementRow: typeof academicCorrectionRequests.$inferSelect | null = null;
      if (dto.action === 'REISSUE_PENDING_APPROVAL') {
        const reissueKey = `corr_reissue_${randomUUID().replaceAll('-', '')}`;
        const reissueHash = sha256Hex(
          canonicalizeCorrectionPayload({
            seasonId: corr.seasonId,
            userId: corr.requestedByUserId,
            fieldName,
            semesterNumber: corr.semesterNumber ?? null,
            scoreScale: corr.scoreScale ?? null,
            proposedValue: corr.proposedValue,
            reason: corr.reason,
            evidenceRef: corr.evidenceRef ?? null,
          }),
        );

        const [inserted] = await tx
          .insert(academicCorrectionRequests)
          .values({
            seasonId: corr.seasonId,
            seasonMembershipId: mem.id,
            requestedByUserId: corr.requestedByUserId,
            fieldName,
            semesterNumber: corr.semesterNumber ?? null,
            scoreScale: corr.scoreScale ?? null,
            sourceRegisterRevision: currentRegisterRevision,
            sourceContactRevision: isContactCorrectionField(fieldName)
              ? currentContactRevision
              : null,
            currentValueSnapshot: freshLive.value,
            currentValueScaleSnapshot: freshLive.scale,
            proposedValue: corr.proposedValue,
            reason: corr.reason,
            evidenceRef: corr.evidenceRef ?? null,
            idempotencyKey: reissueKey,
            payloadSha256: reissueHash,
            status: 'SUBMITTED',
            createdAt: effectiveAt,
            updatedAt: effectiveAt,
          })
          .returning();
        replacementRow = inserted ?? null;

        // Keep superseded_by_correction_id null on the terminal row so the DB trigger has zero
        // exceptions to terminal immutability; the replacement ID is stored atomically in audit_events.
      }

      await tx.insert(auditEvents).values({
        seasonId: corr.seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'ADMIN',
        targetStudentUserId: mem.userId,
        entityType: 'academic_correction_request',
        entityId: corr.id,
        action:
          dto.action === 'CLOSE_STALE'
            ? 'ACADEMIC_CORRECTION_STALE_CLOSED'
            : 'ACADEMIC_CORRECTION_STALE_REISSUED',
        reason: dto.resolutionReason,
        metadataRedacted: {
          field_name: corr.fieldName,
          old_writeback_key: wb.writebackIdempotencyKey,
          expected_register_rev: wb.expectedRegisterRev,
          current_register_rev: currentRegisterRevision,
          current_contact_rev: currentContactRevision,
          stale_reason: staleness.staleReason,
          replacement_correction_id: replacementRow?.id ?? null,
        },
        requestId,
      });

      return {
        closedItem: await this.buildSingleReviewerItem(tx, closedRow!, mem, profile),
        replacementItem: replacementRow
          ? await this.buildSingleReviewerItem(tx, replacementRow, mem, profile)
          : null,
      };
      }),
    );
  }

  private async buildSingleReviewerItem(
    tx: TxDb,
    corr: typeof academicCorrectionRequests.$inferSelect,
    mem: typeof seasonMemberships.$inferSelect,
    profile: typeof studentProfiles.$inferSelect | undefined,
  ): Promise<ReviewerCorrectionItem> {
    const [season] = await tx
      .select({ code: placementSeasons.code })
      .from(placementSeasons)
      .where(eq(placementSeasons.id, corr.seasonId))
      .limit(1);

    const userIds = [mem.userId];
    if (corr.reviewedByUserId && !userIds.includes(corr.reviewedByUserId)) {
      userIds.push(corr.reviewedByUserId);
    }
    if (corr.supersededByUserId && !userIds.includes(corr.supersededByUserId)) {
      userIds.push(corr.supersededByUserId);
    }
    const userRows = await tx
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, userIds));
    const userNameById = new Map(userRows.map((u) => [u.id, u.fullName]));

    const wbById = new Map<string, typeof writebackRecords.$inferSelect>();
    if (corr.writebackId) {
      const [wb] = await tx
        .select()
        .from(writebackRecords)
        .where(eq(writebackRecords.id, corr.writebackId))
        .limit(1);
      if (wb) wbById.set(wb.id, wb);
    }

    const semRows = await tx
      .select()
      .from(academicSemesterRecords)
      .where(eq(academicSemesterRecords.seasonMembershipId, mem.id));
    const studentName = userNameById.get(mem.userId) ?? '';
    const currentRegisterRevision = profile?.registerRevision ?? 0;
    const currentContactRevision = profile?.contactRevision ?? 0;
    const liveState = readCurrentFieldValueAndScale({
      fieldName: corr.fieldName as CorrectionFieldName,
      semesterNumber: corr.semesterNumber ?? null,
      userFullName: studentName,
      membershipBranch: mem.programmeBranch,
      profile,
      semRows,
    });
    const wb = corr.writebackId ? wbById.get(corr.writebackId) : undefined;
    const wbStale = evaluateWritebackStaleness({
      corr,
      wb,
      programmeType: mem.programmeType,
      currentRegisterRevision,
      currentContactRevision,
      semRows,
    });
    const scaleDrifted =
      isScoreCorrectionField(corr.fieldName as CorrectionFieldName) &&
      corr.currentValueSnapshot !== null &&
      liveState.scale !== corr.currentValueScaleSnapshot;
    const missingScaleBaseline =
      isScoreCorrectionField(corr.fieldName as CorrectionFieldName) &&
      corr.currentValueSnapshot !== null &&
      corr.currentValueScaleSnapshot === null;
    const missingContactBaseline =
      isContactCorrectionField(corr.fieldName as CorrectionFieldName) &&
      corr.sourceContactRevision === null;
    const contactDrifted =
      isContactCorrectionField(corr.fieldName as CorrectionFieldName) &&
      corr.sourceContactRevision !== null &&
      currentContactRevision !== corr.sourceContactRevision;

    const replacementsByOldId = await this.resolveReplacementsMap(tx, [corr]);
    const base = await this.toCorrectionItem(
      tx,
      corr,
      userNameById,
      wbById,
      replacementsByOldId,
    );
    const impacted = await this.getImpactedDrives(tx, mem.id);
    const isOpen =
      corr.status !== 'RECONCILED_WITH_REGISTER' &&
      corr.status !== 'REJECTED' &&
      corr.status !== 'SUPERSEDED_STALE';

    return {
      ...base,
      seasonCode: season?.code ?? '',
      studentUserId: mem.userId,
      studentRollNumber: mem.rollNumber,
      studentFullName: studentName,
      programmeType: mem.programmeType,
      programmeBranch: mem.programmeBranch,
      currentLiveValue: liveState.value,
      currentLiveScoreScale: liveState.scale,
      currentRegisterRevision,
      currentContactRevision,
      isStaleSource:
        isOpen &&
        (currentRegisterRevision > corr.sourceRegisterRevision ||
          scaleDrifted ||
          missingScaleBaseline ||
          contactDrifted ||
          missingContactBaseline),
      isWritebackStale: wbStale.isWritebackStale,
      staleReason:
        wbStale.staleReason ??
        (isOpen && missingContactBaseline
          ? 'This legacy contact correction lacks a recorded contact revision baseline. No contact revision change is confirmed; compare the current live contact value before deciding.'
          : isOpen &&
              missingScaleBaseline &&
              currentRegisterRevision === corr.sourceRegisterRevision
            ? 'This legacy score correction lacks a recorded original score scale. No record revision change is confirmed; compare the original, live, and requested values before deciding.'
            : null),
      impactedDrives: impacted,
    };
  }
}
