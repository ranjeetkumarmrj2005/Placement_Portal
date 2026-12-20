import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeAppMode, type AppMode, type NodeEnv } from '@placemd/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { assertSafeLocalResetUrl, createDatabaseClient } from './index.js';
import {
  academicSemesterRecords,
  auditEvents,
  externalIdentities,
  placementSeasons,
  seasonMemberships,
  studentProfiles,
  userRoleAssignments,
  users,
} from './schema/index.js';

const __filename = fileURLToPath(import.meta.url);
const DEMO_ISSUER = 'https://demo-idp.invalid';

export interface RegistrationFixtureOptions {
  connectionString: string;
  nodeEnv: NodeEnv;
  appMode: AppMode;
}

/**
 * Separate idempotent Task 4.2 synthetic registration-demo fixture.
 * Kept OUTSIDE seed.ts so canonical 12-student / 14-user counts remain exact.
 * Seeds:
 * - USR-S13MT (26MTDEMO13, M.Tech AI & Data Science, COHORT_PRELOADED, bonafide PENDING_REVIEW -> PENDING_VERIFY on submit)
 * - USR-S15VF (26DEMO015, B.Tech CSE, COHORT_PRELOADED, bonafide VERIFIED + rev 1 -> VERIFIED_ACTIVE on submit)
 * - USR-S14UN (authenticated STUDENT role grant without preloaded cohort membership -> NOT_IN_COHORT)
 * - Draft Season 2027-28 (DRAFT) for testing SEASON_NOT_OPEN restrictions
 */
export async function seedRegistrationDemoFixtures(
  options: RegistrationFixtureOptions,
): Promise<{
  preloadedUserCode: string;
  verifiedPreloadedUserCode: string;
  unpreloadedUserCode: string;
  closedSeasonCode: string;
}> {
  assertSafeAppMode(options.nodeEnv, options.appMode);
  if (options.appMode !== 'demo') {
    throw new Error(
      `SECURITY_VIOLATION: Registration demo fixture is forbidden when APP_MODE=${options.appMode}.`,
    );
  }
  assertSafeLocalResetUrl(options.connectionString);

  const client = createDatabaseClient(options.connectionString, { max: 2 });
  try {
    return await client.db.transaction(async (tx) => {
      const [season26] = await tx
        .select()
        .from(placementSeasons)
        .where(eq(placementSeasons.code, '2026-27'));
      if (!season26) throw new Error('Season 2026-27 must be seeded first.');

      const [adm01] = await tx
        .select()
        .from(users)
        .where(eq(users.canonicalCode, 'USR-ADM01'));
      if (!adm01) throw new Error('USR-ADM01 must be seeded first.');

      await tx
        .insert(placementSeasons)
        .values({
          code: '2027-28',
          name: 'Academic Season 2027-28 (Upcoming Draft)',
          status: 'DRAFT',
          startsAt: new Date('2027-07-01T00:00:00.000Z'),
          endsAt: new Date('2028-06-30T23:59:59.000Z'),
        })
        .onConflictDoNothing({ target: placementSeasons.code });

      const fixtures = [
        {
          code: 'USR-S13MT',
          name: 'S13 Demo M.Tech Student',
          email: 's13mt@demo.invalid',
          sub: 'sso-sub-s13mt',
        },
        {
          code: 'USR-S14UN',
          name: 'S14 Demo Unlisted Account',
          email: 's14un@demo.invalid',
          sub: 'sso-sub-s14un',
        },
        {
          code: 'USR-S15VF',
          name: 'S15 Demo Verified Preloaded',
          email: 's15vf@demo.invalid',
          sub: 'sso-sub-s15vf',
        },
      ] as const;

      for (const f of fixtures) {
        await tx
          .insert(users)
          .values({
            canonicalCode: f.code,
            fullName: f.name,
            institutionalEmail: f.email,
            isSyntheticDemo: true,
            status: 'ACTIVE',
          })
          .onConflictDoNothing({ target: users.canonicalCode });
      }

      const [s13] = await tx
        .select()
        .from(users)
        .where(eq(users.canonicalCode, 'USR-S13MT'));
      const [s14] = await tx
        .select()
        .from(users)
        .where(eq(users.canonicalCode, 'USR-S14UN'));
      const [s15] = await tx
        .select()
        .from(users)
        .where(eq(users.canonicalCode, 'USR-S15VF'));
      if (!s13 || !s14 || !s15) throw new Error('Failed to load registration fixture users.');

      for (const [u, sub] of [
        [s13, 'sso-sub-s13mt'],
        [s14, 'sso-sub-s14un'],
        [s15, 'sso-sub-s15vf'],
      ] as const) {
        await tx
          .insert(externalIdentities)
          .values({
            userId: u.id,
            idpIssuer: DEMO_ISSUER,
            idpSubject: sub,
            hostedDomain: 'demo.invalid',
            emailVerified: true,
            boundByUserId: adm01.id,
          })
          .onConflictDoNothing();

        await tx
          .insert(userRoleAssignments)
          .values({
            userId: u.id,
            seasonId: season26.id,
            role: 'STUDENT',
            canCreateDrives: false,
            assignedByUserId: adm01.id,
          })
          .onConflictDoNothing();
      }

      // Give S13MT an M.Tech preloaded cohort row (NOT yet registered)
      await tx
        .insert(seasonMemberships)
        .values({
          seasonId: season26.id,
          userId: s13.id,
          rollNumber: '26MTDEMO13',
          programmeType: 'M_TECH',
          programmeBranch: 'AI & Data Science',
          registrationStatus: 'COHORT_PRELOADED',
          currentResumeUrl: null,
          registeredAt: null,
        })
        .onConflictDoNothing();

      const [s13Mem] = await tx
        .select()
        .from(seasonMemberships)
        .where(
          and(
            eq(seasonMemberships.seasonId, season26.id),
            eq(seasonMemberships.userId, s13.id),
          ),
        );
      if (!s13Mem) throw new Error('Failed to load USR-S13MT season membership.');

      const nowRows = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(nowRows.rows[0]?.effective_at ?? new Date());

      await tx
        .insert(studentProfiles)
        .values({
          seasonMembershipId: s13Mem.id,
          personalEmail: null,
          contactNumber: null,
          permanentAddress: null,
          dateOfBirth: '2002-05-14',
          gender: null,
          nationality: 'Indian',
          isPwd: false,
          hasActiveBacklog: false,
          tenthPassingYear: 2018,
          tenthScore: '92.40',
          tenthScoreScale: 'PERCENTAGE',
          tenthBoard: 'DEMO-BOARD',
          twelfthPassingYear: 2020,
          twelfthScore: '90.20',
          twelfthScoreScale: 'PERCENTAGE',
          twelfthBoard: 'DEMO-BOARD',
          ugBranch: 'ECE',
          ugPassingYear: 2024,
          ugInstitutionName: 'Demo Institute of Technology',
          ugCgpa: '8.10',
          ugScoreScale: 'CGPA_10',
          postUgWorkExperience: '12 months',
          academicGaps: 0,
          bonafideStatus: 'PENDING_REVIEW',
          registerRevision: 1,
          lastSyncedAt: effectiveAt,
        })
        .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

      await tx
        .insert(academicSemesterRecords)
        .values({
          seasonMembershipId: s13Mem.id,
          programmeType: 'M_TECH',
          semesterNumber: 2,
          cgpaValue: '8.85',
          registerRevision: 1,
          isLatest: true,
          verifiedByUserId: adm01.id,
          verifiedAt: effectiveAt,
        })
        .onConflictDoNothing();

      const existingAudit = await tx
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityType, 'season_membership'),
            eq(auditEvents.entityId, s13Mem.id),
            eq(auditEvents.action, 'COHORT_ROW_PRELOADED'),
          ),
        )
        .limit(1);

      if (existingAudit.length === 0) {
        await tx.insert(auditEvents).values({
          seasonId: season26.id,
          actorUserId: adm01.id,
          actingRoleContext: 'ADMIN',
          targetStudentUserId: s13.id,
          entityType: 'season_membership',
          entityId: s13Mem.id,
          action: 'COHORT_ROW_PRELOADED',
          reason: 'Synthetic Task 4.2 preloaded M.Tech cohort fixture.',
          metadataRedacted: {
            roll_number: '26MTDEMO13',
            programme_type: 'M_TECH',
          },
        });
      }

      // Give S15VF a B.Tech preloaded cohort row with BOTH registerRevision=1 AND bonafideStatus='VERIFIED'
      await tx
        .insert(seasonMemberships)
        .values({
          seasonId: season26.id,
          userId: s15.id,
          rollNumber: '26DEMO015',
          programmeType: 'B_TECH',
          programmeBranch: 'CSE',
          registrationStatus: 'COHORT_PRELOADED',
          currentResumeUrl: null,
          registeredAt: null,
        })
        .onConflictDoNothing();

      const [s15Mem] = await tx
        .select()
        .from(seasonMemberships)
        .where(
          and(
            eq(seasonMemberships.seasonId, season26.id),
            eq(seasonMemberships.userId, s15.id),
          ),
        );
      if (!s15Mem) throw new Error('Failed to load USR-S15VF season membership.');

      await tx
        .insert(studentProfiles)
        .values({
          seasonMembershipId: s15Mem.id,
          hasActiveBacklog: false,
          tenthPassingYear: 2020,
          tenthScore: '93.00',
          tenthScoreScale: 'PERCENTAGE',
          tenthBoard: 'DEMO-BOARD',
          twelfthPassingYear: 2022,
          twelfthScore: '91.50',
          twelfthScoreScale: 'PERCENTAGE',
          twelfthBoard: 'DEMO-BOARD',
          bonafideStatus: 'VERIFIED',
          bonafideEvidenceRef: 'BF-DEMO-26DEMO015',
          bonafideVerifiedByUserId: adm01.id,
          bonafideVerifiedAt: effectiveAt,
          registerRevision: 1,
          lastSyncedAt: effectiveAt,
        })
        .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

      await tx
        .insert(academicSemesterRecords)
        .values({
          seasonMembershipId: s15Mem.id,
          programmeType: 'B_TECH',
          semesterNumber: 6,
          cgpaValue: '8.45',
          registerRevision: 1,
          isLatest: true,
          verifiedByUserId: adm01.id,
          verifiedAt: effectiveAt,
        })
        .onConflictDoNothing();

      return {
        preloadedUserCode: 'USR-S13MT',
        verifiedPreloadedUserCode: 'USR-S15VF',
        unpreloadedUserCode: 'USR-S14UN',
        closedSeasonCode: '2027-28',
      };
    });
  } finally {
    await client.pool.end();
  }
}

async function main(): Promise<void> {
  const nodeEnv = (process.env.NODE_ENV || 'development') as NodeEnv;
  const appMode = (process.env.APP_MODE || 'demo') as AppMode;
  const connectionString = process.env.MIGRATOR_DATABASE_URL || process.env.APP_DATABASE_URL;
  if (!connectionString) {
    throw new Error('MIGRATOR_DATABASE_URL or APP_DATABASE_URL is required.');
  }
  const result = await seedRegistrationDemoFixtures({ connectionString, nodeEnv, appMode });
  process.stdout.write(
    `[placemd/db] Registration demo fixture ready: ${JSON.stringify(result)}\n`,
  );
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectEntry) {
  main().catch((err) => {
    console.error('[placemd/db] Registration fixture failed:', err);
    process.exit(1);
  });
}
