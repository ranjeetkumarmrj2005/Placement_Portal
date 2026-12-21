import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  canonicalizeRegistrationSubmissionPayload,
  classifyResumeLink,
  findRestrictedRegistrationFields,
  RegistrationDraftSaveRequestSchema,
  RegistrationSubmissionSnapshotSchema,
  RegistrationSubmitRequestSchema,
  type RegistrationReceipt,
  type RegistrationSubmissionSnapshot,
  type SeasonRegistrationView,
  type StudentSeasonSummary,
} from '@placemd/contracts';
import {
  academicSemesterRecords,
  and,
  asc,
  auditEvents,
  desc,
  eq,
  isNull,
  placementSeasons,
  resumeLinkVersions,
  seasonMemberships,
  sql,
  studentProfiles,
  userRoleAssignments,
  users,
  type DatabaseClient,
} from '@placemd/db';
import { AccessError } from '../auth/errors.js';
import {
  DenialWithAuditError,
  runWithDenialAudit,
  writeDenialAuditSafely,
} from '../auth/denial-audit.js';
import type { RequestAuthContext } from '../auth/decorators.js';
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

function generateReceiptCode(seasonCode: string): string {
  const safeSeason = seasonCode.replaceAll(/[^A-Za-z0-9-]/g, '').toUpperCase().slice(0, 12);
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `REG-${safeSeason}-${suffix}`;
}

function parseSubmittedSnapshot(
  raw: Record<string, unknown> | null | undefined,
): RegistrationSubmissionSnapshot | null {
  if (!raw) return null;
  const parsed = RegistrationSubmissionSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

@Injectable()
export class RegistrationsService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Registration service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async logAudit(
    dbOrTx: DatabaseClient['db'],
    params: {
      actor: RequestAuthContext;
      seasonId?: string | null;
      entityType: string;
      entityId: string;
      action: string;
      reason?: string;
      metadataRedacted?: Record<string, unknown>;
      requestId?: string;
    },
  ): Promise<void> {
    await dbOrTx.insert(auditEvents).values({
      seasonId: params.seasonId ?? null,
      actorUserId: params.actor.userId,
      actingRoleContext: params.actor.activeRoleContext,
      targetStudentUserId: params.actor.userId,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      reason: params.reason ?? null,
      metadataRedacted: params.metadataRedacted ?? {},
      requestId: params.requestId,
    });
  }

  private async assertActiveStudentSeasonGrantInTx(
    tx: Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0],
    actor: RequestAuthContext,
    seasonId: string,
    requestId?: string,
  ): Promise<void> {
    if (actor.activeRoleContext !== 'STUDENT') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Switch to your Student context to access season registration.',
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
          reason: 'Student lacks active season role grant inside registration transaction.',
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
    const restricted = findRestrictedRegistrationFields(rawBody);
    if (restricted.length === 0) return;

    const { db } = this.requireDb();
    await writeDenialAuditSafely(db, {
      seasonId,
      actorUserId: actor.userId,
      actingRoleContext: actor.activeRoleContext,
      targetStudentUserId: actor.userId,
      entityType: 'season_membership',
      entityId: `${seasonId}:${actor.userId}`,
      action: 'RESTRICTED_FIELD_ATTEMPT_DENIED',
      reason: 'Student attempted to modify authoritative or restricted fields.',
      // Log field names ONLY — never raw attempted values
      metadataRedacted: { restricted_fields: restricted },
      requestId,
    });
    throw new AccessError(
      HttpStatus.FORBIDDEN,
      'RESTRICTED_FIELD',
      'Authoritative institutional and academic fields cannot be modified directly. Submit a correction request when needed.',
    );
  }

  async listStudentSeasons(actor: RequestAuthContext): Promise<StudentSeasonSummary[]> {
    const { db } = this.requireDb();
    if (actor.activeRoleContext !== 'STUDENT') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Switch to your Student context to view season registrations.',
      );
    }

    const grants = await db
      .select({
        id: placementSeasons.id,
        code: placementSeasons.code,
        name: placementSeasons.name,
        status: placementSeasons.status,
        startsAt: placementSeasons.startsAt,
        endsAt: placementSeasons.endsAt,
      })
      .from(userRoleAssignments)
      .innerJoin(placementSeasons, eq(placementSeasons.id, userRoleAssignments.seasonId))
      .where(
        and(
          eq(userRoleAssignments.userId, actor.userId),
          eq(userRoleAssignments.role, 'STUDENT'),
          isNull(userRoleAssignments.revokedAt),
        ),
      )
      .orderBy(asc(placementSeasons.startsAt));

    const memberships = await db
      .select({
        seasonId: seasonMemberships.seasonId,
        registrationStatus: seasonMemberships.registrationStatus,
      })
      .from(seasonMemberships)
      .where(eq(seasonMemberships.userId, actor.userId));

    const statusBySeason = new Map(
      memberships.map((m) => [m.seasonId, m.registrationStatus]),
    );

    return grants.map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      status: g.status,
      startsAt: g.startsAt.toISOString(),
      endsAt: g.endsAt.toISOString(),
      registrationStatus: statusBySeason.get(g.id) ?? 'NOT_IN_COHORT',
    }));
  }

  private async buildRegistrationView(
    dbOrTx: DatabaseClient['db'],
    userId: string,
    season: typeof placementSeasons.$inferSelect,
  ): Promise<SeasonRegistrationView> {
    const [membership] = await dbOrTx
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season.id),
          eq(seasonMemberships.userId, userId),
        ),
      )
      .limit(1);

    const seasonDto = {
      id: season.id,
      code: season.code,
      name: season.name,
      status: season.status,
      startsAt: season.startsAt.toISOString(),
      endsAt: season.endsAt.toISOString(),
    };

    if (!membership) {
      return {
        season: seasonDto,
        cohortStatus: 'NOT_IN_COHORT',
        authoritative: null,
        verification: null,
        studentEditable: null,
        workflow: null,
      };
    }

    const [userRow] = await dbOrTx
      .select({
        fullName: users.fullName,
        institutionalEmail: users.institutionalEmail,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const [profile] = await dbOrTx
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.seasonMembershipId, membership.id))
      .limit(1);

    const semRows = await dbOrTx
      .select({
        programmeType: academicSemesterRecords.programmeType,
        semesterNumber: academicSemesterRecords.semesterNumber,
        cgpaValue: academicSemesterRecords.cgpaValue,
        isLatest: academicSemesterRecords.isLatest,
        registerRevision: academicSemesterRecords.registerRevision,
        verifiedAt: academicSemesterRecords.verifiedAt,
      })
      .from(academicSemesterRecords)
      .where(eq(academicSemesterRecords.seasonMembershipId, membership.id))
      .orderBy(asc(academicSemesterRecords.semesterNumber), asc(academicSemesterRecords.registerRevision));

    const latestSem = semRows.find((r) => r.isLatest) ?? semRows[semRows.length - 1] ?? null;
    const isSubmitted =
      membership.registrationStatus === 'VERIFIED_ACTIVE' ||
      membership.registrationStatus === 'PENDING_VERIFY';
    const isOpen = season.status === 'OPEN';

    return {
      season: seasonDto,
      cohortStatus: 'PRELOADED',
      authoritative: {
        fullName: userRow?.fullName ?? '',
        institutionalEmail: userRow?.institutionalEmail ?? '',
        rollNumber: membership.rollNumber,
        programmeType: membership.programmeType,
        programmeBranch: membership.programmeBranch,
        latestCgpa: latestSem ? latestSem.cgpaValue : null,
        latestSemesterNumber: latestSem ? latestSem.semesterNumber : null,
        semesterRecords: semRows.map((r) => ({
          programmeType: r.programmeType,
          semesterNumber: r.semesterNumber,
          cgpaValue: r.cgpaValue,
          isLatest: r.isLatest,
          registerRevision: r.registerRevision,
          verifiedAt: r.verifiedAt.toISOString(),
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
        registerRevision: profile?.registerRevision ?? 0,
        lastSyncedAt: profile?.lastSyncedAt ? profile.lastSyncedAt.toISOString() : null,
      },
      verification: {
        bonafideStatus: profile?.bonafideStatus ?? 'NOT_SUBMITTED',
        bonafideVerifiedAt: profile?.bonafideVerifiedAt
          ? profile.bonafideVerifiedAt.toISOString()
          : null,
        dateOfBirth: profile?.dateOfBirth ?? null,
        gender: profile?.gender ?? null,
        nationality: profile?.nationality ?? null,
        isPwd: profile?.isPwd ?? null,
      },
      studentEditable: {
        personalEmail: profile?.personalEmail ?? null,
        contactNumber: profile?.contactNumber ?? null,
        permanentAddress: profile?.permanentAddress ?? null,
        currentResumeUrl: membership.currentResumeUrl ?? null,
      },
      workflow: {
        membershipId: membership.id,
        registrationStatus: membership.registrationStatus,
        version: membership.version,
        draftSavedAt: membership.draftSavedAt ? membership.draftSavedAt.toISOString() : null,
        registeredAt: membership.registeredAt ? membership.registeredAt.toISOString() : null,
        confirmedAt: membership.registrationConfirmedAt
          ? membership.registrationConfirmedAt.toISOString()
          : null,
        receiptCode: membership.registrationReceiptCode ?? null,
        submittedSnapshot: parseSubmittedSnapshot(membership.registrationReceiptSnapshot),
        canEditDraft: isOpen && !isSubmitted,
        canSubmit: isOpen && !isSubmitted,
      },
    };
  }

  async getRegistrationView(
    actor: RequestAuthContext,
    seasonId: string,
    requestId?: string,
  ): Promise<SeasonRegistrationView> {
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

        return this.buildRegistrationView(tx as unknown as DatabaseClient['db'], actor.userId, season);
      }),
    );
  }

  async saveDraft(
    actor: RequestAuthContext,
    seasonId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<SeasonRegistrationView> {
    assertValidUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');
    await this.rejectRestrictedFieldsIfPresent(actor, seasonId, rawBody, requestId);

    const parsed = RegistrationDraftSaveRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Please check your registration details.',
      );
    }
    const dto = parsed.data;
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveStudentSeasonGrantInTx(tx, actor, seasonId, requestId);

        const seasonRes = await tx.execute<typeof placementSeasons.$inferSelect>(
          sql`SELECT * FROM "app"."placement_seasons" WHERE "id" = ${seasonId} FOR SHARE`,
      );
      const seasonRow = seasonRes.rows[0];
      if (!seasonRow) {
        throw new AccessError(
          HttpStatus.NOT_FOUND,
          'SEASON_NOT_FOUND',
          'Placement season was not found.',
        );
      }
      if (seasonRow.status !== 'OPEN') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'SEASON_NOT_OPEN',
          'Registration is not currently open for this placement season.',
        );
      }

      const memRes = await tx.execute<{
        id: string;
        current_resume_url: string | null;
        registration_status: string;
        version: number;
      }>(
        sql`SELECT "id", "current_resume_url", "registration_status", "version"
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
      if (
        mem.registration_status === 'VERIFIED_ACTIVE' ||
        mem.registration_status === 'PENDING_VERIFY'
      ) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'REGISTRATION_LOCKED',
          'Your season registration has already been submitted and cannot be edited as a draft.',
        );
      }
      if (mem.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'Your contact or draft details were updated in another tab or by an approved correction. Reload the latest version before saving.',
        );
      }

      const nextVersion = mem.version + 1;
      await tx
        .update(seasonMemberships)
        .set({
          registrationStatus: 'DRAFT',
          currentResumeUrl: dto.currentResumeUrl,
          draftSavedAt: sql`clock_timestamp()`,
          version: nextVersion,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(eq(seasonMemberships.id, mem.id));

      if ((mem.current_resume_url ?? null) !== (dto.currentResumeUrl ?? null)) {
        const [lastVer] = await tx
          .select({ versionNumber: resumeLinkVersions.versionNumber })
          .from(resumeLinkVersions)
          .where(eq(resumeLinkVersions.seasonMembershipId, mem.id))
          .orderBy(desc(resumeLinkVersions.versionNumber))
          .limit(1);
        const cls = classifyResumeLink(dto.currentResumeUrl);
        await tx.insert(resumeLinkVersions).values({
          seasonId,
          seasonMembershipId: mem.id,
          versionNumber: (lastVer?.versionNumber ?? 0) + 1,
          resumeUrl: dto.currentResumeUrl,
          linkType: cls.linkType,
          displayLabel: null,
          changeSource: 'REGISTRATION_DRAFT',
          changedByUserId: actor.userId,
        });
      }

      await tx.execute(
        sql`SELECT "season_membership_id" FROM "app"."student_profiles" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
      );
      const [existingProfile] = await tx
        .select({
          seasonMembershipId: studentProfiles.seasonMembershipId,
          personalEmail: studentProfiles.personalEmail,
          contactNumber: studentProfiles.contactNumber,
          contactRevision: studentProfiles.contactRevision,
        })
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const contactChanged = existingProfile
        ? (existingProfile.personalEmail ?? null) !== (dto.personalEmail ?? null) ||
          (existingProfile.contactNumber ?? null) !== (dto.contactNumber ?? null)
        : Boolean(dto.personalEmail || dto.contactNumber);

      if (existingProfile) {
        await tx
          .update(studentProfiles)
          .set({
            personalEmail: dto.personalEmail,
            contactNumber: dto.contactNumber,
            permanentAddress: dto.permanentAddress,
            contactRevision: contactChanged
              ? existingProfile.contactRevision + 1
              : existingProfile.contactRevision,
            updatedAt: sql`clock_timestamp()`,
          })
          .where(eq(studentProfiles.seasonMembershipId, mem.id));
      } else {
        await tx.insert(studentProfiles).values({
          seasonMembershipId: mem.id,
          personalEmail: dto.personalEmail,
          contactNumber: dto.contactNumber,
          permanentAddress: dto.permanentAddress,
          contactRevision: contactChanged ? 1 : 0,
          updatedAt: sql`clock_timestamp()`,
        });
      }

      await this.logAudit(tx as unknown as DatabaseClient['db'], {
        actor,
        seasonId,
        entityType: 'season_membership',
        entityId: mem.id,
        action: 'REGISTRATION_DRAFT_SAVED',
        metadataRedacted: {
          version: nextVersion,
          has_personal_email: Boolean(dto.personalEmail),
          has_contact_number: Boolean(dto.contactNumber),
          has_permanent_address: Boolean(dto.permanentAddress),
          has_resume_url: Boolean(dto.currentResumeUrl),
        },
        requestId,
      });

      const [season] = await tx
        .select()
        .from(placementSeasons)
        .where(eq(placementSeasons.id, seasonId))
        .limit(1);
        return this.buildRegistrationView(tx as unknown as DatabaseClient['db'], actor.userId, season!);
      }),
    );
  }

  private async toReceiptDto(
    tx: Parameters<Parameters<DatabaseClient['db']['transaction']>[0]>[0],
    userId: string,
    seasonId: string,
    idempotentReplay: boolean,
  ): Promise<RegistrationReceipt> {
    const [row] = await tx
      .select({
        membershipId: seasonMemberships.id,
        seasonId: seasonMemberships.seasonId,
        seasonCode: placementSeasons.code,
        seasonName: placementSeasons.name,
        registrationStatus: seasonMemberships.registrationStatus,
        receiptCode: seasonMemberships.registrationReceiptCode,
        registeredAt: seasonMemberships.registeredAt,
        confirmedAt: seasonMemberships.registrationConfirmedAt,
        submittedSnapshot: seasonMemberships.registrationReceiptSnapshot,
        version: seasonMemberships.version,
      })
      .from(seasonMemberships)
      .innerJoin(placementSeasons, eq(placementSeasons.id, seasonMemberships.seasonId))
      .where(
        and(
          eq(seasonMemberships.seasonId, seasonId),
          eq(seasonMemberships.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new AccessError(HttpStatus.NOT_FOUND, 'RECORD_NOT_FOUND', 'Registration receipt not found.');
    }

    return {
      membershipId: row.membershipId,
      seasonId: row.seasonId,
      seasonCode: row.seasonCode,
      seasonName: row.seasonName,
      registrationStatus: row.registrationStatus,
      receiptCode: row.receiptCode ?? null,
      registeredAt: row.registeredAt ? row.registeredAt.toISOString() : null,
      confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
      submittedSnapshot: parseSubmittedSnapshot(row.submittedSnapshot),
      version: row.version,
      idempotentReplay,
    };
  }

  async submitRegistration(
    actor: RequestAuthContext,
    seasonId: string,
    rawBody: unknown,
    requestId?: string,
  ): Promise<RegistrationReceipt> {
    assertValidUuid(seasonId, 'INVALID_SEASON_ID', 'Invalid placement season identifier.');
    await this.rejectRestrictedFieldsIfPresent(actor, seasonId, rawBody, requestId);

    const parsed = RegistrationSubmitRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AccessError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Please review and fix the highlighted fields.',
      );
    }
    const dto = parsed.data;
    const payloadSha256 = sha256Hex(
      canonicalizeRegistrationSubmissionPayload({
        seasonId,
        userId: actor.userId,
        personalEmail: dto.personalEmail,
        contactNumber: dto.contactNumber,
        permanentAddress: dto.permanentAddress,
        currentResumeUrl: dto.currentResumeUrl,
        confirmedAccurate: dto.confirmedAccurate,
      }),
    );

    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        await this.assertActiveStudentSeasonGrantInTx(tx, actor, seasonId, requestId);

        const seasonRes = await tx.execute<{ id: string; code: string; status: string }>(
          sql`SELECT "id", "code", "status" FROM "app"."placement_seasons" WHERE "id" = ${seasonId} FOR SHARE`,
      );
      const seasonRow = seasonRes.rows[0];
      if (!seasonRow) {
        throw new AccessError(
          HttpStatus.NOT_FOUND,
          'SEASON_NOT_FOUND',
          'Placement season was not found.',
        );
      }

      const memRes = await tx.execute<{
        id: string;
        roll_number: string;
        programme_type: 'B_TECH' | 'M_TECH';
        programme_branch: string;
        current_resume_url: string | null;
        registration_status: string;
        registration_idempotency_key: string | null;
        registration_payload_sha256: string | null;
        version: number;
      }>(
        sql`SELECT "id", "roll_number", "programme_type", "programme_branch", "current_resume_url", "registration_status", "registration_idempotency_key", "registration_payload_sha256", "version"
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

      // Check idempotency FIRST so safe network retries succeed even after submission
      if (
        mem.registration_status === 'VERIFIED_ACTIVE' ||
        mem.registration_status === 'PENDING_VERIFY'
      ) {
        if (
          mem.registration_idempotency_key &&
          mem.registration_idempotency_key === dto.idempotencyKey
        ) {
          if (mem.registration_payload_sha256 === payloadSha256) {
            return this.toReceiptDto(tx, actor.userId, seasonId, true);
          }
          throw new AccessError(
            HttpStatus.CONFLICT,
            'IDEMPOTENCY_CONFLICT',
            'This submission reference was already used with different details.',
          );
        }
        throw new AccessError(
          HttpStatus.CONFLICT,
          'ALREADY_REGISTERED',
          'You have already completed registration for this placement season.',
        );
      }

      if (seasonRow.status !== 'OPEN') {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'SEASON_NOT_OPEN',
          'Registration is not currently open for this placement season.',
        );
      }

      if (mem.version !== dto.expectedVersion) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'VERSION_CONFLICT',
          'Your contact or registration details changed in another tab or by an approved correction. Reload and review before submitting.',
        );
      }

      await tx.execute(
        sql`SELECT "season_membership_id" FROM "app"."student_profiles" WHERE "season_membership_id" = ${mem.id} FOR UPDATE`,
      );
      const [existingProfile] = await tx
        .select({
          seasonMembershipId: studentProfiles.seasonMembershipId,
          registerRevision: studentProfiles.registerRevision,
          contactRevision: studentProfiles.contactRevision,
          personalEmail: studentProfiles.personalEmail,
          contactNumber: studentProfiles.contactNumber,
          bonafideStatus: studentProfiles.bonafideStatus,
          hasActiveBacklog: studentProfiles.hasActiveBacklog,
        })
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, mem.id))
        .limit(1);

      const [userRow] = await tx
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);

      const [latestSem] = await tx
        .select({
          semesterNumber: academicSemesterRecords.semesterNumber,
          cgpaValue: academicSemesterRecords.cgpaValue,
        })
        .from(academicSemesterRecords)
        .where(
          and(
            eq(academicSemesterRecords.seasonMembershipId, mem.id),
            eq(academicSemesterRecords.isLatest, true),
          ),
        )
        .limit(1);

      // Provisional verification gate (Q03 / Q12 remain PENDING CONFIRMATION):
      // Do NOT mark a student Registered & Verified unless both authoritative
      // cohort sync (registerRevision >= 1) AND Bonafide verification are satisfied.
      const bonafideStatusAtSubmit = existingProfile?.bonafideStatus ?? 'NOT_SUBMITTED';
      const registerRevisionAtSubmit = existingProfile?.registerRevision ?? 0;
      const nextStatus =
        registerRevisionAtSubmit >= 1 && bonafideStatusAtSubmit === 'VERIFIED'
          ? ('VERIFIED_ACTIVE' as const)
          : ('PENDING_VERIFY' as const);

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());
      const receiptCode = generateReceiptCode(seasonRow.code);
      const nextVersion = mem.version + 1;

      const submittedSnapshot: RegistrationSubmissionSnapshot = {
        snapshotVersion: 1,
        rollNumber: mem.roll_number,
        fullName: userRow?.fullName ?? '',
        programmeType: mem.programme_type,
        programmeBranch: mem.programme_branch,
        latestCgpa: latestSem?.cgpaValue ?? null,
        latestSemesterNumber: latestSem?.semesterNumber ?? null,
        hasActiveBacklog: existingProfile?.hasActiveBacklog ?? null,
        registerRevisionAtSubmit,
        bonafideStatusAtSubmit,
        registrationStatusAtSubmit: nextStatus,
        personalEmail: dto.personalEmail,
        contactNumber: dto.contactNumber,
        permanentAddressProvided: Boolean(dto.permanentAddress),
        submittedResumeUrl: dto.currentResumeUrl,
        reviewAcknowledged: dto.confirmedAccurate,
        reviewAcknowledgedAt: effectiveAt.toISOString(),
      };

      await tx
        .update(seasonMemberships)
        .set({
          registrationStatus: nextStatus,
          currentResumeUrl: dto.currentResumeUrl,
          registeredAt: effectiveAt,
          registrationConfirmedAt: effectiveAt,
          registrationReceiptCode: receiptCode,
          registrationIdempotencyKey: dto.idempotencyKey,
          registrationPayloadSha256: payloadSha256,
          registrationReceiptSnapshot: submittedSnapshot,
          version: nextVersion,
          updatedAt: effectiveAt,
        })
        .where(eq(seasonMemberships.id, mem.id));

      // Keep resume version history consistent with registration submit snapshot
      if (dto.currentResumeUrl !== null || mem.current_resume_url !== null) {
        const [lastVer] = await tx
          .select({ versionNumber: resumeLinkVersions.versionNumber })
          .from(resumeLinkVersions)
          .where(eq(resumeLinkVersions.seasonMembershipId, mem.id))
          .orderBy(desc(resumeLinkVersions.versionNumber))
          .limit(1);
        const cls = classifyResumeLink(dto.currentResumeUrl);
        await tx.insert(resumeLinkVersions).values({
          seasonId,
          seasonMembershipId: mem.id,
          versionNumber: (lastVer?.versionNumber ?? 0) + 1,
          resumeUrl: dto.currentResumeUrl,
          linkType: cls.linkType,
          displayLabel: null,
          changeSource: 'REGISTRATION_SUBMIT',
          changedByUserId: actor.userId,
          createdAt: effectiveAt,
        });
      }

      const submitContactChanged = existingProfile
        ? (existingProfile.personalEmail ?? null) !== (dto.personalEmail ?? null) ||
          (existingProfile.contactNumber ?? null) !== (dto.contactNumber ?? null)
        : Boolean(dto.personalEmail || dto.contactNumber);

      if (existingProfile) {
        await tx
          .update(studentProfiles)
          .set({
            personalEmail: dto.personalEmail,
            contactNumber: dto.contactNumber,
            permanentAddress: dto.permanentAddress,
            contactRevision: submitContactChanged
              ? existingProfile.contactRevision + 1
              : existingProfile.contactRevision,
            updatedAt: effectiveAt,
          })
          .where(eq(studentProfiles.seasonMembershipId, mem.id));
      } else {
        await tx.insert(studentProfiles).values({
          seasonMembershipId: mem.id,
          personalEmail: dto.personalEmail,
          contactNumber: dto.contactNumber,
          permanentAddress: dto.permanentAddress,
          contactRevision: submitContactChanged ? 1 : 0,
          updatedAt: effectiveAt,
        });
      }

      await this.logAudit(tx as unknown as DatabaseClient['db'], {
        actor,
        seasonId,
        entityType: 'season_membership',
        entityId: mem.id,
        action: 'SEASON_REGISTERED',
        metadataRedacted: {
          receipt_code: receiptCode,
          registration_status: nextStatus,
          bonafide_status_at_submit: bonafideStatusAtSubmit,
          review_acknowledged: true,
          version: nextVersion,
          has_resume_url: Boolean(dto.currentResumeUrl),
          has_permanent_address: Boolean(dto.permanentAddress),
        },
        requestId,
      });

        return this.toReceiptDto(tx, actor.userId, seasonId, false);
      }),
    );
  }
}
