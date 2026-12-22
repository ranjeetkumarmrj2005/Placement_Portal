import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ArchiveDriveDocumentRequestSchema,
  AssignCoordinatorRequestSchema,
  CancelDriveOrRoleRequestSchema,
  ChangeDriveRoleDeadlineRequestSchema,
  CloseDriveRoleRequestSchema,
  CreateDriveRequestSchema,
  CreateDriveRoleRequestSchema,
  deriveDriveRecruitmentStageSummary,
  deriveRoleStatuses,
  getRolePublishBlockers,
  ListDrivesQuerySchema,
  PublishDriveRoleRequestSchema,
  ReplaceDriveDocumentMetaSchema,
  requiresManualEligibilityForUndisclosedFte,
  RevokeDriveAssignmentRequestSchema,
  SetCommonDeadlineRequestSchema,
  UpdateDriveDocumentRequestSchema,
  UpdateDriveRequestSchema,
  UpdateDriveRoleRequestSchema,
  UploadDriveDocumentMetaSchema,
  validateCompensationPairConsistency,
  type CancellationImpactSummary,
  type CompensationDisclosureStatus,
  type DisplayCriteria,
  type DriveActivityItem,
  type DriveAssignmentScope,
  type DriveAssignmentStatus,
  type DriveDetailView,
  type DriveDirectoryItem,
  type DriveDirectoryResponse,
  type DriveDocumentCategory,
  type DriveDocumentStatus,
  type DriveDocumentView,
  type DriveDocumentVisibility,
  type DriveRoleDeadlineHistoryItem,
  type DriveRoleRevisionItem,
  type DriveRoleSummary,
  type JobType,
  type StaffOptionsResponse,
  type TentativeProcessStep,
  type WorkMode,
} from '@placemd/contracts';
import {
  and,
  applications,
  auditEvents,
  completedRoundResults,
  desc,
  driveAssignments,
  driveDocumentRoles,
  driveDocuments,
  driveDocumentVersions,
  driveRoleDeadlineHistory,
  driveRoleRevisions,
  driveRoles,
  drives,
  eq,
  inArray,
  isNull,
  logicalNotifications,
  ne,
  notificationBatches,
  participationDecisions,
  placementSeasons,
  recruitmentRounds,
  rosterEntries,
  seasonMemberships,
  sql,
  userRoleAssignments,
  users,
  verifiedOffers,
  type DatabaseClient,
} from '@placemd/db';
import type { RequestAuthContext } from '../auth/decorators.js';
import { DenialWithAuditError, runWithDenialAudit } from '../auth/denial-audit.js';
import { AccessError } from '../auth/errors.js';
import { DB_CLIENT_TOKEN } from '../tokens.js';
import { PdfStorageService, validateDrivePdfBuffer } from './pdf-storage.service.js';

type Tx = Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0];
type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
type DriveRow = typeof drives.$inferSelect;
type DriveRoleRow = typeof driveRoles.$inferSelect;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function stableJsonHash(value: unknown): string {
  const canonical = JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(v as Record<string, unknown>).sort()) {
        sorted[key] = (v as Record<string, unknown>)[key];
      }
      return sorted;
    }
    return v;
  });
  return sha256Hex(canonical);
}

function generateCode(prefix: string, name: string): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${slug || 'ITEM'}-${rand}`;
}

function parseUuidOrThrow(raw: string, code: string, msg: string): string {
  if (!UUID_RE.test(raw)) {
    throw new AccessError(HttpStatus.BAD_REQUEST, code, msg);
  }
  return raw;
}

function buildRoleSnapshot(role: DriveRoleRow): Record<string, unknown> {
  return {
    title: role.title,
    description: role.description,
    locations: role.locations,
    workMode: role.workMode,
    jobType: role.jobType,
    ctcDisclosureStatus: role.ctcDisclosureStatus,
    annualCtcInr: role.annualCtcInr,
    stipendDisclosureStatus: role.stipendDisclosureStatus,
    monthlyStipendInr: role.monthlyStipendInr,
    fixedCtcInr: role.fixedCtcInr,
    variableCtcInr: role.variableCtcInr,
    bonusNotes: role.bonusNotes,
    internshipDurationMonths: role.internshipDurationMonths,
    ppoDetails: role.ppoDetails,
    eligibilitySummaryText: role.eligibilitySummaryText,
    displayCriteria: role.displayCriteriaJson,
    applicationInstructions: role.applicationInstructions,
    tentativeProcessSteps: role.tentativeProcessStepsJson,
    cutoffAt: role.cutoffAt ? role.cutoffAt.toISOString() : null,
    deadlineRevisionNo: role.deadlineRevisionNo,
    status: role.status,
    closeReason: role.closeReason,
    cancellationReason: role.cancellationReason,
  };
}

function mapRoleSummary(
  role: DriveRoleRow,
  drive: DriveRow,
  seasonStatus: string,
  nowMs: number,
  confidentialVisible: boolean,
  existingApplicationsCount: number,
  hideRosterRevision = false,
): DriveRoleSummary {
  const cutoffIso = role.cutoffAt ? role.cutoffAt.toISOString() : null;
  const statuses = deriveRoleStatuses({
    roleStatus: role.status,
    driveStatus: drive.status,
    seasonStatus,
    cutoffAtIso: cutoffIso,
    nowMs,
  });
  const blockers =
    role.status === 'DRAFT'
      ? getRolePublishBlockers({
          description: role.description,
          locations: role.locations,
          jobType: role.jobType as JobType,
          ctcDisclosureStatus: role.ctcDisclosureStatus as CompensationDisclosureStatus,
          annualCtcInr: role.annualCtcInr,
          stipendDisclosureStatus: role.stipendDisclosureStatus as CompensationDisclosureStatus,
          monthlyStipendInr: role.monthlyStipendInr,
          cutoffAt: cutoffIso,
          nowMs,
          // Evaluate contact presence on server even if contact details are hidden from read-only viewer
          recruiterContactEmail: drive.recruiterContactEmail,
          recruiterContactPhone: drive.recruiterContactPhone,
        }).map((b) =>
          !confidentialVisible && /recruiter email address or phone/i.test(b)
            ? 'Recruiter contact details must be recorded by assigned T&P staff before publishing.'
            : b,
        )
      : [];

  return {
    id: role.id,
    roleCode: role.roleCode,
    driveId: role.driveId,
    seasonId: role.seasonId,
    title: role.title,
    description: role.description,
    locations: role.locations,
    workMode: (role.workMode as WorkMode | null) ?? null,
    jobType: role.jobType as JobType,
    ctcDisclosureStatus: role.ctcDisclosureStatus as CompensationDisclosureStatus,
    annualCtcInr: role.annualCtcInr,
    stipendDisclosureStatus: role.stipendDisclosureStatus as CompensationDisclosureStatus,
    monthlyStipendInr: role.monthlyStipendInr,
    fixedCtcInr: role.fixedCtcInr,
    variableCtcInr: role.variableCtcInr,
    bonusNotes: role.bonusNotes,
    internshipDurationMonths: role.internshipDurationMonths,
    ppoDetails: role.ppoDetails,
    eligibilitySummaryText: role.eligibilitySummaryText,
    displayCriteria: (role.displayCriteriaJson as DisplayCriteria | null) ?? null,
    applicationInstructions: role.applicationInstructions,
    tentativeProcessSteps: (role.tentativeProcessStepsJson as TentativeProcessStep[]) ?? [],
    cutoffAt: cutoffIso,
    deadlineRevisionNo: role.deadlineRevisionNo,
    status: role.status,
    publicationStatus: statuses.publicationStatus,
    applicationWindowStatus: statuses.applicationWindowStatus,
    recruitmentStageSummary: statuses.recruitmentStageSummary,
    canReopenByDeadlineExtension: statuses.canReopenByDeadlineExtension,
    existingApplicationsCount,
    activeRosterRevisionNo: hideRosterRevision ? null : role.activeRosterRevisionNo,
    publishedAt: role.publishedAt ? role.publishedAt.toISOString() : null,
    closedAt: role.closedAt ? role.closedAt.toISOString() : null,
    closeReason: role.closeReason,
    cancelledAt: role.cancelledAt ? role.cancelledAt.toISOString() : null,
    cancellationReason: role.cancellationReason,
    requiresManualEligibilityAdvisory: requiresManualEligibilityForUndisclosedFte({
      jobType: role.jobType as JobType,
      ctcDisclosureStatus: role.ctcDisclosureStatus as CompensationDisclosureStatus,
    }),
    publishBlockers: blockers,
    version: role.version,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

function parseDocumentMetaHeader(raw: string | undefined): unknown {
  if (!raw || typeof raw !== 'string' || raw.length > 8192) {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'DOCUMENT_META_REQUIRED',
      'Missing or oversized document metadata header.',
    );
  }
  try {
    return JSON.parse(decodeURIComponent(raw));
  } catch {
    throw new AccessError(
      HttpStatus.BAD_REQUEST,
      'DOCUMENT_META_INVALID',
      'Document metadata header could not be parsed.',
    );
  }
}

function computeRoleChangeCategories(
  prev: DriveRoleRow | null,
  next: DriveRoleRow,
  changeType: string,
): { categories: string[]; isMaterial: boolean; requiresReconfirmation: boolean } {
  if (!prev) {
    return {
      categories: changeType === 'CREATED' ? ['INITIAL_DRAFT'] : ['LIFECYCLE'],
      isMaterial: false,
      requiresReconfirmation: false,
    };
  }
  const cats: string[] = [];
  if (
    prev.title !== next.title ||
    prev.description !== next.description ||
    prev.applicationInstructions !== next.applicationInstructions
  ) {
    cats.push('JD');
  }
  if (
    prev.jobType !== next.jobType ||
    prev.ctcDisclosureStatus !== next.ctcDisclosureStatus ||
    prev.annualCtcInr !== next.annualCtcInr ||
    prev.stipendDisclosureStatus !== next.stipendDisclosureStatus ||
    prev.monthlyStipendInr !== next.monthlyStipendInr ||
    prev.fixedCtcInr !== next.fixedCtcInr ||
    prev.variableCtcInr !== next.variableCtcInr ||
    prev.bonusNotes !== next.bonusNotes ||
    prev.internshipDurationMonths !== next.internshipDurationMonths ||
    prev.ppoDetails !== next.ppoDetails
  ) {
    cats.push('COMPENSATION');
  }
  if (
    prev.eligibilitySummaryText !== next.eligibilitySummaryText ||
    JSON.stringify(prev.displayCriteriaJson ?? null) !==
      JSON.stringify(next.displayCriteriaJson ?? null)
  ) {
    cats.push('ELIGIBILITY');
  }
  if (
    JSON.stringify(prev.locations) !== JSON.stringify(next.locations) ||
    prev.workMode !== next.workMode
  ) {
    cats.push('LOCATION');
  }
  if (
    (prev.cutoffAt?.toISOString() ?? null) !== (next.cutoffAt?.toISOString() ?? null) ||
    changeType === 'DEADLINE_CHANGED'
  ) {
    cats.push('DEADLINE');
  }
  if (changeType === 'REOPENED') cats.push('REOPENED');
  if (changeType === 'PUBLISHED' || changeType === 'CLOSED' || changeType === 'CANCELLED') {
    cats.push('LIFECYCLE');
  }
  const isMaterial = cats.some((c) =>
    ['COMPENSATION', 'JD', 'ELIGIBILITY', 'LOCATION'].includes(c),
  );
  const wasActiveOrClosed = prev.status === 'PUBLISHED_OPEN' || prev.status === 'CLOSED';
  return {
    categories: cats.length > 0 ? cats : ['METADATA'],
    isMaterial,
    requiresReconfirmation: wasActiveOrClosed && isMaterial,
  };
}

@Injectable()
export class DrivesService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
    @Inject(PdfStorageService) private readonly pdfStorage: PdfStorageService,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Drive service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async getDbClock(tx: Tx | DatabaseClient['db']): Promise<Date> {
    const res = await tx.execute<{ now_ts: Date | string }>(
      sql`SELECT clock_timestamp() AS now_ts`,
    );
    const raw = res.rows[0]?.now_ts;
    return raw instanceof Date ? raw : new Date(String(raw));
  }

  /**
   * Directory-read guard: allows any active ADMIN or COORDINATOR (across ALL seasons,
   * enabling future coordinators to read completed historical drives > 1 year old).
   */
  private async assertActiveStaffInDb(
    db: DatabaseClient['db'],
    auth: RequestAuthContext,
  ): Promise<Array<{ seasonId: string | null; canCreateDrives: boolean }>> {
    if (auth.activeRoleContext !== 'ADMIN' && auth.activeRoleContext !== 'COORDINATOR') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Only authorized Training & Placement staff can browse the recruitment directory.',
      );
    }
    const grants = await db
      .select({
        seasonId: userRoleAssignments.seasonId,
        canCreateDrives: userRoleAssignments.canCreateDrives,
      })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, auth.userId),
          eq(userRoleAssignments.role, auth.activeRoleContext),
          isNull(userRoleAssignments.revokedAt),
        ),
      );
    if (grants.length === 0) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'ROLE_GRANT_REVOKED',
        'Your active staff role grant is no longer active.',
      );
    }
    return grants;
  }

  private async isSelfParticipantInDrives(
    db: Tx | DatabaseClient['db'],
    userId: string,
    driveIds: string[],
  ): Promise<Set<string>> {
    const flagged = new Set<string>();
    if (driveIds.length === 0) return flagged;

    const mems = await db
      .select({ id: seasonMemberships.id })
      .from(seasonMemberships)
      .where(eq(seasonMemberships.userId, userId));
    if (mems.length === 0) return flagged;
    const memIds = mems.map((m) => m.id);

    const rosterRows = await db
      .select({ driveId: driveRoles.driveId })
      .from(rosterEntries)
      .innerJoin(driveRoles, eq(driveRoles.id, rosterEntries.driveRoleId))
      .where(
        and(
          inArray(rosterEntries.seasonMembershipId, memIds),
          inArray(driveRoles.driveId, driveIds),
        ),
      );
    for (const r of rosterRows) flagged.add(r.driveId);

    const appRows = await db
      .select({ driveId: applications.driveId })
      .from(applications)
      .where(
        and(
          inArray(applications.seasonMembershipId, memIds),
          inArray(applications.driveId, driveIds),
        ),
      );
    for (const a of appRows) flagged.add(a.driveId);

    return flagged;
  }

  /**
   * PM-07 compliant write-access lock order:
   * 1. Lock matching active `user_role_assignments` row `FOR SHARE` FIRST.
   * 2. Lock `drives` row `FOR UPDATE`.
   * 3. For `COORDINATOR`, require active `FULL_COORDINATOR` `drive_assignments` row
   *    and verify zero live `Q13` self-participation conflict.
   * Any denial throws `DenialWithAuditError` so `runWithDenialAudit` rolls back
   * the business transaction and persists exactly 1 sanitized denial audit row.
   */
  private async lockManagedDriveInTx(
    tx: Tx,
    auth: RequestAuthContext,
    driveId: string,
    requestId?: string,
  ): Promise<DriveRow> {
    if (auth.activeRoleContext !== 'ADMIN' && auth.activeRoleContext !== 'COORDINATOR') {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'INSUFFICIENT_ROLE',
          'Only assigned coordinators and administrators can manage drives.',
        ),
        {
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'drive',
          entityId: driveId,
          action: 'DRIVE_MANAGE_ROLE_DENIED',
          reason: 'Non-staff context attempted drive management.',
          requestId,
        },
      );
    }

    // Lock the actor's active role grant(s) FIRST (PM-07 ordering vs. revokeRoleAssignment FOR UPDATE)
    const activeGrants = await tx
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

    if (activeGrants.length === 0) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'ROLE_GRANT_REVOKED',
          'The active role for this session has been revoked.',
        ),
        {
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          entityType: 'drive',
          entityId: driveId,
          action: 'ROLE_GRANT_REVOKED_DENIED',
          reason: 'Staff role grant was revoked before drive mutation.',
          requestId,
        },
      );
    }

    const [drive] = await tx
      .select()
      .from(drives)
      .where(eq(drives.id, driveId))
      .for('update');

    if (!drive) {
      if (auth.activeRoleContext === 'COORDINATOR') {
        throw new DenialWithAuditError(
          new AccessError(
            HttpStatus.FORBIDDEN,
            'UNASSIGNED_DRIVE_FORBIDDEN',
            'You are not assigned to manage this drive.',
          ),
          {
            actorUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            entityType: 'drive',
            entityId: driveId,
            action: 'UNASSIGNED_DRIVE_DENIED',
            reason: 'Coordinator attempted mutation on unknown or unassigned drive.',
            requestId,
          },
        );
      }
      throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
    }

    if (auth.activeRoleContext === 'ADMIN') {
      const hasGlobalAdmin = activeGrants.some((g) => g.seasonId === null);
      if (!hasGlobalAdmin) {
        throw new DenialWithAuditError(
          new AccessError(
            HttpStatus.FORBIDDEN,
            'INSUFFICIENT_ROLE',
            'Global administrator role required.',
          ),
          {
            seasonId: drive.seasonId,
            actorUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            effectiveDriveId: drive.id,
            entityType: 'drive',
            entityId: drive.id,
            action: 'ADMIN_ROLE_REQUIRED_DENIED',
            reason: 'Missing global ADMIN grant.',
            requestId,
          },
        );
      }
      return drive;
    }

    // COORDINATOR: must hold grant for drive.seasonId
    const hasSeasonGrant = activeGrants.some((g) => g.seasonId === drive.seasonId);
    if (!hasSeasonGrant) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'CROSS_SEASON_ACCESS_FORBIDDEN',
          'You do not have coordinator management access for this placement season.',
        ),
        {
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'CROSS_SEASON_MANAGE_DENIED',
          reason: 'Read-only cross-season coordinator attempted drive mutation.',
          requestId,
        },
      );
    }

    const [assignment] = await tx
      .select()
      .from(driveAssignments)
      .where(
        and(
          eq(driveAssignments.driveId, drive.id),
          eq(driveAssignments.userId, auth.userId),
          isNull(driveAssignments.revokedAt),
        ),
      )
      .for('share');

    if (!assignment) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'UNASSIGNED_DRIVE_FORBIDDEN',
          'Only assigned coordinators and administrators can modify this drive.',
        ),
        {
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'UNASSIGNED_DRIVE_MUTATION_DENIED',
          reason: 'Unassigned read-only coordinator attempted drive mutation.',
          requestId,
        },
      );
    }

    if (assignment.status === 'LOCKED_CONFLICT_OF_INTEREST') {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'CONFLICT_OF_INTEREST_DRIVE_LOCK',
          'Coordinator access is locked for this drive due to a conflict of interest.',
        ),
        {
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'COI_DRIVE_MUTATION_DENIED',
          reason: 'Coordinator assignment locked for conflict of interest.',
          requestId,
        },
      );
    }

    if (assignment.scope !== 'FULL_COORDINATOR') {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'VIEW_ONLY_ASSIGNMENT_FORBIDDEN',
          'Your assignment on this drive is read-only.',
        ),
        {
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'VIEW_ONLY_MUTATION_DENIED',
          reason: 'VIEW_ONLY coordinator attempted drive mutation.',
          requestId,
        },
      );
    }

    // Live Q13 demo-default self-participation lock
    const selfDrives = await this.isSelfParticipantInDrives(tx, auth.userId, [drive.id]);
    if (selfDrives.has(drive.id)) {
      throw new DenialWithAuditError(
        new AccessError(
          HttpStatus.FORBIDDEN,
          'CONFLICT_OF_INTEREST_DRIVE_LOCK',
          'You cannot manage a drive where you participate as a student candidate.',
        ),
        {
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'COI_SELF_PARTICIPANT_DENIED',
          reason: 'Coordinator is a student participant on this drive (Q13).',
          requestId,
        },
      );
    }

    return drive;
  }

  private async appendRoleRevision(
    tx: Tx,
    role: DriveRoleRow,
    changeType:
      | 'CREATED'
      | 'UPDATED'
      | 'PUBLISHED'
      | 'DEADLINE_CHANGED'
      | 'REOPENED'
      | 'CLOSED'
      | 'CANCELLED',
    reason: string | null,
    auth: RequestAuthContext,
    changedAt: Date,
    previousRole: DriveRoleRow | null = null,
    explicitCategories?: string[],
  ): Promise<void> {
    const res = await tx.execute<{ max_rev: number | string }>(
      sql`SELECT COALESCE(MAX("revision_no"), 0) AS max_rev FROM "app"."drive_role_revisions" WHERE "drive_role_id" = ${role.id}`,
    );
    const nextRev = Number(res.rows[0]?.max_rev ?? 0) + 1;

    // Capture currently linked active document version IDs (common or role-specific)
    const docLinks = await tx.execute<{ doc_ver_id: string }>(sql`
      SELECT dv."id" AS doc_ver_id
      FROM "app"."drive_documents" dd
      JOIN "app"."drive_document_versions" dv
        ON dv."document_id" = dd."id" AND dv."version_no" = dd."active_version_no"
      LEFT JOIN "app"."drive_document_roles" ddr
        ON ddr."document_id" = dd."id" AND ddr."drive_role_id" = ${role.id} AND ddr."unlinked_at" IS NULL
      WHERE dd."drive_id" = ${role.driveId}
        AND dd."status" = 'ACTIVE'
        AND dd."visibility" = 'STUDENT_VISIBLE'
        AND (dd."is_drive_common" = true OR ddr."id" IS NOT NULL)
      ORDER BY dv."uploaded_at" ASC
    `);
    const linkedDocVerIds = docLinks.rows.map((r) => r.doc_ver_id);

    const meta = computeRoleChangeCategories(previousRole, role, changeType);
    const categories = explicitCategories
      ? Array.from(new Set([...meta.categories, ...explicitCategories]))
      : meta.categories;
    const isMaterial =
      meta.isMaterial || Boolean(explicitCategories?.includes('DOCUMENTS'));
    const requiresReconfirmation =
      meta.requiresReconfirmation ||
      (Boolean(explicitCategories?.includes('DOCUMENTS')) &&
        (role.status === 'PUBLISHED_OPEN' || role.status === 'CLOSED'));

    await tx.insert(driveRoleRevisions).values({
      driveRoleId: role.id,
      revisionNo: nextRev,
      changeType,
      changeReason: reason,
      changeCategories: categories,
      isMaterialChange: isMaterial,
      requiresReconfirmation,
      linkedDocumentVersionIds: linkedDocVerIds,
      snapshotJson: buildRoleSnapshot(role),
      changedByUserId: auth.userId,
      actingRoleContext: auth.activeRoleContext,
      changedAt,
    });
  }

  private async computeCancellationImpact(
    tx: Tx | DatabaseClient['db'],
    driveId: string,
    roleId: string | null,
  ): Promise<{
    summary: CancellationImpactSummary;
    roleIds: string[];
    affectedUserIds: string[];
  }> {
    const targetRoles = roleId
      ? await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, driveId)))
      : await tx.select().from(driveRoles).where(eq(driveRoles.driveId, driveId));

    const nonCancelledRoles = targetRoles.filter((r) => r.status !== 'CANCELLED');
    const roleIds = nonCancelledRoles.map((r) => r.id);

    if (roleIds.length === 0) {
      return {
        summary: {
          targetType: roleId ? 'ROLE' : 'DRIVE',
          targetId: roleId ?? driveId,
          driveRolesAffected: 0,
          applicationsToCancel: 0,
          lockedApplicationsToCancel: 0,
          unstartedRoundsToCancel: 0,
          participationsToCancel: 0,
          unsentEmailsToCancel: 0,
          alreadyDispatchedEmailsKept: 0,
          publishedRoundResultsPreserved: 0,
          verifiedOffersPreservedAndFlagged: 0,
          distinctAffectedStudents: 0,
        },
        roleIds: [],
        affectedUserIds: [],
      };
    }

    const appRows = await tx
      .select({
        id: applications.id,
        status: applications.status,
        seasonMembershipId: applications.seasonMembershipId,
      })
      .from(applications)
      .where(
        and(
          inArray(applications.driveRoleId, roleIds),
          inArray(applications.status, ['DRAFT', 'SUBMITTED', 'AMENDED', 'LOCKED_CLOSED']),
        ),
      );
    const lockedCount = appRows.filter((a) => a.status === 'LOCKED_CLOSED').length;

    const roundRows = await tx
      .select({ id: recruitmentRounds.id, status: recruitmentRounds.status })
      .from(recruitmentRounds)
      .where(inArray(recruitmentRounds.driveRoleId, roleIds));
    const unstartedRoundRows = roundRows.filter(
      (r) => r.status === 'CONFIGURED' || r.status === 'STAGED',
    );
    const allRoundIds = roundRows.map((r) => r.id);

    const partRows =
      allRoundIds.length > 0
        ? await tx
            .select({ id: participationDecisions.id })
            .from(participationDecisions)
            .where(
              and(
                inArray(participationDecisions.driveRoleId, roleIds),
                inArray(participationDecisions.participationStatus, [
                  'AWAITING_REPLY',
                  'CONFIRMED',
                ]),
              ),
            )
        : [];

    const publishedResultRows = await tx
      .select({ id: completedRoundResults.id })
      .from(completedRoundResults)
      .where(
        and(
          inArray(completedRoundResults.driveRoleId, roleIds),
          sql`${completedRoundResults.publishedAt} IS NOT NULL`,
        ),
      );

    const offerRows = await tx
      .select({ id: verifiedOffers.id })
      .from(verifiedOffers)
      .where(
        and(
          inArray(verifiedOffers.driveRoleId, roleIds),
          sql`${verifiedOffers.verificationStatus} <> 'REVOKED_WITH_REASON'`,
        ),
      );

    const businessIds = [...roleIds, ...allRoundIds];
    const notifRows =
      businessIds.length > 0
        ? await tx
            .select({ id: logicalNotifications.id, status: logicalNotifications.status })
            .from(logicalNotifications)
            .where(
              and(
                inArray(logicalNotifications.businessEventId, businessIds),
                eq(logicalNotifications.channel, 'EMAIL'),
              ),
            )
        : [];
    const unsentEmails = notifRows.filter((n) => n.status === 'PENDING_DISPATCH').length;
    const dispatchedEmails = notifRows.filter(
      (n) =>
        n.status === 'ACCEPTED_BY_PROVIDER' ||
        n.status === 'DELIVERY_CONFIRMED' ||
        n.status === 'BOUNCED_AFTER_ACCEPT',
    ).length;

    const rosterRows = await tx
      .select({ seasonMembershipId: rosterEntries.seasonMembershipId })
      .from(rosterEntries)
      .where(
        and(
          inArray(rosterEntries.driveRoleId, roleIds),
          inArray(rosterEntries.status, [
            'ELIGIBLE_APPROVED',
            'ELIGIBLE_FLAGGED_FOR_REVIEW',
          ]),
        ),
      );

    const memberIds = new Set<string>();
    for (const a of appRows) memberIds.add(a.seasonMembershipId);
    for (const r of rosterRows) memberIds.add(r.seasonMembershipId);

    let affectedUserIds: string[] = [];
    if (memberIds.size > 0) {
      const memUsers = await tx
        .select({ userId: seasonMemberships.userId })
        .from(seasonMemberships)
        .where(inArray(seasonMemberships.id, Array.from(memberIds)));
      affectedUserIds = Array.from(new Set(memUsers.map((m) => m.userId)));
    }

    return {
      summary: {
        targetType: roleId ? 'ROLE' : 'DRIVE',
        targetId: roleId ?? driveId,
        driveRolesAffected: roleIds.length,
        applicationsToCancel: appRows.length,
        lockedApplicationsToCancel: lockedCount,
        unstartedRoundsToCancel: unstartedRoundRows.length,
        participationsToCancel: partRows.length,
        unsentEmailsToCancel: unsentEmails,
        alreadyDispatchedEmailsKept: dispatchedEmails,
        publishedRoundResultsPreserved: publishedResultRows.length,
        verifiedOffersPreservedAndFlagged: offerRows.length,
        distinctAffectedStudents: affectedUserIds.length,
      },
      roleIds,
      affectedUserIds,
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Central Recruitment Directory & Historical Cross-Season Read             */
  /* ------------------------------------------------------------------------ */

  async listDrives(
    auth: RequestAuthContext,
    rawQuery: Record<string, unknown>,
    _requestId?: string,
  ): Promise<DriveDirectoryResponse> {
    const parsed = ListDrivesQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid directory filter parameters.',
      );
    }
    const q = parsed.data;
    const { db } = this.requireDb();
    const grants = await this.assertActiveStaffInDb(db, auth);
    const now = await this.getDbClock(db);

    const [allSeasons, allDrives, allRoles, allAssigns, allStaffUsers] = await Promise.all([
      db.select().from(placementSeasons).orderBy(desc(placementSeasons.startsAt)),
      db.select().from(drives).orderBy(desc(drives.updatedAt)),
      db.select().from(driveRoles).orderBy(driveRoles.createdAt),
      db
        .select({
          id: driveAssignments.id,
          driveId: driveAssignments.driveId,
          userId: driveAssignments.userId,
          scope: driveAssignments.scope,
          status: driveAssignments.status,
          revokedAt: driveAssignments.revokedAt,
          canonicalCode: users.canonicalCode,
          fullName: users.fullName,
          userStatus: users.status,
        })
        .from(driveAssignments)
        .innerJoin(users, eq(users.id, driveAssignments.userId)),
      db
        .select({
          userId: users.id,
          canonicalCode: users.canonicalCode,
          fullName: users.fullName,
          userStatus: users.status,
        })
        .from(users)
        .innerJoin(userRoleAssignments, eq(userRoleAssignments.userId, users.id))
        .where(eq(userRoleAssignments.role, 'COORDINATOR')),
    ]);

    const seasonById = new Map(allSeasons.map((s) => [s.id, s]));
    const rolesByDrive = new Map<string, DriveRoleRow[]>();
    for (const r of allRoles) {
      const list = rolesByDrive.get(r.driveId) ?? [];
      list.push(r);
      rolesByDrive.set(r.driveId, list);
    }

    const assignsByDrive = new Map<string, typeof allAssigns>();
    for (const a of allAssigns) {
      const list = assignsByDrive.get(a.driveId) ?? [];
      list.push(a);
      assignsByDrive.set(a.driveId, list);
    }

    const selfParticipantDriveIds =
      auth.activeRoleContext === 'COORDINATOR'
        ? await this.isSelfParticipantInDrives(
            db,
            auth.userId,
            allDrives.map((d) => d.id),
          )
        : new Set<string>();

    const coordSeasonGrantIds = new Set(
      grants.map((g) => g.seasonId).filter((s): s is string => s !== null),
    );
    const isAdmin = auth.activeRoleContext === 'ADMIN';

    const mapped: DriveDirectoryItem[] = allDrives.map((d) => {
      const season = seasonById.get(d.seasonId);
      const dRoles = rolesByDrive.get(d.id) ?? [];
      const activeAssigns = (assignsByDrive.get(d.id) ?? []).filter(
        (a) => a.revokedAt === null,
      );
      const myAssign = activeAssigns.find((a) => a.userId === auth.userId) ?? null;
      const isSelfParticipant = selfParticipantDriveIds.has(d.id);
      const canManage = isAdmin
        ? true
        : Boolean(
            myAssign &&
              myAssign.scope === 'FULL_COORDINATOR' &&
              myAssign.status === 'ACTIVE' &&
              coordSeasonGrantIds.has(d.seasonId) &&
              !isSelfParticipant,
          );
      const openCutoffs = dRoles
        .filter(
          (r) =>
            r.status === 'PUBLISHED_OPEN' &&
            r.cutoffAt !== null &&
            r.cutoffAt.getTime() > now.getTime() &&
            season?.status === 'OPEN',
        )
        .map((r) => r.cutoffAt!.getTime());
      const earliestOpenCutoffAt =
        openCutoffs.length > 0 ? new Date(Math.min(...openCutoffs)).toISOString() : null;
      const roleWithStatuses = dRoles.map((r) => {
        const cutoffIso = r.cutoffAt ? r.cutoffAt.toISOString() : null;
        const st = deriveRoleStatuses({
          roleStatus: r.status,
          driveStatus: d.status,
          seasonStatus: season?.status ?? 'DRAFT',
          cutoffAtIso: cutoffIso,
          nowMs: now.getTime(),
        });
        return { r, cutoffIso, st };
      });
      const recruitmentStageSummary = deriveDriveRecruitmentStageSummary({
        driveStatus: d.status,
        seasonStatus: season?.status ?? 'DRAFT',
        roles: roleWithStatuses.map((x) => x.st),
      });
      const isCompleted =
        d.status === 'CANCELLED' ||
        (dRoles.length > 0 &&
          roleWithStatuses.every(
            (x) =>
              x.st.applicationWindowStatus === 'CLOSED_MANUALLY' ||
              x.st.applicationWindowStatus === 'EXPIRED' ||
              x.st.applicationWindowStatus === 'CANCELLED',
          ));
      const isHistoricalSeason = Boolean(
        season && (season.status === 'ARCHIVED' || season.endsAt.getTime() < now.getTime()),
      );

      return {
        id: d.id,
        driveCode: d.driveCode,
        seasonId: d.seasonId,
        seasonCode: season?.code ?? 'UNKNOWN',
        seasonName: season?.name ?? 'Unknown Season',
        seasonStatus: season?.status ?? 'DRAFT',
        companyName: d.companyName,
        driveTitle: d.driveTitle,
        allowMultipleRoles: d.allowMultipleRoles,
        status: d.status,
        recruitmentStageSummary,
        isAssigned: Boolean(myAssign),
        myAssignmentScope: (myAssign?.scope as DriveAssignmentScope) ?? null,
        myAssignmentStatus: (myAssign?.status as DriveAssignmentStatus) ?? null,
        isSelfParticipant,
        canManage,
        assignedCoordinators: activeAssigns.map((a) => ({
          userId: a.userId,
          canonicalCode: a.canonicalCode,
          fullName: a.fullName,
          userStatus: a.userStatus as UserStatus,
          scope: a.scope as DriveAssignmentScope,
          status: a.status as DriveAssignmentStatus,
        })),
        roles: roleWithStatuses.map(({ r, cutoffIso, st }) => ({
          id: r.id,
          roleCode: r.roleCode,
          title: r.title,
          jobType: r.jobType as JobType,
          status: r.status,
          publicationStatus: st.publicationStatus,
          applicationWindowStatus: st.applicationWindowStatus,
          ctcDisclosureStatus: r.ctcDisclosureStatus as CompensationDisclosureStatus,
          annualCtcInr: r.annualCtcInr,
          stipendDisclosureStatus: r.stipendDisclosureStatus as CompensationDisclosureStatus,
          monthlyStipendInr: r.monthlyStipendInr,
          cutoffAt: cutoffIso,
          locations: r.locations,
        })),
        earliestOpenCutoffAt,
        isCompleted,
        isHistoricalSeason,
        version: d.version,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      };
    });

    // Exact BigInt scaled-integer INR comparison helper (100 paise = 1 INR, zero floats!)
    const toPaise = (val: string): bigint => {
      const [intP, fracP = ''] = val.trim().split('.');
      return BigInt(intP || '0') * 100n + BigInt(fracP.padEnd(2, '0').slice(0, 2));
    };

    const searchLower = q.search?.toLowerCase() ?? '';
    const filtered = mapped.filter((item) => {
      if (q.view === 'my' && !item.isAssigned) return false;
      if (q.view === 'completed' && !item.isCompleted) return false;
      if (q.view === 'historical' && !item.isHistoricalSeason && !item.isCompleted) return false;
      if (q.seasonId && item.seasonId !== q.seasonId) return false;
      if (q.status && item.status !== q.status) return false;
      if (q.coordinatorUserId) {
        const allForDrive = assignsByDrive.get(item.id) ?? [];
        if (!allForDrive.some((a) => a.userId === q.coordinatorUserId)) return false;
      }
      if (searchLower) {
        const hay = [
          item.companyName,
          item.driveTitle ?? '',
          item.driveCode,
          ...item.roles.flatMap((r) => [r.title, r.roleCode]),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      if (
        q.jobType ||
        q.roleStatus ||
        q.minCtcInr ||
        q.maxCtcInr ||
        q.minStipendInr ||
        q.maxStipendInr ||
        q.cutoffBeforeUtc ||
        q.cutoffAfterUtc
      ) {
        const anyRoleMatch = item.roles.some((r) => {
          if (q.jobType && r.jobType !== q.jobType) return false;
          if (q.roleStatus && r.status !== q.roleStatus) return false;
          if (q.minCtcInr) {
            if (!r.annualCtcInr || toPaise(r.annualCtcInr) < toPaise(q.minCtcInr)) return false;
          }
          if (q.maxCtcInr) {
            if (!r.annualCtcInr || toPaise(r.annualCtcInr) > toPaise(q.maxCtcInr)) return false;
          }
          if (q.minStipendInr) {
            if (!r.monthlyStipendInr || toPaise(r.monthlyStipendInr) < toPaise(q.minStipendInr)) {
              return false;
            }
          }
          if (q.maxStipendInr) {
            if (!r.monthlyStipendInr || toPaise(r.monthlyStipendInr) > toPaise(q.maxStipendInr)) {
              return false;
            }
          }
          if (q.cutoffBeforeUtc) {
            if (!r.cutoffAt || new Date(r.cutoffAt).getTime() > new Date(q.cutoffBeforeUtc).getTime()) {
              return false;
            }
          }
          if (q.cutoffAfterUtc) {
            if (!r.cutoffAt || new Date(r.cutoffAt).getTime() < new Date(q.cutoffAfterUtc).getTime()) {
              return false;
            }
          }
          return true;
        });
        if (!anyRoleMatch) return false;
      }
      return true;
    });

    const dir = q.sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (q.sortBy) {
        case 'company_name':
          return a.companyName.localeCompare(b.companyName) * dir;
        case 'season_code':
          return a.seasonCode.localeCompare(b.seasonCode) * dir;
        case 'status':
          return a.status.localeCompare(b.status) * dir;
        case 'earliest_cutoff': {
          const at = a.earliestOpenCutoffAt ? new Date(a.earliestOpenCutoffAt).getTime() : Number.MAX_SAFE_INTEGER;
          const bt = b.earliestOpenCutoffAt ? new Date(b.earliestOpenCutoffAt).getTime() : Number.MAX_SAFE_INTEGER;
          return (at - bt) * dir;
        }
        default:
          return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
      }
    });

    const seenCoords = new Set<string>();
    const coordinators = allStaffUsers
      .filter((u) => {
        if (seenCoords.has(u.userId)) return false;
        seenCoords.add(u.userId);
        return true;
      })
      .map((u) => ({
        userId: u.userId,
        canonicalCode: u.canonicalCode,
        fullName: u.fullName,
        userStatus: u.userStatus as UserStatus,
      }));

    const canCreateInSeasons = isAdmin
      ? allSeasons.filter((s) => s.status === 'OPEN').map((s) => s.id)
      : grants
          .filter((g) => g.canCreateDrives && g.seasonId !== null)
          .map((g) => g.seasonId!)
          .filter((sid) => seasonById.get(sid)?.status === 'OPEN');

    return {
      items: filtered.slice(q.offset, q.offset + q.limit),
      total: filtered.length,
      seasons: allSeasons.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        status: s.status,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
      })),
      coordinators,
      canCreateInSeasons,
    };
  }

  async getStaffOptions(
    auth: RequestAuthContext,
    _requestId?: string,
  ): Promise<StaffOptionsResponse> {
    const { db } = this.requireDb();
    await this.assertActiveStaffInDb(db, auth);
    const seasons = await db
      .select()
      .from(placementSeasons)
      .orderBy(desc(placementSeasons.startsAt));

    const coordGrants = await db
      .select({
        userId: users.id,
        canonicalCode: users.canonicalCode,
        fullName: users.fullName,
        institutionalEmail: users.institutionalEmail,
        seasonId: userRoleAssignments.seasonId,
      })
      .from(userRoleAssignments)
      .innerJoin(users, eq(users.id, userRoleAssignments.userId))
      .where(
        and(
          eq(userRoleAssignments.role, 'COORDINATOR'),
          isNull(userRoleAssignments.revokedAt),
          eq(users.status, 'ACTIVE'),
        ),
      );

    const byUser = new Map<
      string,
      {
        userId: string;
        canonicalCode: string;
        fullName: string;
        institutionalEmail: string;
        seasonIds: string[];
      }
    >();
    for (const g of coordGrants) {
      const existing = byUser.get(g.userId) ?? {
        userId: g.userId,
        canonicalCode: g.canonicalCode,
        fullName: g.fullName,
        institutionalEmail: auth.activeRoleContext === 'ADMIN' ? g.institutionalEmail : '',
        seasonIds: [],
      };
      if (g.seasonId && !existing.seasonIds.includes(g.seasonId)) {
        existing.seasonIds.push(g.seasonId);
      }
      byUser.set(g.userId, existing);
    }

    return {
      seasons: seasons.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        status: s.status,
      })),
      assignableCoordinators: Array.from(byUser.values()),
    };
  }

  async getDriveDetail(
    auth: RequestAuthContext,
    rawDriveId: string,
    _requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const { db } = this.requireDb();
    const grants = await this.assertActiveStaffInDb(db, auth);
    const now = await this.getDbClock(db);
    return this.buildDriveDetail(db, auth, grants, driveId, now.getTime());
  }

  private async buildDriveDetail(
    db: Tx | DatabaseClient['db'],
    auth: RequestAuthContext,
    grants: Array<{ seasonId: string | null; canCreateDrives: boolean }>,
    driveId: string,
    nowMs: number,
  ): Promise<DriveDetailView> {
    const [drive] = await db.select().from(drives).where(eq(drives.id, driveId)).limit(1);
    if (!drive) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
    }

    const [season] = await db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.id, drive.seasonId))
      .limit(1);

    const [creatorRows, cancellerRows, roleRows, assignRows, auditRows] = await Promise.all([
      db.select({ fullName: users.fullName, canonicalCode: users.canonicalCode, status: users.status })
        .from(users).where(eq(users.id, drive.createdByUserId)).limit(1),
      drive.cancelledByUserId
        ? db.select({ fullName: users.fullName }).from(users).where(eq(users.id, drive.cancelledByUserId)).limit(1)
        : Promise.resolve([]),
      db.select().from(driveRoles).where(eq(driveRoles.driveId, drive.id)).orderBy(driveRoles.createdAt),
      db
        .select({
          id: driveAssignments.id,
          userId: driveAssignments.userId,
          scope: driveAssignments.scope,
          status: driveAssignments.status,
          lockReason: driveAssignments.lockReason,
          assignedAt: driveAssignments.assignedAt,
          revokedAt: driveAssignments.revokedAt,
          revokedByUserId: driveAssignments.revokedByUserId,
          revokeReason: driveAssignments.revokeReason,
          assignedByUserId: driveAssignments.assignedByUserId,
          canonicalCode: users.canonicalCode,
          fullName: users.fullName,
          userStatus: users.status,
        })
        .from(driveAssignments)
        .innerJoin(users, eq(users.id, driveAssignments.userId))
        .where(eq(driveAssignments.driveId, drive.id))
        .orderBy(desc(driveAssignments.assignedAt)),
      db
        .select({
          id: auditEvents.id,
          action: auditEvents.action,
          entityType: auditEvents.entityType,
          entityId: auditEvents.entityId,
          reason: auditEvents.reason,
          actingRoleContext: auditEvents.actingRoleContext,
          occurredAt: auditEvents.occurredAt,
          metadataRedacted: auditEvents.metadataRedacted,
          actorUserId: auditEvents.actorUserId,
        })
        .from(auditEvents)
        .where(eq(auditEvents.effectiveDriveId, drive.id))
        .orderBy(desc(auditEvents.occurredAt))
        .limit(150),
    ]);

    const roleIds = roleRows.map((r) => r.id);
    const [
      deadlineRows,
      revisionRows,
      cancelBatchRows,
      docRows,
      docVerRows,
      docRoleRows,
      appCountRows,
    ] = await Promise.all([
      roleIds.length > 0
        ? db
            .select()
            .from(driveRoleDeadlineHistory)
            .where(inArray(driveRoleDeadlineHistory.driveRoleId, roleIds))
            .orderBy(desc(driveRoleDeadlineHistory.revisionNo))
        : Promise.resolve([]),
      roleIds.length > 0
        ? db
            .select()
            .from(driveRoleRevisions)
            .where(inArray(driveRoleRevisions.driveRoleId, roleIds))
            .orderBy(desc(driveRoleRevisions.revisionNo))
        : Promise.resolve([]),
      roleIds.length > 0
        ? db
            .select()
            .from(notificationBatches)
            .where(
              and(
                inArray(notificationBatches.driveRoleId, roleIds),
                eq(notificationBatches.batchType, 'DRIVE_CANCELLATION'),
              ),
            )
            .orderBy(desc(notificationBatches.createdAt))
        : Promise.resolve([]),
      db
        .select()
        .from(driveDocuments)
        .where(eq(driveDocuments.driveId, drive.id))
        .orderBy(desc(driveDocuments.updatedAt)),
      db
        .select()
        .from(driveDocumentVersions)
        .where(eq(driveDocumentVersions.driveId, drive.id))
        .orderBy(desc(driveDocumentVersions.versionNo)),
      db
        .select()
        .from(driveDocumentRoles)
        .where(
          and(
            eq(driveDocumentRoles.driveId, drive.id),
            isNull(driveDocumentRoles.unlinkedAt),
          ),
        ),
      roleIds.length > 0
        ? db
            .select({
              driveRoleId: applications.driveRoleId,
              status: applications.status,
            })
            .from(applications)
            .where(
              and(
                inArray(applications.driveRoleId, roleIds),
                ne(applications.status, 'CANCELLED_BY_DRIVE'),
              ),
            )
        : Promise.resolve([]),
    ]);

    const appCountByRole = new Map<string, number>();
    for (const a of appCountRows) {
      appCountByRole.set(a.driveRoleId, (appCountByRole.get(a.driveRoleId) ?? 0) + 1);
    }

    // Collect all referenced user IDs to preserve attribution even for deactivated staff
    const userIdSet = new Set<string>();
    for (const a of assignRows) {
      userIdSet.add(a.assignedByUserId);
      if (a.revokedByUserId) userIdSet.add(a.revokedByUserId);
    }
    for (const au of auditRows) if (au.actorUserId) userIdSet.add(au.actorUserId);
    for (const dh of deadlineRows) userIdSet.add(dh.changedByUserId);
    for (const rv of revisionRows) userIdSet.add(rv.changedByUserId);
    for (const dd of docRows) {
      userIdSet.add(dd.createdByUserId);
      if (dd.archivedByUserId) userIdSet.add(dd.archivedByUserId);
    }
    for (const dv of docVerRows) userIdSet.add(dv.uploadedByUserId);

    const userRows =
      userIdSet.size > 0
        ? await db
            .select({
              id: users.id,
              fullName: users.fullName,
              canonicalCode: users.canonicalCode,
              status: users.status,
            })
            .from(users)
            .where(inArray(users.id, Array.from(userIdSet)))
        : [];
    const userById = new Map(userRows.map((u) => [u.id, u]));

    const isAdmin = auth.activeRoleContext === 'ADMIN';
    const myActiveAssign = assignRows.find(
      (a) => a.userId === auth.userId && a.revokedAt === null,
    );
    const hasSeasonGrant = grants.some((g) => g.seasonId === drive.seasonId);
    const isSelfParticipant =
      auth.activeRoleContext === 'COORDINATOR'
        ? (await this.isSelfParticipantInDrives(db, auth.userId, [drive.id])).has(drive.id)
        : false;
    const peerDataHiddenForSelfConflict =
      auth.activeRoleContext === 'COORDINATOR' && isSelfParticipant;
    const canManage = isAdmin
      ? true
      : Boolean(
          myActiveAssign &&
            myActiveAssign.scope === 'FULL_COORDINATOR' &&
            myActiveAssign.status === 'ACTIVE' &&
            hasSeasonGrant &&
            !isSelfParticipant,
        );
    const confidentialContactsVisible = isAdmin
      ? true
      : Boolean(myActiveAssign && !isSelfParticipant);

    const internalDocIds = new Set<string>();
    const internalDocTitles: string[] = [];
    for (const dd of docRows) {
      if (dd.visibility === 'INTERNAL_ONLY') {
        internalDocIds.add(dd.id);
        const normTitle = dd.title.trim().toLowerCase();
        if (normTitle.length >= 2) internalDocTitles.push(normTitle);
      }
    }
    const internalDocVersionIds = new Set<string>();
    for (const dv of docVerRows) {
      if (internalDocIds.has(dv.documentId)) internalDocVersionIds.add(dv.id);
    }
    const mentionsInternalDoc = (text: string | null | undefined): boolean => {
      if (!text || internalDocTitles.length === 0) return false;
      const lower = text.toLowerCase();
      return internalDocTitles.some((t) => lower.includes(t));
    };

    const deadlineHistory: Record<string, DriveRoleDeadlineHistoryItem[]> = {};
    for (const dh of deadlineRows) {
      const actor = userById.get(dh.changedByUserId);
      const list = deadlineHistory[dh.driveRoleId] ?? [];
      list.push({
        id: dh.id,
        revisionNo: dh.revisionNo,
        previousCutoffAt: dh.previousCutoffAt ? dh.previousCutoffAt.toISOString() : null,
        newCutoffAt: dh.newCutoffAt.toISOString(),
        reason: dh.reason,
        changedByName: actor?.fullName ?? 'Former Staff',
        changedByCode: actor?.canonicalCode ?? 'UNKNOWN',
        changedByStatus: (actor?.status as UserStatus) ?? 'DEACTIVATED',
        actingRoleContext: dh.actingRoleContext,
        changedAt: dh.changedAt.toISOString(),
      });
      deadlineHistory[dh.driveRoleId] = list;
    }

    const roleRevisions: Record<string, DriveRoleRevisionItem[]> = {};
    for (const rv of revisionRows) {
      const actor = userById.get(rv.changedByUserId);
      const list = roleRevisions[rv.driveRoleId] ?? [];
      const sanitizedReason =
        !confidentialContactsVisible && mentionsInternalDoc(rv.changeReason)
          ? 'Document history entry restricted.'
          : rv.changeReason;
      const sanitizedLinkedDocVersions = confidentialContactsVisible
        ? (rv.linkedDocumentVersionIds ?? [])
        : (rv.linkedDocumentVersionIds ?? []).filter((vid) => !internalDocVersionIds.has(vid));
      list.push({
        id: rv.id,
        revisionNo: rv.revisionNo,
        changeType: rv.changeType,
        changeReason: sanitizedReason,
        changeCategories: rv.changeCategories ?? [],
        isMaterialChange: rv.isMaterialChange ?? false,
        requiresReconfirmation: rv.requiresReconfirmation ?? false,
        reconfirmationCutoffAt: rv.reconfirmationCutoffAt
          ? rv.reconfirmationCutoffAt.toISOString()
          : null,
        linkedDocumentVersionIds: sanitizedLinkedDocVersions,
        snapshotJson: rv.snapshotJson,
        changedByName: actor?.fullName ?? 'Former Staff',
        changedByCode: actor?.canonicalCode ?? 'UNKNOWN',
        changedByStatus: (actor?.status as UserStatus) ?? 'DEACTIVATED',
        actingRoleContext: rv.actingRoleContext,
        changedAt: rv.changedAt.toISOString(),
      });
      roleRevisions[rv.driveRoleId] = list;
    }

    const activity: DriveActivityItem[] = [];
    for (const au of auditRows) {
      if (!confidentialContactsVisible) {
        const isInternalDocAudit =
          au.entityType === 'drive_document' &&
          (internalDocIds.has(au.entityId) ||
            au.action === 'COI_INTERNAL_DOCUMENT_DENIED' ||
            au.action === 'UNASSIGNED_INTERNAL_DOCUMENT_DENIED' ||
            (au.metadataRedacted &&
              String((au.metadataRedacted as Record<string, unknown>).visibility ?? '') ===
                'INTERNAL_ONLY'));
        if (isInternalDocAudit) continue;
      }
      if (peerDataHiddenForSelfConflict && au.action.endsWith('_DENIED')) {
        continue;
      }
      const actor = au.actorUserId ? userById.get(au.actorUserId) : undefined;
      activity.push({
        id: `audit-${au.id}`,
        source: 'AUDIT',
        action: au.action,
        entityType: au.entityType,
        entityId: au.entityId,
        reason:
          !confidentialContactsVisible && mentionsInternalDoc(au.reason)
            ? 'Document activity entry restricted.'
            : au.reason,
        actorName: actor?.fullName ?? 'System',
        actorCode: actor?.canonicalCode ?? 'SYSTEM',
        actorStatus: (actor?.status as UserStatus) ?? 'ACTIVE',
        actingRoleContext: au.actingRoleContext,
        occurredAt: au.occurredAt.toISOString(),
        details: au.metadataRedacted ?? {},
      });
    }
    for (const dh of deadlineRows) {
      const actor = userById.get(dh.changedByUserId);
      activity.push({
        id: `deadline-${dh.id}`,
        source: 'DEADLINE_HISTORY',
        action: `DEADLINE_REVISION_${dh.revisionNo}`,
        entityType: 'drive_role',
        entityId: dh.driveRoleId,
        reason: dh.reason,
        actorName: actor?.fullName ?? 'Former Staff',
        actorCode: actor?.canonicalCode ?? 'UNKNOWN',
        actorStatus: (actor?.status as UserStatus) ?? 'DEACTIVATED',
        actingRoleContext: dh.actingRoleContext,
        occurredAt: dh.changedAt.toISOString(),
        details: {
          previousCutoffAt: dh.previousCutoffAt ? dh.previousCutoffAt.toISOString() : null,
          newCutoffAt: dh.newCutoffAt.toISOString(),
        },
      });
    }
    for (const rv of revisionRows) {
      const actor = userById.get(rv.changedByUserId);
      activity.push({
        id: `rev-${rv.id}`,
        source: 'ROLE_REVISION',
        action: `ROLE_${rv.changeType}_REV_${rv.revisionNo}`,
        entityType: 'drive_role',
        entityId: rv.driveRoleId,
        reason:
          !confidentialContactsVisible && mentionsInternalDoc(rv.changeReason)
            ? 'Document history entry restricted.'
            : rv.changeReason,
        actorName: actor?.fullName ?? 'Former Staff',
        actorCode: actor?.canonicalCode ?? 'UNKNOWN',
        actorStatus: (actor?.status as UserStatus) ?? 'DEACTIVATED',
        actingRoleContext: rv.actingRoleContext,
        occurredAt: rv.changedAt.toISOString(),
        details: {
          revisionNo: rv.revisionNo,
          status: rv.snapshotJson.status,
          jobType: rv.snapshotJson.jobType,
        },
      });
    }
    activity.sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    );

    const roleTitleById = new Map(roleRows.map((r) => [r.id, r.title]));
    const docRolesByDoc = new Map<string, string[]>();
    for (const link of docRoleRows) {
      const list = docRolesByDoc.get(link.documentId) ?? [];
      list.push(link.driveRoleId);
      docRolesByDoc.set(link.documentId, list);
    }
    const docVersByDoc = new Map<string, typeof docVerRows>();
    for (const v of docVerRows) {
      const list = docVersByDoc.get(v.documentId) ?? [];
      list.push(v);
      docVersByDoc.set(v.documentId, list);
    }

    // Filter INTERNAL_ONLY attachments strictly out for unassigned viewers & self-participants
    const visibleDocs: DriveDocumentView[] = docRows
      .filter((dd) => confidentialContactsVisible || dd.visibility === 'STUDENT_VISIBLE')
      .map((dd) => {
        const linkedRoleIds = docRolesByDoc.get(dd.id) ?? [];
        const creator = userById.get(dd.createdByUserId);
        const archiver = dd.archivedByUserId ? userById.get(dd.archivedByUserId) : undefined;
        const versions = (docVersByDoc.get(dd.id) ?? []).map((v) => {
          const up = userById.get(v.uploadedByUserId);
          return {
            id: v.id,
            versionNo: v.versionNo,
            originalFilename: v.originalFilename,
            mimeType: v.mimeType,
            byteSize: v.byteSize,
            sha256Hex: v.sha256Hex,
            changeReason: v.changeReason,
            uploadedByName: up?.fullName ?? 'Former Staff',
            uploadedByCode: up?.canonicalCode ?? 'UNKNOWN',
            uploadedByStatus: (up?.status as UserStatus) ?? 'DEACTIVATED',
            actingRoleContext: v.actingRoleContext,
            uploadedAt: v.uploadedAt.toISOString(),
          };
        });
        return {
          id: dd.id,
          driveId: dd.driveId,
          title: dd.title,
          description: dd.description,
          category: dd.category as DriveDocumentCategory,
          visibility: dd.visibility as DriveDocumentVisibility,
          isDriveCommon: dd.isDriveCommon,
          linkedRoleIds,
          linkedRoleTitles: linkedRoleIds.map((rid) => roleTitleById.get(rid) ?? 'Role'),
          status: dd.status as DriveDocumentStatus,
          activeVersionNo: dd.activeVersionNo,
          archiveReason: dd.archiveReason,
          archivedAt: dd.archivedAt ? dd.archivedAt.toISOString() : null,
          archivedByName: archiver?.fullName ?? null,
          createdByName: creator?.fullName ?? 'Former Staff',
          createdAt: dd.createdAt.toISOString(),
          updatedAt: dd.updatedAt.toISOString(),
          version: dd.version,
          versions,
        };
      });

    const mappedRoles = roleRows.map((r) =>
      mapRoleSummary(
        r,
        drive,
        season?.status ?? 'DRAFT',
        nowMs,
        confidentialContactsVisible,
        peerDataHiddenForSelfConflict ? 0 : (appCountByRole.get(r.id) ?? 0),
        peerDataHiddenForSelfConflict,
      ),
    );
    const recruitmentStageSummary = deriveDriveRecruitmentStageSummary({
      driveStatus: drive.status,
      seasonStatus: season?.status ?? 'DRAFT',
      roles: mappedRoles,
    });
    const activeFullCoordinatorCount = assignRows.filter(
      (a) =>
        a.revokedAt === null &&
        a.scope === 'FULL_COORDINATOR' &&
        a.status === 'ACTIVE',
    ).length;

    const creator = creatorRows[0];
    return {
      id: drive.id,
      driveCode: drive.driveCode,
      seasonId: drive.seasonId,
      seasonCode: season?.code ?? 'UNKNOWN',
      seasonName: season?.name ?? 'Unknown Season',
      seasonStatus: season?.status ?? 'DRAFT',
      companyName: drive.companyName,
      driveTitle: drive.driveTitle,
      companyWebsite: drive.companyWebsite,
      companyDescription: drive.companyDescription,
      timelineNotes: drive.timelineNotes,
      joiningDetails: drive.joiningDetails,
      additionalInstructions: drive.additionalInstructions,
      allowMultipleRoles: drive.allowMultipleRoles,
      status: drive.status,
      recruitmentStageSummary,
      cancellationReason: drive.cancellationReason,
      cancelledAt: drive.cancelledAt ? drive.cancelledAt.toISOString() : null,
      cancelledByName: cancellerRows[0]?.fullName ?? null,
      createdByName: creator?.fullName ?? 'Former Staff',
      createdByCode: creator?.canonicalCode ?? 'UNKNOWN',
      createdByStatus: (creator?.status as UserStatus) ?? 'DEACTIVATED',
      confidentialContactsVisible,
      recruiterContactName: confidentialContactsVisible ? drive.recruiterContactName : null,
      recruiterContactEmail: confidentialContactsVisible ? drive.recruiterContactEmail : null,
      recruiterContactPhone: confidentialContactsVisible ? drive.recruiterContactPhone : null,
      supportingRefUrl: confidentialContactsVisible ? drive.supportingRefUrl : null,
      isAssigned: Boolean(myActiveAssign),
      myAssignmentScope: (myActiveAssign?.scope as DriveAssignmentScope) ?? null,
      myAssignmentStatus: (myActiveAssign?.status as DriveAssignmentStatus) ?? null,
      isSelfParticipant,
      peerDataHiddenForSelfConflict,
      canManage,
      canManageDocuments: canManage,
      canAssignCoordinators: canManage,
      activeFullCoordinatorCount,
      roles: mappedRoles,
      documents: visibleDocs,
      assignments: assignRows.map((a) => {
        const by = userById.get(a.assignedByUserId);
        const revBy = a.revokedByUserId ? userById.get(a.revokedByUserId) : undefined;
        return {
          id: a.id,
          userId: a.userId,
          canonicalCode: a.canonicalCode,
          fullName: a.fullName,
          userStatus: a.userStatus as UserStatus,
          scope: a.scope as DriveAssignmentScope,
          status: a.status as DriveAssignmentStatus,
          isLegacyViewOnly: a.scope === 'VIEW_ONLY',
          lockReason: a.lockReason,
          assignedByName: by?.fullName ?? 'Former Staff',
          assignedByStatus: (by?.status as UserStatus) ?? 'DEACTIVATED',
          assignedAt: a.assignedAt.toISOString(),
          revokedAt: a.revokedAt ? a.revokedAt.toISOString() : null,
          revokedByName: revBy?.fullName ?? null,
          revokeReason: a.revokeReason ?? null,
        };
      }),
      deadlineHistory,
      roleRevisions,
      activity: activity.slice(0, 200),
      // Dual-role self-participants must NOT see peer notification batch totals (A2)
      cancellationNotifications: peerDataHiddenForSelfConflict
        ? []
        : cancelBatchRows.map((b) => ({
            id: b.id,
            businessEventId: b.driveRoleId ?? drive.id,
            eventType: b.batchType,
            recipientCount: b.recipientCount,
            inAppCount: b.inAppCount,
            emailCount: b.emailCount,
            status: b.status,
            createdAt: b.createdAt.toISOString(),
          })),
      version: drive.version,
      createdAt: drive.createdAt.toISOString(),
      updatedAt: drive.updatedAt.toISOString(),
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Mutations (PM-07 lock ordering + PM-03 denial audits + optimistic locks) */
  /* ------------------------------------------------------------------------ */

  async createDrive(
    auth: RequestAuthContext,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ drive: DriveDetailView; idempotentReplay: boolean }> {
    const parsed = CreateDriveRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid drive details.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();
    const payloadHash = stableJsonHash({
      actorUserId: auth.userId,
      seasonId: input.seasonId,
      driveCode: input.driveCode ?? null,
      companyName: input.companyName,
      driveTitle: input.driveTitle ?? null,
      companyWebsite: input.companyWebsite ?? null,
      companyDescription: input.companyDescription ?? null,
      recruiterContactName: input.recruiterContactName ?? null,
      recruiterContactEmail: input.recruiterContactEmail ?? null,
      recruiterContactPhone: input.recruiterContactPhone ?? null,
      supportingRefUrl: input.supportingRefUrl ?? null,
      timelineNotes: input.timelineNotes ?? null,
      joiningDetails: input.joiningDetails ?? null,
      additionalInstructions: input.additionalInstructions ?? null,
      allowMultipleRoles: input.allowMultipleRoles,
    });

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        // 1. Lock active role grant FIRST (PM-07)
        const grants = await tx
          .select({
            id: userRoleAssignments.id,
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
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

        const isAdmin = auth.activeRoleContext === 'ADMIN' && grants.some((g) => g.seasonId === null);
        const canCoordCreate =
          auth.activeRoleContext === 'COORDINATOR' &&
          grants.some((g) => g.seasonId === input.seasonId && g.canCreateDrives);
        if (!isAdmin && !canCoordCreate) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'INSUFFICIENT_ROLE',
              'You do not have permission to create drives in this placement season.',
            ),
            {
              seasonId: input.seasonId,
              actorUserId: auth.userId,
              actingRoleContext: auth.activeRoleContext,
              entityType: 'placement_season',
              entityId: input.seasonId,
              action: 'DRIVE_CREATE_DENIED',
              reason: 'Missing admin grant or coordinator can_create_drives grant for season.',
              requestId,
            },
          );
        }

        const [season] = await tx
          .select()
          .from(placementSeasons)
          .where(eq(placementSeasons.id, input.seasonId))
          .limit(1);
        if (!season) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'SEASON_NOT_FOUND', 'Placement season not found.');
        }
        if (season.status !== 'OPEN') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'SEASON_NOT_OPEN',
            'New drives can only be created inside an open placement season.',
          );
        }

        const now = await this.getDbClock(tx);
        const driveCode = input.driveCode ?? generateCode('DRV', input.companyName);
        const insertRows = await tx
          .insert(drives)
          .values({
            driveCode,
            seasonId: input.seasonId,
            companyName: input.companyName,
            driveTitle: input.driveTitle ?? null,
            companyWebsite: input.companyWebsite ?? null,
            companyDescription: input.companyDescription ?? null,
            recruiterContactName: input.recruiterContactName ?? null,
            recruiterContactEmail: input.recruiterContactEmail ?? null,
            recruiterContactPhone: input.recruiterContactPhone ?? null,
            supportingRefUrl: input.supportingRefUrl ?? null,
            timelineNotes: input.timelineNotes ?? null,
            joiningDetails: input.joiningDetails ?? null,
            additionalInstructions: input.additionalInstructions ?? null,
            allowMultipleRoles: input.allowMultipleRoles,
            status: 'DRAFT',
            idempotencyKey: input.idempotencyKey ?? null,
            idempotencyPayloadSha256: input.idempotencyKey ? payloadHash : null,
            createdByUserId: auth.userId,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: drives.idempotencyKey })
          .returning();

        const inserted = insertRows[0];
        if (!inserted) {
          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(drives)
              .where(eq(drives.idempotencyKey, input.idempotencyKey))
              .limit(1);
            if (existing) {
              if (
                existing.createdByUserId !== auth.userId ||
                existing.idempotencyPayloadSha256 !== payloadHash
              ) {
                throw new AccessError(
                  HttpStatus.CONFLICT,
                  'IDEMPOTENCY_CONFLICT',
                  'This submission key was already used with different drive details.',
                );
              }
              return {
                drive: await this.buildDriveDetail(tx, auth, grants, existing.id, now.getTime()),
                idempotentReplay: true,
              };
            }
          }
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CONFLICT',
            'Unable to create drive because a conflicting record already exists.',
          );
        }

        // Atomic creator assignment when created by a Coordinator (WORKFLOWS.md §2.1)
        if (auth.activeRoleContext === 'COORDINATOR') {
          await tx.insert(driveAssignments).values({
            driveId: inserted!.id,
            userId: auth.userId,
            scope: 'FULL_COORDINATOR',
            status: 'ACTIVE',
            assignedByUserId: auth.userId,
            assignedAt: now,
          });
        }

        await tx.insert(auditEvents).values({
          seasonId: input.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: inserted!.id,
          entityType: 'drive',
          entityId: inserted!.id,
          action: 'DRIVE_CREATED',
          reason: 'Draft placement drive created.',
          metadataRedacted: {
            drive_code: inserted!.driveCode,
            company_name: inserted!.companyName,
            allow_multiple_roles: inserted!.allowMultipleRoles,
          },
          requestId,
          occurredAt: now,
        });

        return {
          drive: await this.buildDriveDetail(tx, auth, grants, inserted!.id, now.getTime()),
          idempotentReplay: false,
        };
      });
    });
  }

  async updateDrive(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const parsed = UpdateDriveRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid drive update details.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        if (drive.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CANCELLED',
            'Cancelled drives are preserved for history and cannot be edited.',
          );
        }
        if (drive.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This drive was updated by someone else. Reload the latest details before saving.',
          );
        }

        const nextEmail =
          input.recruiterContactEmail !== undefined
            ? input.recruiterContactEmail
            : drive.recruiterContactEmail;
        const nextPhone =
          input.recruiterContactPhone !== undefined
            ? input.recruiterContactPhone
            : drive.recruiterContactPhone;

        if (!nextEmail?.trim() && !nextPhone?.trim()) {
          const openRoles = await tx
            .select({ id: driveRoles.id })
            .from(driveRoles)
            .where(
              and(eq(driveRoles.driveId, drive.id), eq(driveRoles.status, 'PUBLISHED_OPEN')),
            )
            .limit(1);
          if (openRoles.length > 0) {
            throw new AccessError(
              HttpStatus.UNPROCESSABLE_ENTITY,
              'RECRUITER_CONTACT_REQUIRED',
              'At least one recruiter email or phone number must remain on file while a role is open.',
            );
          }
        }

        const now = await this.getDbClock(tx);
        await tx
          .update(drives)
          .set({
            companyName: input.companyName ?? drive.companyName,
            driveTitle: input.driveTitle !== undefined ? input.driveTitle : drive.driveTitle,
            companyWebsite:
              input.companyWebsite !== undefined ? input.companyWebsite : drive.companyWebsite,
            companyDescription:
              input.companyDescription !== undefined
                ? input.companyDescription
                : drive.companyDescription,
            recruiterContactName:
              input.recruiterContactName !== undefined
                ? input.recruiterContactName
                : drive.recruiterContactName,
            recruiterContactEmail: nextEmail,
            recruiterContactPhone: nextPhone,
            supportingRefUrl:
              input.supportingRefUrl !== undefined
                ? input.supportingRefUrl
                : drive.supportingRefUrl,
            timelineNotes:
              input.timelineNotes !== undefined ? input.timelineNotes : drive.timelineNotes,
            joiningDetails:
              input.joiningDetails !== undefined ? input.joiningDetails : drive.joiningDetails,
            additionalInstructions:
              input.additionalInstructions !== undefined
                ? input.additionalInstructions
                : drive.additionalInstructions,
            allowMultipleRoles: input.allowMultipleRoles ?? drive.allowMultipleRoles,
            version: drive.version + 1,
            updatedAt: now,
          })
          .where(eq(drives.id, drive.id));

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'DRIVE_UPDATED',
          reason: input.changeReason ?? 'Updated drive details.',
          metadataRedacted: {
            previous_version: drive.version,
            new_version: drive.version + 1,
            changed_fields: Object.keys(input).filter(
              (k) => k !== 'expectedVersion' && k !== 'changeReason',
            ),
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async createRole(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const parsed = CreateDriveRoleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid role details.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        if (drive.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CANCELLED',
            'Cannot add a new role to a cancelled drive.',
          );
        }

        const now = await this.getDbClock(tx);
        const [insertedRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: input.roleCode ?? generateCode('ROLE', input.title),
            driveId: drive.id,
            seasonId: drive.seasonId,
            title: input.title,
            description: input.description,
            locations: input.locations.map((l) => l.trim()).filter(Boolean),
            workMode: input.workMode ?? null,
            jobType: input.jobType,
            ctcDisclosureStatus: input.ctcDisclosureStatus,
            annualCtcInr: input.annualCtcInr ?? null,
            stipendDisclosureStatus: input.stipendDisclosureStatus,
            monthlyStipendInr: input.monthlyStipendInr ?? null,
            fixedCtcInr: input.fixedCtcInr ?? null,
            variableCtcInr: input.variableCtcInr ?? null,
            bonusNotes: input.bonusNotes ?? null,
            internshipDurationMonths: input.internshipDurationMonths ?? null,
            ppoDetails: input.ppoDetails ?? null,
            eligibilitySummaryText: input.eligibilitySummaryText,
            displayCriteriaJson: (input.displayCriteria as Record<string, unknown> | null) ?? null,
            applicationInstructions: input.applicationInstructions ?? null,
            tentativeProcessStepsJson: input.tentativeProcessSteps as Array<Record<string, unknown>>,
            cutoffAt: input.cutoffAtUtc ? new Date(input.cutoffAtUtc) : null,
            deadlineRevisionNo: 1,
            status: 'DRAFT',
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await this.appendRoleRevision(
          tx,
          insertedRole!,
          'CREATED',
          'Draft job role added.',
          auth,
          now,
        );

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_role',
          entityId: insertedRole!.id,
          action: 'DRIVE_ROLE_CREATED',
          reason: 'Draft job role created.',
          metadataRedacted: {
            role_code: insertedRole!.roleCode,
            job_type: insertedRole!.jobType,
            ctc_disclosure_status: insertedRole!.ctcDisclosureStatus,
            stipend_disclosure_status: insertedRole!.stipendDisclosureStatus,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async updateRole(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const parsed = UpdateDriveRoleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid role update details.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const [role] = await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)))
          .for('update');
        if (!role) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
        }
        if (role.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_CANCELLED',
            'Cancelled roles are preserved for history and cannot be edited.',
          );
        }
        if (role.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This role was updated by someone else. Reload before saving.',
          );
        }

        // Published deadline changes MUST use the dedicated audited deadline endpoint
        if (role.status !== 'DRAFT' && input.cutoffAtUtc !== undefined) {
          const curIso = role.cutoffAt ? role.cutoffAt.toISOString() : null;
          if (curIso !== input.cutoffAtUtc) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'USE_DEADLINE_CHANGE_ENDPOINT',
              'Use the Change Deadline workflow (with mandatory reason) for published or closed roles.',
            );
          }
        }

        const nextJobType = (input.jobType ?? role.jobType) as JobType;
        const nextCtcStatus = (input.ctcDisclosureStatus ??
          role.ctcDisclosureStatus) as CompensationDisclosureStatus;
        const nextCtcAmt =
          input.annualCtcInr !== undefined ? input.annualCtcInr : role.annualCtcInr;
        const nextStipendStatus = (input.stipendDisclosureStatus ??
          role.stipendDisclosureStatus) as CompensationDisclosureStatus;
        const nextStipendAmt =
          input.monthlyStipendInr !== undefined
            ? input.monthlyStipendInr
            : role.monthlyStipendInr;

        const pairErrors = validateCompensationPairConsistency({
          jobType: nextJobType,
          ctcDisclosureStatus: nextCtcStatus,
          annualCtcInr: nextCtcAmt,
          stipendDisclosureStatus: nextStipendStatus,
          monthlyStipendInr: nextStipendAmt,
        });
        if (pairErrors.length > 0) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'COMPENSATION_VALIDATION_ERROR',
            pairErrors[0]!,
          );
        }

        const now = await this.getDbClock(tx);
        const nextDescription = input.description ?? role.description;
        const nextLocations = input.locations
          ? input.locations.map((l) => l.trim()).filter(Boolean)
          : role.locations;
        const nextCutoff =
          input.cutoffAtUtc !== undefined
            ? input.cutoffAtUtc
              ? new Date(input.cutoffAtUtc)
              : null
            : role.cutoffAt;

        if (role.status === 'PUBLISHED_OPEN') {
          const blockers = getRolePublishBlockers({
            description: nextDescription,
            locations: nextLocations,
            jobType: nextJobType,
            ctcDisclosureStatus: nextCtcStatus,
            annualCtcInr: nextCtcAmt,
            stipendDisclosureStatus: nextStipendStatus,
            monthlyStipendInr: nextStipendAmt,
            cutoffAt: nextCutoff ? nextCutoff.toISOString() : null,
            nowMs: now.getTime() - 1, // Don't fail edit solely because cutoff passed on other text edit
            recruiterContactEmail: drive.recruiterContactEmail,
            recruiterContactPhone: drive.recruiterContactPhone,
          }).filter((b) => !/strictly in the future/i.test(b));
          if (blockers.length > 0) {
            throw new AccessError(
              HttpStatus.UNPROCESSABLE_ENTITY,
              'PUBLISH_REQUIREMENT_VIOLATION',
              blockers[0]!,
            );
          }
        }

        const [updated] = await tx
          .update(driveRoles)
          .set({
            title: input.title ?? role.title,
            description: nextDescription,
            locations: nextLocations,
            workMode: input.workMode !== undefined ? input.workMode : role.workMode,
            jobType: nextJobType,
            ctcDisclosureStatus: nextCtcStatus,
            annualCtcInr: nextCtcAmt,
            stipendDisclosureStatus: nextStipendStatus,
            monthlyStipendInr: nextStipendAmt,
            fixedCtcInr: input.fixedCtcInr !== undefined ? input.fixedCtcInr : role.fixedCtcInr,
            variableCtcInr:
              input.variableCtcInr !== undefined ? input.variableCtcInr : role.variableCtcInr,
            bonusNotes: input.bonusNotes !== undefined ? input.bonusNotes : role.bonusNotes,
            internshipDurationMonths:
              input.internshipDurationMonths !== undefined
                ? input.internshipDurationMonths
                : role.internshipDurationMonths,
            ppoDetails: input.ppoDetails !== undefined ? input.ppoDetails : role.ppoDetails,
            eligibilitySummaryText: input.eligibilitySummaryText ?? role.eligibilitySummaryText,
            displayCriteriaJson:
              input.displayCriteria !== undefined
                ? (input.displayCriteria as Record<string, unknown> | null)
                : role.displayCriteriaJson,
            applicationInstructions:
              input.applicationInstructions !== undefined
                ? input.applicationInstructions
                : role.applicationInstructions,
            tentativeProcessStepsJson:
              input.tentativeProcessSteps !== undefined
                ? (input.tentativeProcessSteps as Array<Record<string, unknown>>)
                : role.tentativeProcessStepsJson,
            cutoffAt: nextCutoff,
            version: role.version + 1,
            updatedAt: now,
          })
          .where(eq(driveRoles.id, role.id))
          .returning();

        await this.appendRoleRevision(
          tx,
          updated!,
          'UPDATED',
          input.changeReason ?? 'Updated job role details.',
          auth,
          now,
          role,
        );

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_role',
          entityId: role.id,
          action: 'DRIVE_ROLE_UPDATED',
          reason: input.changeReason ?? 'Updated job role details.',
          metadataRedacted: {
            previous_version: role.version,
            new_version: role.version + 1,
            status: role.status,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async publishRole(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const parsed = PublishDriveRoleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Review confirmation is required before publishing.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        if (drive.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CANCELLED',
            'Cannot publish a role under a cancelled drive.',
          );
        }

        const [role] = await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)))
          .for('update');
        if (!role) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
        }
        if (role.status !== 'DRAFT') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_ALREADY_PUBLISHED',
            `Only draft roles can be published (current status: ${role.status}).`,
          );
        }
        if (role.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This role was updated since you opened the review checklist. Reload before publishing.',
          );
        }

        // Authoritative post-lock clock check
        const now = await this.getDbClock(tx);
        const blockers = getRolePublishBlockers({
          description: role.description,
          locations: role.locations,
          jobType: role.jobType as JobType,
          ctcDisclosureStatus: role.ctcDisclosureStatus as CompensationDisclosureStatus,
          annualCtcInr: role.annualCtcInr,
          stipendDisclosureStatus: role.stipendDisclosureStatus as CompensationDisclosureStatus,
          monthlyStipendInr: role.monthlyStipendInr,
          cutoffAt: role.cutoffAt ? role.cutoffAt.toISOString() : null,
          nowMs: now.getTime(),
          recruiterContactEmail: drive.recruiterContactEmail,
          recruiterContactPhone: drive.recruiterContactPhone,
        });
        if (blockers.length > 0) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'PUBLISH_INCOMPLETE',
            blockers.join(' '),
          );
        }

        const needsUndisclosedAck = requiresManualEligibilityForUndisclosedFte({
          jobType: role.jobType as JobType,
          ctcDisclosureStatus: role.ctcDisclosureStatus as CompensationDisclosureStatus,
        });
        if (needsUndisclosedAck && input.acknowledgeUndisclosedFtePolicy !== true) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'UNDISCLOSED_FTE_ACK_REQUIRED',
            'Acknowledge that undisclosed FTE CTC requires manual eligibility approval and never bypasses offer-limit restrictions.',
          );
        }

        if (drive.status === 'DRAFT') {
          await tx
            .update(drives)
            .set({ status: 'PUBLISHED', version: drive.version + 1, updatedAt: now })
            .where(eq(drives.id, drive.id));
        }

        const [published] = await tx
          .update(driveRoles)
          .set({
            status: 'PUBLISHED_OPEN',
            publishedAt: now,
            version: role.version + 1,
            updatedAt: now,
          })
          .where(eq(driveRoles.id, role.id))
          .returning();

        // Seed initial deadline history entry on publish
        await tx.insert(driveRoleDeadlineHistory).values({
          driveRoleId: role.id,
          revisionNo: 1,
          previousCutoffAt: null,
          newCutoffAt: role.cutoffAt!,
          reason: 'Initial published application deadline.',
          changedByUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          changedAt: now,
        });

        await this.appendRoleRevision(
          tx,
          published!,
          'PUBLISHED',
          needsUndisclosedAck
            ? 'Published role (undisclosed FTE CTC acknowledged — manual eligibility approval preserved).'
            : 'Published role (zero invitations sent automatically).',
          auth,
          now,
        );

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_role',
          entityId: role.id,
          action: 'DRIVE_ROLE_PUBLISHED',
          reason: 'Role published after pre-publish review (no notifications emitted).',
          metadataRedacted: {
            role_code: role.roleCode,
            cutoff_at: role.cutoffAt!.toISOString(),
            undisclosed_fte_ack: needsUndisclosedAck,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async setCommonDeadline(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const parsed = SetCommonDeadlineRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid common deadline request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        if (drive.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CANCELLED',
            'Cannot set deadlines on a cancelled drive.',
          );
        }
        const [season] = await tx
          .select({ status: placementSeasons.status })
          .from(placementSeasons)
          .where(eq(placementSeasons.id, drive.seasonId))
          .limit(1);
        if (season && (season.status === 'ARCHIVED' || season.status === 'ARCHIVING')) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'SEASON_NOT_OPEN',
            'Deadlines cannot be modified in an archived or closed placement season.',
          );
        }

        const uniqueRoleIds = Array.from(new Set(input.roleIds));
        const targetRoles = await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.driveId, drive.id), inArray(driveRoles.id, uniqueRoleIds)))
          .for('update');
        if (targetRoles.length !== uniqueRoleIds.length) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'ROLE_NOT_FOUND',
            'One or more selected roles do not belong to this drive.',
          );
        }

        const now = await this.getDbClock(tx);
        const newCutoff = new Date(input.newCutoffAtUtc);
        if (newCutoff.getTime() <= now.getTime()) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'DEADLINE_IN_PAST',
            'The common application deadline must be strictly in the future.',
          );
        }

        let totalInvalidated = 0;
        for (const role of targetRoles) {
          if (role.status === 'CANCELLED') {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'ROLE_CANCELLED',
              `Cannot change the deadline of cancelled role "${role.title}".`,
            );
          }
          const expectedVer = input.expectedVersions[role.id];
          if (expectedVer === undefined || role.version !== expectedVer) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'VERSION_CONFLICT',
              `Role "${role.title}" was updated by someone else. Reload before applying the common deadline.`,
            );
          }
          const isReopen = role.status === 'CLOSED';
          if (isReopen && !input.reopenClosedRoles) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'REOPEN_CONFIRMATION_REQUIRED',
              `Role "${role.title}" is manually closed. Enable "Reopen closed roles" to extend its deadline.`,
            );
          }
          if (isReopen && role.cutoffAt && newCutoff.getTime() <= role.cutoffAt.getTime()) {
            throw new AccessError(
              HttpStatus.UNPROCESSABLE_ENTITY,
              'DEADLINE_NOT_EXTENDED',
              `To reopen "${role.title}", the new deadline must be later than its previous cutoff.`,
            );
          }

          if (role.status === 'DRAFT') {
            const [updated] = await tx
              .update(driveRoles)
              .set({ cutoffAt: newCutoff, version: role.version + 1, updatedAt: now })
              .where(eq(driveRoles.id, role.id))
              .returning();
            await this.appendRoleRevision(
              tx,
              updated!,
              'UPDATED',
              `Common deadline set: ${input.reason}`,
              auth,
              now,
              role,
            );
            continue;
          }

          const maxHist = await tx.execute<{ max_rev: number | string }>(
            sql`SELECT COALESCE(MAX("revision_no"), 0) AS max_rev FROM "app"."drive_role_deadline_history" WHERE "drive_role_id" = ${role.id}`,
          );
          const nextDeadlineRev = Number(maxHist.rows[0]?.max_rev ?? 0) + 1;

          const [updated] = await tx
            .update(driveRoles)
            .set({
              cutoffAt: newCutoff,
              deadlineRevisionNo: nextDeadlineRev,
              status: 'PUBLISHED_OPEN',
              version: role.version + 1,
              updatedAt: now,
            })
            .where(eq(driveRoles.id, role.id))
            .returning();

          await tx.insert(driveRoleDeadlineHistory).values({
            driveRoleId: role.id,
            revisionNo: nextDeadlineRev,
            previousCutoffAt: role.cutoffAt,
            newCutoffAt: newCutoff,
            reason: input.reason,
            changedByUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            changedAt: now,
          });

          const invalidated = await tx
            .update(logicalNotifications)
            .set({ status: 'CANCELLED_OBSOLETE', supersededAt: now, updatedAt: now })
            .where(
              and(
                eq(logicalNotifications.businessEventId, role.id),
                eq(logicalNotifications.channel, 'EMAIL'),
                eq(logicalNotifications.status, 'PENDING_DISPATCH'),
              ),
            )
            .returning({ id: logicalNotifications.id });
          totalInvalidated += invalidated.length;

          await this.appendRoleRevision(
            tx,
            updated!,
            isReopen ? 'REOPENED' : 'DEADLINE_CHANGED',
            input.reason,
            auth,
            now,
            role,
          );
        }

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive',
          entityId: drive.id,
          action: 'DRIVE_COMMON_DEADLINE_APPLIED',
          reason: input.reason,
          metadataRedacted: {
            role_count: targetRoles.length,
            new_cutoff_at: newCutoff.toISOString(),
            reopen_closed_roles: input.reopenClosedRoles,
            invalidated_unsent_reminders: totalInvalidated,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      }),
    );
  }

  async changeDeadline(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const parsed = ChangeDriveRoleDeadlineRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid deadline change request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        if (drive.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'DRIVE_CANCELLED',
            'Cancelled drives cannot reopen or update application deadlines.',
          );
        }
        const [season] = await tx
          .select({ status: placementSeasons.status })
          .from(placementSeasons)
          .where(eq(placementSeasons.id, drive.seasonId))
          .limit(1);
        if (season && (season.status === 'ARCHIVED' || season.status === 'ARCHIVING')) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'SEASON_NOT_OPEN',
            'Applications cannot be extended or reopened in an archived or closed placement season.',
          );
        }

        const [role] = await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)))
          .for('update');
        if (!role) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
        }
        if (role.status === 'CANCELLED') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_CANCELLED',
            'Cancelled roles are terminal and cannot be reopened or extended.',
          );
        }
        if (role.status === 'DRAFT') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_DRAFT',
            'Update the draft role directly to set its initial deadline before publishing.',
          );
        }
        if (role.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This role was modified by someone else. Reload before changing the deadline.',
          );
        }

        const now = await this.getDbClock(tx);
        const newCutoff = new Date(input.newCutoffAtUtc);
        if (newCutoff.getTime() <= now.getTime()) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'DEADLINE_IN_PAST',
            'The updated application deadline must be strictly in the future.',
          );
        }
        if (role.cutoffAt && role.cutoffAt.getTime() === newCutoff.getTime()) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'DEADLINE_UNCHANGED',
            'Enter a different deadline than the current cutoff.',
          );
        }

        const wasExpiredOpen =
          role.status === 'PUBLISHED_OPEN' &&
          role.cutoffAt !== null &&
          role.cutoffAt.getTime() <= now.getTime();
        const wasManuallyClosed = role.status === 'CLOSED';
        const isReopen = wasExpiredOpen || wasManuallyClosed;

        if (wasManuallyClosed && input.reopenApplications !== true) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'REOPEN_CONFIRMATION_REQUIRED',
            'Confirm reopening applications to extend the deadline of a closed role.',
          );
        }
        if (wasManuallyClosed && role.cutoffAt && newCutoff.getTime() <= role.cutoffAt.getTime()) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'DEADLINE_NOT_EXTENDED',
            'To reopen a closed role, enter a new deadline later than the previous cutoff.',
          );
        }

        const maxHist = await tx.execute<{ max_rev: number | string }>(
          sql`SELECT COALESCE(MAX("revision_no"), 0) AS max_rev FROM "app"."drive_role_deadline_history" WHERE "drive_role_id" = ${role.id}`,
        );
        const nextDeadlineRev = Number(maxHist.rows[0]?.max_rev ?? 0) + 1;

        const [updated] = await tx
          .update(driveRoles)
          .set({
            cutoffAt: newCutoff,
            deadlineRevisionNo: nextDeadlineRev,
            status: 'PUBLISHED_OPEN',
            version: role.version + 1,
            updatedAt: now,
          })
          .where(eq(driveRoles.id, role.id))
          .returning();

        await tx.insert(driveRoleDeadlineHistory).values({
          driveRoleId: role.id,
          revisionNo: nextDeadlineRev,
          previousCutoffAt: role.cutoffAt,
          newCutoffAt: newCutoff,
          reason: input.reason,
          changedByUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          changedAt: now,
        });

        // Invalidate unsent EMAIL reminders referencing the obsolete deadline for this role
        // (Existing applications & already-dispatched emails remain completely preserved!)
        const invalidatedRes = await tx
          .update(logicalNotifications)
          .set({
            status: 'CANCELLED_OBSOLETE',
            supersededAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(logicalNotifications.businessEventId, role.id),
              eq(logicalNotifications.channel, 'EMAIL'),
              eq(logicalNotifications.status, 'PENDING_DISPATCH'),
            ),
          )
          .returning({ id: logicalNotifications.id });

        await this.appendRoleRevision(
          tx,
          updated!,
          isReopen ? 'REOPENED' : 'DEADLINE_CHANGED',
          input.reason,
          auth,
          now,
          role,
        );

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_role',
          entityId: role.id,
          action: isReopen ? 'DRIVE_ROLE_REOPENED_BY_DEADLINE' : 'DRIVE_ROLE_DEADLINE_CHANGED',
          reason: input.reason,
          metadataRedacted: {
            previous_cutoff_at: role.cutoffAt ? role.cutoffAt.toISOString() : null,
            new_cutoff_at: newCutoff.toISOString(),
            previous_status: role.status,
            reopened: isReopen,
            deadline_revision_no: nextDeadlineRev,
            invalidated_unsent_reminders: invalidatedRes.length,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async closeRole(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.');
    const parsed = CloseDriveRoleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid close request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const [role] = await tx
          .select()
          .from(driveRoles)
          .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)))
          .for('update');
        if (!role) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
        }
        if (role.status !== 'PUBLISHED_OPEN') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ROLE_NOT_OPEN',
            `Only open published roles can be closed (current status: ${role.status}).`,
          );
        }
        if (role.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This role was modified by someone else. Reload before closing.',
          );
        }

        const now = await this.getDbClock(tx);
        const [closed] = await tx
          .update(driveRoles)
          .set({
            status: 'CLOSED',
            closedAt: now,
            closeReason: input.reason,
            closedByUserId: auth.userId,
            version: role.version + 1,
            updatedAt: now,
          })
          .where(eq(driveRoles.id, role.id))
          .returning();

        await this.appendRoleRevision(tx, closed!, 'CLOSED', input.reason, auth, now);
        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_role',
          entityId: role.id,
          action: 'DRIVE_ROLE_CLOSED',
          reason: input.reason,
          metadataRedacted: { role_code: role.roleCode },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      });
    });
  }

  async getCancellationImpact(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string | null,
    requestId?: string,
  ): Promise<CancellationImpactSummary> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = rawRoleId
      ? parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.')
      : null;
    const { db } = this.requireDb();
    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const { summary } = await this.computeCancellationImpact(tx, driveId, roleId);
        return summary;
      }),
    );
  }

  async cancelDriveOrRole(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawRoleId: string | null,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ drive: DriveDetailView; impact: CancellationImpactSummary }> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const roleId = rawRoleId
      ? parseUuidOrThrow(rawRoleId, 'INVALID_ROLE_ID', 'Invalid role identifier.')
      : null;
    const parsed = CancelDriveOrRoleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Cancellation reason and confirmation are required.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () => {
      return db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const now = await this.getDbClock(tx);

        if (roleId === null) {
          if (drive.status === 'CANCELLED') {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'ALREADY_CANCELLED',
              'This drive is already cancelled.',
            );
          }
          if (drive.version !== input.expectedVersion) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'VERSION_CONFLICT',
              'This drive changed since you opened cancellation preview. Reload and try again.',
            );
          }
        } else {
          const [role] = await tx
            .select()
            .from(driveRoles)
            .where(and(eq(driveRoles.id, roleId), eq(driveRoles.driveId, drive.id)))
            .for('update');
          if (!role) {
            throw new AccessError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', 'Job role not found.');
          }
          if (role.status === 'CANCELLED') {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'ALREADY_CANCELLED',
              'This role is already cancelled.',
            );
          }
          if (role.version !== input.expectedVersion) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'VERSION_CONFLICT',
              'This role changed since you opened cancellation preview. Reload and try again.',
            );
          }
        }

        const { summary, roleIds, affectedUserIds } = await this.computeCancellationImpact(
          tx,
          drive.id,
          roleId,
        );

        // 1. Cancel target role(s) and drive (if full drive cancel)
        if (roleId === null) {
          await tx
            .update(drives)
            .set({
              status: 'CANCELLED',
              cancellationReason: input.reason,
              cancelledByUserId: auth.userId,
              cancelledAt: now,
              version: drive.version + 1,
              updatedAt: now,
            })
            .where(eq(drives.id, drive.id));
        }

        if (roleIds.length > 0) {
          const cancelledRoles = await tx
            .update(driveRoles)
            .set({
              status: 'CANCELLED',
              cancellationReason: input.reason,
              cancelledByUserId: auth.userId,
              cancelledAt: now,
              version: sql`${driveRoles.version} + 1`,
              updatedAt: now,
            })
            .where(inArray(driveRoles.id, roleIds))
            .returning();

          for (const cr of cancelledRoles) {
            await this.appendRoleRevision(tx, cr, 'CANCELLED', input.reason, auth, now);
          }

          // 2. Cancel DRAFT, SUBMITTED, AMENDED, AND LOCKED_CLOSED applications (snapshots kept!)
          await tx
            .update(applications)
            .set({
              status: 'CANCELLED_BY_DRIVE',
              cancelledAt: now,
              version: sql`${applications.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                inArray(applications.driveRoleId, roleIds),
                inArray(applications.status, ['DRAFT', 'SUBMITTED', 'AMENDED', 'LOCKED_CLOSED']),
              ),
            );

          // 3. Cancel unstarted/staged rounds ONLY (published completed_round_results remain immutable!)
          const allRounds = await tx
            .select({ id: recruitmentRounds.id })
            .from(recruitmentRounds)
            .where(inArray(recruitmentRounds.driveRoleId, roleIds));
          await tx
            .update(recruitmentRounds)
            .set({
              status: 'CANCELLED',
              version: sql`${recruitmentRounds.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                inArray(recruitmentRounds.driveRoleId, roleIds),
                inArray(recruitmentRounds.status, ['CONFIGURED', 'STAGED']),
              ),
            );

          // 4. Cancel upcoming participation decisions
          await tx
            .update(participationDecisions)
            .set({
              participationStatus: 'CANCELLED_BY_DRIVE',
              version: sql`${participationDecisions.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                inArray(participationDecisions.driveRoleId, roleIds),
                inArray(participationDecisions.participationStatus, [
                  'AWAITING_REPLY',
                  'CONFIRMED',
                ]),
              ),
            );

          // 5. Mark unsent PENDING_DISPATCH EMAIL reminders/notices CANCELLED_OBSOLETE
          //    (Already-dispatched emails remain untouched!)
          const businessIds = [...roleIds, ...allRounds.map((r) => r.id)];
          await tx
            .update(logicalNotifications)
            .set({
              status: 'CANCELLED_OBSOLETE',
              supersededAt: now,
              updatedAt: now,
            })
            .where(
              and(
                inArray(logicalNotifications.businessEventId, businessIds),
                eq(logicalNotifications.channel, 'EMAIL'),
                eq(logicalNotifications.status, 'PENDING_DISPATCH'),
              ),
            );

          // 6. Preserve verified offers intact & flag for Admin reconciliation
          await tx
            .update(verifiedOffers)
            .set({
              driveCancelledReviewFlag: true,
              version: sql`${verifiedOffers.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                inArray(verifiedOffers.driveRoleId, roleIds),
                sql`${verifiedOffers.verificationStatus} <> 'REVOKED_WITH_REASON'`,
              ),
            );

          // 7. Emit idempotent logical DRIVE_CANCELLATION notifications (SMTP worker runs in Task 5.4)
          if (affectedUserIds.length > 0) {
            const eventId = roleId ?? drive.id;
            const previewToken = sha256Hex(`${eventId}:DRIVE_CANCELLATION:${now.toISOString()}`);
            const [batch] = await tx
              .insert(notificationBatches)
              .values({
                driveRoleId: roleId ?? roleIds[0]!,
                batchType: 'DRIVE_CANCELLATION',
                recipientCount: affectedUserIds.length,
                inAppCount: affectedUserIds.length,
                emailCount: affectedUserIds.length,
                previewTokenSha256: previewToken,
                confirmedByUserId: auth.userId,
                confirmedAt: now,
                status: 'CONFIRMED_ENQUEUED',
                createdAt: now,
              })
              .returning();

            const safeBody = `A placement ${roleId ? 'role' : 'drive'} (${drive.companyName}) has been cancelled. Historical records remain preserved.`;
            const payloadHash = sha256Hex(
              JSON.stringify({ eventId, companyName: drive.companyName, safeBody }),
            );
            for (const uid of affectedUserIds) {
              for (const channel of ['IN_APP', 'EMAIL'] as const) {
                const idem = sha256Hex(
                  `${eventId}:DRIVE_CANCELLATION:1:${uid}:${channel}`,
                );
                await tx
                  .insert(logicalNotifications)
                  .values({
                    batchId: batch!.id,
                    businessEventId: eventId,
                    eventType: 'DRIVE_CANCELLATION',
                    eventRevision: 1,
                    recipientUserId: uid,
                    channel,
                    idempotencyKey: idem,
                    payloadSha256: payloadHash,
                    isGeneralAnnouncement: false,
                    subjectTemplateKey: 'drive_cancellation_v1',
                    safeBodyPreview: safeBody,
                    status: channel === 'IN_APP' ? 'IN_APP_PUBLISHED' : 'PENDING_DISPATCH',
                    createdAt: now,
                    updatedAt: now,
                  })
                  .onConflictDoNothing({ target: logicalNotifications.idempotencyKey });
              }
            }
          }
        }

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: roleId ? 'drive_role' : 'drive',
          entityId: roleId ?? drive.id,
          action: roleId ? 'DRIVE_ROLE_CANCELLED' : 'DRIVE_CANCELLED',
          reason: input.reason,
          metadataRedacted: { ...summary },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return {
          drive: await this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime()),
          impact: summary,
        };
      });
    });
  }

  async assignCoordinator(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const parsed = AssignCoordinatorRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid coordinator assignment request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        // Equal management permissions: ADMIN or matching-season non-self-participant FULL_COORDINATOR
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);

        // Coordinators cannot assign non-equal scopes (privilege/scope guard)
        if (auth.activeRoleContext !== 'ADMIN' && input.scope !== 'FULL_COORDINATOR') {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'COORDINATOR_SCOPE_RESTRICTED',
              'Assigned coordinators can only grant equal full management access.',
            ),
            {
              seasonId: drive.seasonId,
              actorUserId: auth.userId,
              actingRoleContext: auth.activeRoleContext,
              effectiveDriveId: drive.id,
              entityType: 'drive_assignment',
              entityId: drive.id,
              action: 'DRIVE_ASSIGN_SCOPE_DENIED',
              reason: 'Coordinator attempted to assign restricted non-equal scope.',
              requestId,
            },
          );
        }

        const [targetGrant] = await tx
          .select({ id: userRoleAssignments.id })
          .from(userRoleAssignments)
          .innerJoin(users, eq(users.id, userRoleAssignments.userId))
          .where(
            and(
              eq(userRoleAssignments.userId, input.userId),
              eq(userRoleAssignments.seasonId, drive.seasonId),
              eq(userRoleAssignments.role, 'COORDINATOR'),
              isNull(userRoleAssignments.revokedAt),
              eq(users.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        if (!targetGrant) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'INVALID_COORDINATOR_TARGET',
            'Selected user does not hold an active Coordinator role for this placement season.',
          );
        }

        // Prevent assigning a coordinator who already participates as a student candidate in this drive
        const targetSelfDrives = await this.isSelfParticipantInDrives(tx, input.userId, [drive.id]);
        if (targetSelfDrives.has(drive.id)) {
          throw new AccessError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'TARGET_IS_DRIVE_PARTICIPANT',
            'This coordinator participates as a student candidate in this drive and cannot be assigned to manage it.',
          );
        }

        const [existing] = await tx
          .select()
          .from(driveAssignments)
          .where(
            and(
              eq(driveAssignments.driveId, drive.id),
              eq(driveAssignments.userId, input.userId),
              isNull(driveAssignments.revokedAt),
            ),
          )
          .limit(1);
        if (existing) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'ALREADY_ASSIGNED',
            existing.scope === 'VIEW_ONLY'
              ? 'This coordinator already holds a legacy read-only assignment; it cannot be silently elevated.'
              : 'This coordinator is already assigned to this drive.',
          );
        }

        const now = await this.getDbClock(tx);
        const [assigned] = await tx
          .insert(driveAssignments)
          .values({
            driveId: drive.id,
            userId: input.userId,
            scope: input.scope,
            status: 'ACTIVE',
            assignedByUserId: auth.userId,
            assignedAt: now,
          })
          .returning();

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_assignment',
          entityId: assigned!.id,
          action: 'DRIVE_COORDINATOR_ASSIGNED',
          reason: `Assigned coordinator with ${input.scope} scope.`,
          metadataRedacted: { coordinator_user_id: input.userId, scope: input.scope },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      }),
    );
  }

  async revokeAssignment(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawAssignmentId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const assignmentId = parseUuidOrThrow(
      rawAssignmentId,
      'INVALID_ASSIGNMENT_ID',
      'Invalid assignment identifier.',
    );
    const parsed = RevokeDriveAssignmentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Provide a reason for removing this assignment.',
      );
    }
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        // Serialized under drive FOR UPDATE lock so concurrent removals cannot orphan an active drive
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);

        const [assignment] = await tx
          .select()
          .from(driveAssignments)
          .where(
            and(
              eq(driveAssignments.id, assignmentId),
              eq(driveAssignments.driveId, drive.id),
              isNull(driveAssignments.revokedAt),
            ),
          )
          .for('update');
        if (!assignment) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'ASSIGNMENT_NOT_FOUND',
            'Active coordinator assignment not found.',
          );
        }

        // Prevent accidental orphaning of active drives
        if (assignment.scope === 'FULL_COORDINATOR' && assignment.status === 'ACTIVE' && drive.status !== 'CANCELLED') {
          const [season] = await tx
            .select({ status: placementSeasons.status })
            .from(placementSeasons)
            .where(eq(placementSeasons.id, drive.seasonId))
            .limit(1);
          const otherFull = await tx
            .select({ id: driveAssignments.id })
            .from(driveAssignments)
            .where(
              and(
                eq(driveAssignments.driveId, drive.id),
                eq(driveAssignments.scope, 'FULL_COORDINATOR'),
                eq(driveAssignments.status, 'ACTIVE'),
                isNull(driveAssignments.revokedAt),
                ne(driveAssignments.id, assignment.id),
              ),
            );
          const allowAdminOverride =
            auth.activeRoleContext === 'ADMIN' && parsed.data.allowOrphanDrive === true;
          if (otherFull.length === 0 && season?.status === 'OPEN' && !allowAdminOverride) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'LAST_COORDINATOR_REQUIRED',
              'Assign another coordinator before removing the last active coordinator on this drive.',
            );
          }
        }

        const now = await this.getDbClock(tx);
        await tx
          .update(driveAssignments)
          .set({
            status: 'REVOKED',
            revokedAt: now,
            revokedByUserId: auth.userId,
            revokeReason: parsed.data.reason,
          })
          .where(eq(driveAssignments.id, assignment.id));

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_assignment',
          entityId: assignment.id,
          action: 'DRIVE_COORDINATOR_REVOKED',
          reason: parsed.data.reason,
          metadataRedacted: {
            coordinator_user_id: assignment.userId,
            previous_scope: assignment.scope,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      }),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Direct PDF JD & Supporting Documents (Section A)                         */
  /* ------------------------------------------------------------------------ */

  async uploadDocument(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawMetaHeader: string | undefined,
    rawPdfBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const metaParsed = UploadDriveDocumentMetaSchema.safeParse(parseDocumentMetaHeader(rawMetaHeader));
    if (!metaParsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        metaParsed.error.issues[0]?.message ?? 'Invalid document metadata.',
      );
    }
    const meta = metaParsed.data;
    const pdf = validateDrivePdfBuffer(rawPdfBody, meta.originalFilename);
    const buf = rawPdfBody as Buffer;
    const { db } = this.requireDb();

    const docId = crypto.randomUUID();
    const storageKey = this.pdfStorage.buildStorageKey(driveId, docId, 1);
    let wroteFile = false;

    try {
      return await runWithDenialAudit(db, async () =>
        db.transaction(async (tx) => {
          const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
          if (drive.status === 'CANCELLED') {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'DRIVE_CANCELLED',
              'Cannot upload new documents to a cancelled drive.',
            );
          }

          const uniqueRoleIds = Array.from(new Set(meta.roleIds));
          let validRoles: DriveRoleRow[] = [];
          if (uniqueRoleIds.length > 0) {
            validRoles = await tx
              .select()
              .from(driveRoles)
              .where(and(eq(driveRoles.driveId, drive.id), inArray(driveRoles.id, uniqueRoleIds)));
            if (validRoles.length !== uniqueRoleIds.length) {
              throw new AccessError(
                HttpStatus.NOT_FOUND,
                'ROLE_NOT_FOUND',
                'One or more linked job roles do not belong to this drive.',
              );
            }
          }

          await this.pdfStorage.writeAtomic(storageKey, buf);
          wroteFile = true;

          const now = await this.getDbClock(tx);
          await tx.insert(driveDocuments).values({
            id: docId,
            driveId: drive.id,
            seasonId: drive.seasonId,
            title: meta.title,
            description: meta.description ?? null,
            category: meta.category,
            visibility: meta.visibility,
            isDriveCommon: meta.isDriveCommon,
            status: 'ACTIVE',
            activeVersionNo: 1,
            createdByUserId: auth.userId,
            version: 1,
            createdAt: now,
            updatedAt: now,
          });

          await tx.insert(driveDocumentVersions).values({
            documentId: docId,
            driveId: drive.id,
            versionNo: 1,
            originalFilename: pdf.safeFilename,
            mimeType: 'application/pdf',
            byteSize: pdf.byteSize,
            sha256Hex: pdf.sha256Hex,
            storageKey,
            changeReason: meta.changeReason ?? 'Initial PDF upload.',
            uploadedByUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            uploadedAt: now,
          });

          if (uniqueRoleIds.length > 0) {
            await tx.insert(driveDocumentRoles).values(
              uniqueRoleIds.map((rid) => ({
                driveId: drive.id,
                documentId: docId,
                driveRoleId: rid,
                linkedByUserId: auth.userId,
                linkedAt: now,
              })),
            );
          }

          // Snapshot student-visible JD attachments on affected role revisions
          if (meta.visibility === 'STUDENT_VISIBLE') {
            const affectedRoles = meta.isDriveCommon
              ? await tx.select().from(driveRoles).where(eq(driveRoles.driveId, drive.id))
              : validRoles;
            for (const ar of affectedRoles) {
              if (ar.status !== 'CANCELLED') {
                await this.appendRoleRevision(
                  tx,
                  ar,
                  'UPDATED',
                  `Document attached: ${meta.title}`,
                  auth,
                  now,
                  ar,
                  ['DOCUMENTS'],
                );
              }
            }
          }

          await tx.insert(auditEvents).values({
            seasonId: drive.seasonId,
            actorUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            effectiveDriveId: drive.id,
            entityType: 'drive_document',
            entityId: docId,
            action: 'DRIVE_DOCUMENT_UPLOADED',
            reason: meta.changeReason ?? 'PDF attachment uploaded.',
            metadataRedacted: {
              category: meta.category,
              visibility: meta.visibility,
              is_drive_common: meta.isDriveCommon,
              linked_role_count: uniqueRoleIds.length,
              byte_size: pdf.byteSize,
              version_no: 1,
            },
            requestId,
            occurredAt: now,
          });

          const grants = await tx
            .select({
              seasonId: userRoleAssignments.seasonId,
              canCreateDrives: userRoleAssignments.canCreateDrives,
            })
            .from(userRoleAssignments)
            .where(
              and(
                eq(userRoleAssignments.userId, auth.userId),
                eq(userRoleAssignments.role, auth.activeRoleContext),
                isNull(userRoleAssignments.revokedAt),
              ),
            );
          return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
        }),
      );
    } catch (err) {
      if (wroteFile) await this.pdfStorage.deleteBestEffort(storageKey);
      throw err;
    }
  }

  async replaceDocument(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawDocId: string,
    rawMetaHeader: string | undefined,
    rawPdfBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const docId = parseUuidOrThrow(rawDocId, 'INVALID_DOCUMENT_ID', 'Invalid document identifier.');
    const metaParsed = ReplaceDriveDocumentMetaSchema.safeParse(parseDocumentMetaHeader(rawMetaHeader));
    if (!metaParsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        metaParsed.error.issues[0]?.message ?? 'Invalid document replacement details.',
      );
    }
    const meta = metaParsed.data;
    const pdf = validateDrivePdfBuffer(rawPdfBody, meta.originalFilename);
    const buf = rawPdfBody as Buffer;
    const { db } = this.requireDb();

    let storageKey = '';
    let wroteFile = false;

    try {
      return await runWithDenialAudit(db, async () =>
        db.transaction(async (tx) => {
          const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
          const [doc] = await tx
            .select()
            .from(driveDocuments)
            .where(and(eq(driveDocuments.id, docId), eq(driveDocuments.driveId, drive.id)))
            .for('update');
          if (!doc) {
            throw new AccessError(HttpStatus.NOT_FOUND, 'DOCUMENT_NOT_FOUND', 'Document not found.');
          }
          if (doc.status === 'ARCHIVED') {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'DOCUMENT_ARCHIVED',
              'Archived documents cannot be replaced.',
            );
          }
          if (doc.version !== meta.expectedVersion) {
            throw new AccessError(
              HttpStatus.CONFLICT,
              'VERSION_CONFLICT',
              'This document was updated by someone else. Reload before uploading a replacement.',
            );
          }

          const nextVersionNo = doc.activeVersionNo + 1;
          storageKey = this.pdfStorage.buildStorageKey(drive.id, doc.id, nextVersionNo);
          await this.pdfStorage.writeAtomic(storageKey, buf);
          wroteFile = true;

          const now = await this.getDbClock(tx);
          await tx.insert(driveDocumentVersions).values({
            documentId: doc.id,
            driveId: drive.id,
            versionNo: nextVersionNo,
            originalFilename: pdf.safeFilename,
            mimeType: 'application/pdf',
            byteSize: pdf.byteSize,
            sha256Hex: pdf.sha256Hex,
            storageKey,
            changeReason: meta.changeReason,
            uploadedByUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            uploadedAt: now,
          });

          await tx
            .update(driveDocuments)
            .set({
              activeVersionNo: nextVersionNo,
              version: doc.version + 1,
              updatedAt: now,
            })
            .where(eq(driveDocuments.id, doc.id));

          if (doc.visibility === 'STUDENT_VISIBLE') {
            const links = await tx
              .select({ driveRoleId: driveDocumentRoles.driveRoleId })
              .from(driveDocumentRoles)
              .where(
                and(eq(driveDocumentRoles.documentId, doc.id), isNull(driveDocumentRoles.unlinkedAt)),
              );
            const affectedRoles = doc.isDriveCommon
              ? await tx.select().from(driveRoles).where(eq(driveRoles.driveId, drive.id))
              : links.length > 0
                ? await tx
                    .select()
                    .from(driveRoles)
                    .where(inArray(driveRoles.id, links.map((l) => l.driveRoleId)))
                : [];
            for (const ar of affectedRoles) {
              if (ar.status !== 'CANCELLED') {
                await this.appendRoleRevision(
                  tx,
                  ar,
                  'UPDATED',
                  `Document replaced (${doc.title} v${nextVersionNo}): ${meta.changeReason}`,
                  auth,
                  now,
                  ar,
                  ['DOCUMENTS'],
                );
              }
            }
          }

          await tx.insert(auditEvents).values({
            seasonId: drive.seasonId,
            actorUserId: auth.userId,
            actingRoleContext: auth.activeRoleContext,
            effectiveDriveId: drive.id,
            entityType: 'drive_document',
            entityId: doc.id,
            action: 'DRIVE_DOCUMENT_REPLACED',
            reason: meta.changeReason,
            metadataRedacted: {
              previous_version_no: doc.activeVersionNo,
              new_version_no: nextVersionNo,
              byte_size: pdf.byteSize,
            },
            requestId,
            occurredAt: now,
          });

          const grants = await tx
            .select({
              seasonId: userRoleAssignments.seasonId,
              canCreateDrives: userRoleAssignments.canCreateDrives,
            })
            .from(userRoleAssignments)
            .where(
              and(
                eq(userRoleAssignments.userId, auth.userId),
                eq(userRoleAssignments.role, auth.activeRoleContext),
                isNull(userRoleAssignments.revokedAt),
              ),
            );
          return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
        }),
      );
    } catch (err) {
      if (wroteFile && storageKey) await this.pdfStorage.deleteBestEffort(storageKey);
      throw err;
    }
  }

  async updateDocument(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawDocId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const docId = parseUuidOrThrow(rawDocId, 'INVALID_DOCUMENT_ID', 'Invalid document identifier.');
    const parsed = UpdateDriveDocumentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid document update request.',
      );
    }
    const input = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const [doc] = await tx
          .select()
          .from(driveDocuments)
          .where(and(eq(driveDocuments.id, docId), eq(driveDocuments.driveId, drive.id)))
          .for('update');
        if (!doc) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        }
        if (doc.version !== input.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This document was updated by someone else. Reload before saving.',
          );
        }

        const nextCommon = input.isDriveCommon ?? doc.isDriveCommon;
        const now = await this.getDbClock(tx);

        if (input.roleIds !== undefined) {
          const desired = Array.from(new Set(input.roleIds));
          if (!nextCommon && desired.length === 0) {
            throw new AccessError(
              HttpStatus.BAD_REQUEST,
              'DOCUMENT_SCOPE_REQUIRED',
              'Mark the document as Drive-common or keep at least one linked job role.',
            );
          }
          if (desired.length > 0) {
            const validRoles = await tx
              .select({ id: driveRoles.id })
              .from(driveRoles)
              .where(and(eq(driveRoles.driveId, drive.id), inArray(driveRoles.id, desired)));
            if (validRoles.length !== desired.length) {
              throw new AccessError(
                HttpStatus.NOT_FOUND,
                'ROLE_NOT_FOUND',
                'One or more linked roles do not belong to this drive.',
              );
            }
          }
          const currentLinks = await tx
            .select()
            .from(driveDocumentRoles)
            .where(
              and(eq(driveDocumentRoles.documentId, doc.id), isNull(driveDocumentRoles.unlinkedAt)),
            );
          const currentSet = new Set(currentLinks.map((l) => l.driveRoleId));
          const desiredSet = new Set(desired);

          for (const cur of currentLinks) {
            if (!desiredSet.has(cur.driveRoleId)) {
              await tx
                .update(driveDocumentRoles)
                .set({ unlinkedByUserId: auth.userId, unlinkedAt: now })
                .where(eq(driveDocumentRoles.id, cur.id));
            }
          }
          const toAdd = desired.filter((rid) => !currentSet.has(rid));
          if (toAdd.length > 0) {
            await tx.insert(driveDocumentRoles).values(
              toAdd.map((rid) => ({
                driveId: drive.id,
                documentId: doc.id,
                driveRoleId: rid,
                linkedByUserId: auth.userId,
                linkedAt: now,
              })),
            );
          }
        }

        await tx
          .update(driveDocuments)
          .set({
            title: input.title ?? doc.title,
            description: input.description !== undefined ? input.description : doc.description,
            category: input.category ?? doc.category,
            visibility: input.visibility ?? doc.visibility,
            isDriveCommon: nextCommon,
            version: doc.version + 1,
            updatedAt: now,
          })
          .where(eq(driveDocuments.id, doc.id));

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_document',
          entityId: doc.id,
          action: 'DRIVE_DOCUMENT_UPDATED',
          reason: input.changeReason ?? 'Document metadata or role association updated.',
          metadataRedacted: {
            visibility: input.visibility ?? doc.visibility,
            is_drive_common: nextCommon,
          },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      }),
    );
  }

  async archiveDocument(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawDocId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<DriveDetailView> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const docId = parseUuidOrThrow(rawDocId, 'INVALID_DOCUMENT_ID', 'Invalid document identifier.');
    const parsed = ArchiveDriveDocumentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Provide a reason for archiving this document.',
      );
    }
    const { db } = this.requireDb();

    return runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        const drive = await this.lockManagedDriveInTx(tx, auth, driveId, requestId);
        const [doc] = await tx
          .select()
          .from(driveDocuments)
          .where(and(eq(driveDocuments.id, docId), eq(driveDocuments.driveId, drive.id)))
          .for('update');
        if (!doc) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        }
        if (doc.status === 'ARCHIVED') {
          throw new AccessError(HttpStatus.CONFLICT, 'ALREADY_ARCHIVED', 'Document is already archived.');
        }
        if (doc.version !== parsed.data.expectedVersion) {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'This document was updated by someone else. Reload before archiving.',
          );
        }

        const now = await this.getDbClock(tx);
        await tx
          .update(driveDocuments)
          .set({
            status: 'ARCHIVED',
            archiveReason: parsed.data.reason,
            archivedByUserId: auth.userId,
            archivedAt: now,
            version: doc.version + 1,
            updatedAt: now,
          })
          .where(eq(driveDocuments.id, doc.id));

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_document',
          entityId: doc.id,
          action: 'DRIVE_DOCUMENT_ARCHIVED',
          reason: parsed.data.reason,
          metadataRedacted: { preserved_version_count: doc.activeVersionNo },
          requestId,
          occurredAt: now,
        });

        const grants = await tx
          .select({
            seasonId: userRoleAssignments.seasonId,
            canCreateDrives: userRoleAssignments.canCreateDrives,
          })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, auth.userId),
              eq(userRoleAssignments.role, auth.activeRoleContext),
              isNull(userRoleAssignments.revokedAt),
            ),
          );
        return this.buildDriveDetail(tx, auth, grants, drive.id, now.getTime());
      }),
    );
  }

  async readDocumentVersion(
    auth: RequestAuthContext,
    rawDriveId: string,
    rawDocId: string,
    rawVersionNo: string,
    mode: 'PREVIEW' | 'DOWNLOAD',
    requestId?: string,
  ): Promise<{ buffer: Buffer; filename: string; sha256Hex: string }> {
    const driveId = parseUuidOrThrow(rawDriveId, 'INVALID_DRIVE_ID', 'Invalid drive identifier.');
    const docId = parseUuidOrThrow(rawDocId, 'INVALID_DOCUMENT_ID', 'Invalid document identifier.');
    const verNo = Number(rawVersionNo);
    if (!Number.isInteger(verNo) || verNo < 1) {
      throw new AccessError(HttpStatus.BAD_REQUEST, 'INVALID_VERSION_NO', 'Invalid document version.');
    }

    const { db } = this.requireDb();
    await this.assertActiveStaffInDb(db, auth);

    const fileMeta = await runWithDenialAudit(db, async () =>
      db.transaction(async (tx) => {
        const [drive] = await tx.select().from(drives).where(eq(drives.id, driveId)).limit(1);
        if (!drive) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
        }
        const [doc] = await tx
          .select()
          .from(driveDocuments)
          .where(and(eq(driveDocuments.id, docId), eq(driveDocuments.driveId, drive.id)))
          .limit(1);
        if (!doc) {
          throw new AccessError(HttpStatus.NOT_FOUND, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        }

        const isAdmin = auth.activeRoleContext === 'ADMIN';
        let canReadInternal = isAdmin;
        if (!isAdmin) {
          const [assign] = await tx
            .select({ id: driveAssignments.id })
            .from(driveAssignments)
            .where(
              and(
                eq(driveAssignments.driveId, drive.id),
                eq(driveAssignments.userId, auth.userId),
                isNull(driveAssignments.revokedAt),
              ),
            )
            .limit(1);
          const selfConflict = (
            await this.isSelfParticipantInDrives(tx, auth.userId, [drive.id])
          ).has(drive.id);

          if (doc.visibility === 'INTERNAL_ONLY' && (!assign || selfConflict)) {
            throw new DenialWithAuditError(
              new AccessError(
                HttpStatus.FORBIDDEN,
                selfConflict
                  ? 'CONFLICT_OF_INTEREST_DOCUMENT_FORBIDDEN'
                  : 'INTERNAL_DOCUMENT_FORBIDDEN',
                selfConflict
                  ? 'Internal documents are restricted because you are a participant in this drive.'
                  : 'Internal documents are restricted to assigned coordinators and administrators.',
              ),
              {
                seasonId: drive.seasonId,
                actorUserId: auth.userId,
                actingRoleContext: auth.activeRoleContext,
                effectiveDriveId: drive.id,
                entityType: 'drive_document',
                entityId: doc.id,
                action: selfConflict
                  ? 'COI_INTERNAL_DOCUMENT_DENIED'
                  : 'UNASSIGNED_INTERNAL_DOCUMENT_DENIED',
                reason: 'Blocked access to internal-only drive document.',
                requestId,
              },
            );
          }
          canReadInternal = Boolean(assign && !selfConflict);
        }
        if (doc.visibility === 'INTERNAL_ONLY' && !canReadInternal) {
          throw new AccessError(HttpStatus.FORBIDDEN, 'INTERNAL_DOCUMENT_FORBIDDEN', 'Forbidden.');
        }

        const [ver] = await tx
          .select()
          .from(driveDocumentVersions)
          .where(
            and(
              eq(driveDocumentVersions.documentId, doc.id),
              eq(driveDocumentVersions.versionNo, verNo),
            ),
          )
          .limit(1);
        if (!ver) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'DOCUMENT_VERSION_NOT_FOUND',
            'Requested PDF version not found.',
          );
        }

        await tx.insert(auditEvents).values({
          seasonId: drive.seasonId,
          actorUserId: auth.userId,
          actingRoleContext: auth.activeRoleContext,
          effectiveDriveId: drive.id,
          entityType: 'drive_document',
          entityId: doc.id,
          action: mode === 'PREVIEW' ? 'DRIVE_DOCUMENT_PREVIEWED' : 'DRIVE_DOCUMENT_DOWNLOADED',
          reason: `Authorized ${mode.toLowerCase()} of v${ver.versionNo}.`,
          metadataRedacted: { version_no: ver.versionNo, visibility: doc.visibility },
          requestId,
        });

        return {
          storageKey: ver.storageKey,
          filename: ver.originalFilename,
          sha256Hex: ver.sha256Hex,
        };
      }),
    );

    const buffer = await this.pdfStorage.readVerified(fileMeta.storageKey, fileMeta.sha256Hex);
    return { buffer, filename: fileMeta.filename, sha256Hex: fileMeta.sha256Hex };
  }
}
