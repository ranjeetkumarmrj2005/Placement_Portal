import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  canonicalizeResumePayload,
  classifyResumeLink,
  findRestrictedResumeFields,
  RegistrationSubmissionSnapshotSchema,
  UpdateResumeLinkRequestSchema,
  type ResumeChangeSource,
  type ResumeLinkVersionItem,
  type StudentResumesView,
} from '@placemd/contracts';
import {
  and,
  applications,
  applicationVersions,
  auditEvents,
  desc,
  driveRoles,
  drives,
  eq,
  isNull,
  placementSeasons,
  resumeLinkVersions,
  seasonMemberships,
  sql,
  userRoleAssignments,
  users,
  type DatabaseClient,
} from '@placemd/db';
import type { RequestAuthContext } from '../auth/decorators.js';
import { AccessError } from '../auth/errors.js';
import {
  DenialWithAuditError,
  runWithDenialAudit,
  writeDenialAuditSafely,
} from '../auth/denial-audit.js';
import { DB_CLIENT_TOKEN } from '../tokens.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(value: string, code: string, message: string): void {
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

function toVersionItem(row: typeof resumeLinkVersions.$inferSelect): ResumeLinkVersionItem {
  const info = classifyResumeLink(row.resumeUrl);
  return {
    id: row.id,
    versionNumber: row.versionNumber,
    resumeUrl: row.resumeUrl ?? null,
    linkType: info.linkType,
    linkLabel: info.label,
    hostname: info.hostname,
    pathPreview: info.pathPreview,
    displayLabel: row.displayLabel ?? null,
    changeSource: row.changeSource as ResumeChangeSource,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ResumesService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Resume management service is temporarily unavailable.',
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
        'Switch to your Student context to manage your resume links.',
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
          reason: 'Student lacks active season role grant for resume management.',
          requestId,
        },
      );
    }
  }

  private async rejectRestrictedFieldsIfPresent(
    actor: RequestAuthContext,
    seasonId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<void> {
    const restricted = findRestrictedResumeFields(rawBody);
    if (restricted.length === 0) return;

    const { db } = this.requireDb();
    await writeDenialAuditSafely(db, {
      seasonId,
      actorUserId: actor.userId,
      actingRoleContext: actor.activeRoleContext,
      targetStudentUserId: actor.userId,
      entityType: 'season_membership',
      entityId: `${seasonId}:${actor.userId}`,
      action: 'RESTRICTED_FIELD_WRITE_DENIED',
      reason: 'Student attempted to supply restricted fields in resume update request.',
      metadataRedacted: { restricted_fields: restricted },
      requestId,
    });
    throw new AccessError(
      HttpStatus.FORBIDDEN,
      'RESTRICTED_FIELD',
      'Only your resume link and optional label can be updated from this screen.',
    );
  }

  private async buildViewInTx(
    tx: TxDb,
    userId: string,
    season: typeof placementSeasons.$inferSelect,
  ): Promise<StudentResumesView> {
    const [mem] = await tx
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season.id),
          eq(seasonMemberships.userId, userId),
        ),
      )
      .limit(1);

    const seasonSummary = {
      id: season.id,
      code: season.code,
      name: season.name,
      status: season.status,
    };

    if (!mem) {
      return {
        season: seasonSummary,
        cohortStatus: 'NOT_IN_COHORT',
        profile: null,
        versions: [],
        applicationReferences: [],
      };
    }

    const [userRow] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const verRows = await tx
      .select()
      .from(resumeLinkVersions)
      .where(
        and(
          eq(resumeLinkVersions.seasonId, season.id),
          eq(resumeLinkVersions.seasonMembershipId, mem.id),
        ),
      )
      .orderBy(desc(resumeLinkVersions.versionNumber));

    const snapParsed = mem.registrationReceiptSnapshot
      ? RegistrationSubmissionSnapshotSchema.safeParse(mem.registrationReceiptSnapshot)
      : null;
    const snap = snapParsed?.success ? snapParsed.data : null;

    // Read-only view of previously captured application resume snapshots (`application_versions`)
    const appVerRows = await tx
      .select({
        applicationId: applications.id,
        receiptCode: applications.receiptCode,
        applicationStatus: applications.status,
        driveCode: drives.driveCode,
        companyName: drives.companyName,
        roleCode: driveRoles.roleCode,
        roleTitle: driveRoles.title,
        versionNumber: applicationVersions.versionNumber,
        submittedResumeUrl: applicationVersions.submittedResumeUrl,
        submittedAt: applicationVersions.submittedAt,
      })
      .from(applicationVersions)
      .innerJoin(applications, eq(applications.id, applicationVersions.applicationId))
      .innerJoin(driveRoles, eq(driveRoles.id, applications.driveRoleId))
      .innerJoin(drives, eq(drives.id, applications.driveId))
      .where(
        and(
          eq(applications.seasonId, season.id),
          eq(applications.seasonMembershipId, mem.id),
        ),
      )
      .orderBy(desc(applicationVersions.submittedAt), desc(applicationVersions.versionNumber));

    const currentInfo = classifyResumeLink(mem.currentResumeUrl);
    const latestVer = verRows[0] ?? null;

    return {
      season: seasonSummary,
      cohortStatus: 'PRELOADED',
      profile: {
        membershipId: mem.id,
        membershipVersion: mem.version,
        rollNumber: mem.rollNumber,
        fullName: userRow?.fullName ?? '',
        programmeType: mem.programmeType,
        programmeBranch: mem.programmeBranch,
        registrationStatus: mem.registrationStatus,
        currentResumeUrl: mem.currentResumeUrl ?? null,
        currentDisplayLabel:
          mem.currentResumeUrl && latestVer?.resumeUrl === mem.currentResumeUrl
            ? (latestVer.displayLabel ?? null)
            : null,
        currentLinkInfo: {
          linkType: currentInfo.linkType,
          label: currentInfo.label,
          hostname: currentInfo.hostname,
          pathPreview: currentInfo.pathPreview,
          tone: currentInfo.tone,
          advisory: currentInfo.advisory,
          isFolder: currentInfo.isFolder,
          isEditableDoc: currentInfo.isEditableDoc,
        },
        updatedAt: mem.updatedAt.toISOString(),
        registrationSnapshotResumeUrl: snap?.submittedResumeUrl ?? null,
        registrationSnapshotCapturedAt: snap?.reviewAcknowledgedAt ?? null,
      },
      versions: verRows.map(toVersionItem),
      applicationReferences: appVerRows.map((row) => {
        const info = classifyResumeLink(row.submittedResumeUrl);
        return {
          applicationId: row.applicationId,
          receiptCode: row.receiptCode,
          driveCode: row.driveCode,
          companyName: row.companyName,
          roleCode: row.roleCode,
          roleTitle: row.roleTitle,
          applicationStatus: row.applicationStatus,
          versionNumber: row.versionNumber,
          submittedResumeUrl: row.submittedResumeUrl,
          hostname: info.hostname,
          linkLabel: info.label,
          submittedAt: row.submittedAt.toISOString(),
        };
      }),
    };
  }

  async getStudentResumesView(
    actor: RequestAuthContext,
    seasonId: string,
    requestId?: string,
  ): Promise<StudentResumesView> {
    assertValidUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');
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

        return this.buildViewInTx(tx, actor.userId, season);
      }),
    );
  }

  async updateResumeLink(
    actor: RequestAuthContext,
    seasonId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<{ view: StudentResumesView; idempotentReplay: boolean }> {
    assertValidUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');
    await this.rejectRestrictedFieldsIfPresent(actor, seasonId, rawBody, requestId);

    const parsed = UpdateResumeLinkRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Please enter a valid https:// resume link.',
      );
    }
    const dto = parsed.data;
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

      // Lock canonical season_membership row before reading version/idempotency
      const memRes = await tx.execute<{
        id: string;
        current_resume_url: string | null;
        version: number;
      }>(
        sql`SELECT "id", "current_resume_url", "version"
            FROM "app"."season_memberships"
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

      const payloadSha256 = sha256Hex(
        canonicalizeResumePayload({
          seasonId,
          userId: actor.userId,
          resumeUrl: dto.resumeUrl,
          displayLabel: dto.displayLabel,
        }),
      );

      // Idempotency replay check BEFORE optimistic version check so safe retries work
      const [existingIdem] = await tx
        .select()
        .from(resumeLinkVersions)
        .where(
          and(
            eq(resumeLinkVersions.seasonMembershipId, mem.id),
            eq(resumeLinkVersions.idempotencyKey, dto.idempotencyKey),
          ),
        )
        .limit(1);

      if (existingIdem) {
        if (existingIdem.payloadSha256 === payloadSha256) {
          return {
            view: await this.buildViewInTx(tx, actor.userId, season),
            idempotentReplay: true,
          };
        }
        throw new AccessError(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_CONFLICT',
          'This submission reference was already used for a different resume link update.',
        );
      }

      if (season.status === 'ARCHIVED' || season.status === 'ARCHIVING') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'SEASON_CLOSED',
          'Resume links cannot be modified in an archived placement season.',
        );
      }

      if (mem.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'Your resume link was updated in another tab or session. Reload before saving.',
        );
      }

      const [latestVer] = await tx
        .select({
          versionNumber: resumeLinkVersions.versionNumber,
          displayLabel: resumeLinkVersions.displayLabel,
        })
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, mem.id))
        .orderBy(desc(resumeLinkVersions.versionNumber))
        .limit(1);

      const currentLabel =
        mem.current_resume_url && latestVer ? (latestVer.displayLabel ?? null) : null;
      const effectiveLabel = dto.resumeUrl === null ? null : dto.displayLabel;

      if (
        (mem.current_resume_url ?? null) === dto.resumeUrl &&
        currentLabel === effectiveLabel
      ) {
        throw new AccessError(
          HttpStatus.BAD_REQUEST,
          'NO_CHANGE_REQUESTED',
          dto.resumeUrl === null
            ? 'No resume link is currently saved.'
            : 'The entered resume link and label match your current saved link.',
        );
      }

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());
      const nextVerNo = (latestVer?.versionNumber ?? 0) + 1;
      const classification = classifyResumeLink(dto.resumeUrl);
      const changeSource: ResumeChangeSource =
        dto.resumeUrl === null ? 'PROFILE_CLEARED' : 'PROFILE_UPDATE';

      // Single underlying source of truth (`season_memberships.current_resume_url`)
      // Note: guard_season_membership_registration() strictly protects registration_receipt_snapshot!
      await tx
        .update(seasonMemberships)
        .set({
          currentResumeUrl: dto.resumeUrl,
          version: mem.version + 1,
          updatedAt: effectiveAt,
        })
        .where(eq(seasonMemberships.id, mem.id));

      try {
        await tx.execute(sql`SAVEPOINT sp_insert_resume_ver`);
        await tx.insert(resumeLinkVersions).values({
          seasonId,
          seasonMembershipId: mem.id,
          versionNumber: nextVerNo,
          resumeUrl: dto.resumeUrl,
          linkType: classification.linkType,
          displayLabel: effectiveLabel,
          changeSource,
          changedByUserId: actor.userId,
          idempotencyKey: dto.idempotencyKey,
          payloadSha256,
          createdAt: effectiveAt,
        });
        await tx.execute(sql`RELEASE SAVEPOINT sp_insert_resume_ver`);
      } catch (err) {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT sp_insert_resume_ver`);
        if (extractPgCode(err) === '23505') {
          throw new AccessError(
            HttpStatus.CONFLICT,
            'VERSION_CONFLICT',
            'A concurrent resume update occurred. Reload and try again.',
          );
        }
        throw err;
      }

      // Redacted audit metadata — NEVER log raw student resume URLs or labels
      await tx.insert(auditEvents).values({
        seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'STUDENT',
        targetStudentUserId: actor.userId,
        entityType: 'season_membership',
        entityId: mem.id,
        action: dto.resumeUrl === null ? 'RESUME_LINK_CLEARED' : 'RESUME_LINK_UPDATED',
        metadataRedacted: {
          resume_version_number: nextVerNo,
          link_type: classification.linkType,
          hostname: classification.hostname,
          has_resume_url: Boolean(dto.resumeUrl),
          has_label: Boolean(effectiveLabel),
        },
        requestId,
      });

        return {
          view: await this.buildViewInTx(tx, actor.userId, season),
          idempotentReplay: false,
        };
      }),
    );
  }
}
