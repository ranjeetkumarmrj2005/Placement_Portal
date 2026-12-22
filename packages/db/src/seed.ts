import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertSafeAppMode,
  classifyResumeLink,
  type AppMode,
  type NodeEnv,
} from '@placemd/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { assertSafeLocalResetUrl, createDatabaseClient } from './index.js';
import {
  academicSemesterRecords,
  auditEvents,
  driveAssignments,
  driveRoleQuestions,
  driveRoles,
  drives,
  externalIdentities,
  placementSeasons,
  recruitmentRounds,
  resumeLinkVersions,
  seasonMemberships,
  studentProfiles,
  userRoleAssignments,
  users,
} from './schema/index.js';

const __filename = fileURLToPath(import.meta.url);

export interface SeedOptions {
  connectionString: string;
  nodeEnv: NodeEnv;
  appMode: AppMode;
}

export interface SeedResult {
  seasonCode: string;
  usersCount: number;
  studentMembershipsCount: number;
  drivesCount: number;
  rolesCount: number;
  roundsCount: number;
  auditSeedInserted: boolean;
}

const SYNTHETIC_COHORT = [
  { code: 'USR-S01', roll: '26DEMO001', name: 'S01 Demo Student', email: 's01@demo.invalid', branch: 'CSE', cgpa: '8.62', backlog: false, sub: 'sso-sub-s01', slug: 's01' },
  { code: 'USR-S02', roll: '26DEMO002', name: 'S02 Demo Student', email: 's02@demo.invalid', branch: 'CSE', cgpa: '8.40', backlog: false, sub: 'sso-sub-s02', slug: 's02' },
  { code: 'USR-S03', roll: '26DEMO003', name: 'S03 Demo Student', email: 's03@demo.invalid', branch: 'IT', cgpa: '8.15', backlog: false, sub: 'sso-sub-s03', slug: 's03' },
  { code: 'USR-S04', roll: '26DEMO004', name: 'S04 Demo Student', email: 's04@demo.invalid', branch: 'CSE', cgpa: '7.90', backlog: false, sub: 'sso-sub-s04', slug: 's04' },
  { code: 'USR-S05', roll: '26DEMO005', name: 'S05 Demo Student', email: 's05@demo.invalid', branch: 'ECE', cgpa: '7.85', backlog: false, sub: 'sso-sub-s05', slug: 's05' },
  { code: 'USR-S06', roll: '26DEMO006', name: 'S06 Demo Student', email: 's06@demo.invalid', branch: 'CSE', cgpa: '8.05', backlog: false, sub: 'sso-sub-s06', slug: 's06' },
  { code: 'USR-S07', roll: '26DEMO007', name: 'S07 Demo Student', email: 's07@demo.invalid', branch: 'IT', cgpa: '7.65', backlog: false, sub: 'sso-sub-s07', slug: 's07' },
  { code: 'USR-S08', roll: '26DEMO008', name: 'S08 Demo Student', email: 's08@demo.invalid', branch: 'ECE', cgpa: '7.55', backlog: false, sub: 'sso-sub-s08', slug: 's08' },
  { code: 'USR-S09', roll: '26DEMO009', name: 'S09 Demo Student', email: 's09@demo.invalid', branch: 'CSE', cgpa: '7.70', backlog: false, sub: 'sso-sub-s09', slug: 's09' },
  { code: 'USR-S10', roll: '26DEMO010', name: 'S10 Demo Student', email: 's10@demo.invalid', branch: 'IT', cgpa: '7.48', backlog: false, sub: 'sso-sub-s10', slug: 's10' },
  // Canonical dual-role identity: Student S11 AND Coordinator context C01
  { code: 'USR-S11', roll: '26DEMO011', name: 'S11 Demo Dual-Role', email: 's11@demo.invalid', branch: 'CSE', cgpa: '8.25', backlog: false, sub: 'sso-sub-s11', slug: 's11' },
  { code: 'USR-S12', roll: '26DEMO012', name: 'S12 Demo Student', email: 's12@demo.invalid', branch: 'ME', cgpa: '6.80', backlog: true, sub: 'sso-sub-s12', slug: 's12' },
] as const;

const DEMO_ISSUER = 'https://demo-idp.invalid';

/**
 * Idempotent, synthetic-only local seed matching docs/DEMO_CASES.md.
 * Triple safety guard:
 * 1. `assertSafeAppMode(nodeEnv, appMode)` blocks demo mode in production.
 * 2. Requires `appMode === 'demo'` (never seeds staging or production).
 * 3. `assertSafeLocalResetUrl(connectionString)` restricts host to loopback and
 *    database name to `placemd_dev` / `placemd_test`.
 */
export async function seedDemoData(options: SeedOptions): Promise<SeedResult> {
  assertSafeAppMode(options.nodeEnv, options.appMode);
  if (options.appMode !== 'demo') {
    throw new Error(
      `SECURITY_VIOLATION: Synthetic demo seed is forbidden when APP_MODE=${options.appMode}.`,
    );
  }
  assertSafeLocalResetUrl(options.connectionString);

  const client = createDatabaseClient(options.connectionString, { max: 2 });
  try {
    return await client.db.transaction(async (tx) => {
      // 1. Season 2026-27
      await tx
        .insert(placementSeasons)
        .values({
          code: '2026-27',
          name: 'Academic Season 2026-27 (Synthetic Demo)',
          status: 'OPEN',
          startsAt: new Date('2026-07-01T00:00:00.000Z'),
          endsAt: new Date('2027-06-30T23:59:59.000Z'),
        })
        .onConflictDoNothing({ target: placementSeasons.code });

      const [season] = await tx
        .select()
        .from(placementSeasons)
        .where(eq(placementSeasons.code, '2026-27'));
      if (!season) throw new Error('Failed to load seeded placement season 2026-27.');

      // 2. Staff canonical identities
      const staffDefs = [
        { code: 'USR-ADM01', name: 'ADM01 Demo Administrator', email: 'admin01@demo.invalid', sub: 'sso-sub-adm01' },
        { code: 'USR-C02', name: 'C02 Demo Coordinator', email: 'coord02@demo.invalid', sub: 'sso-sub-c02' },
      ] as const;

      for (const s of staffDefs) {
        await tx
          .insert(users)
          .values({
            canonicalCode: s.code,
            fullName: s.name,
            institutionalEmail: s.email,
            isSyntheticDemo: true,
            status: 'ACTIVE',
          })
          .onConflictDoNothing({ target: users.canonicalCode });
      }

      for (const st of SYNTHETIC_COHORT) {
        await tx
          .insert(users)
          .values({
            canonicalCode: st.code,
            fullName: st.name,
            institutionalEmail: st.email,
            isSyntheticDemo: true,
            status: 'ACTIVE',
          })
          .onConflictDoNothing({ target: users.canonicalCode });
      }

      const allUsers = await tx.select().from(users);
      const userByCode = new Map(allUsers.map((u) => [u.canonicalCode, u]));

      const adm01 = userByCode.get('USR-ADM01');
      const coord02 = userByCode.get('USR-C02');
      const dualS11 = userByCode.get('USR-S11');
      if (!adm01 || !coord02 || !dualS11) {
        throw new Error('Missing canonical demo staff/dual-role identities.');
      }

      // 3. External identities (idp_issuer, idp_subject)
      const allIdPairs = [
        ...staffDefs.map((s) => ({ code: s.code, sub: s.sub })),
        ...SYNTHETIC_COHORT.map((st) => ({ code: st.code, sub: st.sub })),
      ];
      for (const pair of allIdPairs) {
        const u = userByCode.get(pair.code)!;
        await tx
          .insert(externalIdentities)
          .values({
            userId: u.id,
            idpIssuer: DEMO_ISSUER,
            idpSubject: pair.sub,
            hostedDomain: 'demo.invalid',
            emailVerified: true,
            boundByUserId: adm01.id,
          })
          .onConflictDoNothing();
      }

      // 4. Role assignments (Admin global, C02 Coord, S11 dual-role Student + Coord)
      await tx
        .insert(userRoleAssignments)
        .values({
          userId: adm01.id,
          seasonId: null,
          role: 'ADMIN',
          canCreateDrives: true,
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      await tx
        .insert(userRoleAssignments)
        .values({
          userId: coord02.id,
          seasonId: season.id,
          role: 'COORDINATOR',
          canCreateDrives: true,
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      await tx
        .insert(userRoleAssignments)
        .values({
          userId: dualS11.id,
          seasonId: season.id,
          role: 'COORDINATOR',
          canCreateDrives: true,
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      // 5. 12 Season memberships, profiles & semester CGPA records
      const nowRows = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(nowRows.rows[0]?.effective_at ?? new Date());

      for (const st of SYNTHETIC_COHORT) {
        const u = userByCode.get(st.code)!;

        await tx
          .insert(userRoleAssignments)
          .values({
            userId: u.id,
            seasonId: season.id,
            role: 'STUDENT',
            canCreateDrives: false,
            assignedByUserId: adm01.id,
          })
          .onConflictDoNothing();

        await tx
          .insert(seasonMemberships)
          .values({
            seasonId: season.id,
            userId: u.id,
            rollNumber: st.roll,
            programmeType: 'B_TECH',
            programmeBranch: st.branch,
            registrationStatus: 'VERIFIED_ACTIVE',
            currentResumeUrl: `https://demo.invalid/resumes/${st.slug}-a.pdf`,
            registeredAt: effectiveAt,
          })
          .onConflictDoNothing();

        const [membership] = await tx
          .select()
          .from(seasonMemberships)
          .where(
            and(
              eq(seasonMemberships.seasonId, season.id),
              eq(seasonMemberships.userId, u.id),
            ),
          );
        if (!membership) throw new Error(`Missing membership for ${st.code}`);

        // PM-06: Ensure every seeded non-null current_resume_url has an initial
        // append-only resume_link_versions row created inside the same transaction.
        // Never overwrites existing history or manually updated links.
        if (membership.currentResumeUrl) {
          const existingResumeVers = await tx
            .select({ id: resumeLinkVersions.id })
            .from(resumeLinkVersions)
            .where(eq(resumeLinkVersions.seasonMembershipId, membership.id))
            .limit(1);
          if (existingResumeVers.length === 0) {
            const classification = classifyResumeLink(membership.currentResumeUrl);
            await tx
              .insert(resumeLinkVersions)
              .values({
                seasonId: season.id,
                seasonMembershipId: membership.id,
                versionNumber: 1,
                resumeUrl: membership.currentResumeUrl,
                linkType: classification.linkType,
                displayLabel: null,
                changeSource: 'SEED_BACKFILL',
                changedByUserId: u.id,
                createdAt: membership.registeredAt ?? effectiveAt,
              })
              .onConflictDoNothing();
          }
        }

        await tx
          .insert(studentProfiles)
          .values({
            seasonMembershipId: membership.id,
            hasActiveBacklog: st.backlog,
            tenthPassingYear: 2020,
            tenthScore: '91.00',
            tenthScoreScale: 'PERCENTAGE',
            tenthBoard: 'DEMO-BOARD',
            twelfthPassingYear: 2022,
            twelfthScore: '89.50',
            twelfthScoreScale: 'PERCENTAGE',
            twelfthBoard: 'DEMO-BOARD',
            bonafideStatus: 'VERIFIED',
            bonafideEvidenceRef: `BF-DEMO-${st.roll}`,
            bonafideVerifiedByUserId: adm01.id,
            bonafideVerifiedAt: effectiveAt,
            registerRevision: 1,
            lastSyncedAt: effectiveAt,
          })
          .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

        await tx
          .insert(academicSemesterRecords)
          .values({
            seasonMembershipId: membership.id,
            programmeType: 'B_TECH',
            semesterNumber: 6,
            cgpaValue: st.cgpa,
            registerRevision: 1,
            isLatest: true,
            verifiedByUserId: adm01.id,
            verifiedAt: effectiveAt,
          })
          .onConflictDoNothing();
      }

      // 6. Primary synthetic drive: Aster Labs (DRV-DEMO-01 / single role, 3 rounds)
      await tx
        .insert(drives)
        .values({
          driveCode: 'DRV-DEMO-01',
          seasonId: season.id,
          companyName: 'Aster Labs',
          recruiterContactName: 'Demo Recruiter (Aster)',
          recruiterContactEmail: 'recruiter@aster-demo.invalid',
          allowMultipleRoles: true,
          status: 'PUBLISHED',
          createdByUserId: adm01.id,
        })
        .onConflictDoNothing({ target: drives.driveCode });

      const [asterDrive] = await tx
        .select()
        .from(drives)
        .where(eq(drives.driveCode, 'DRV-DEMO-01'));
      if (!asterDrive) throw new Error('Missing DRV-DEMO-01');

      await tx
        .insert(driveAssignments)
        .values({
          driveId: asterDrive.id,
          userId: coord02.id,
          scope: 'FULL_COORDINATOR',
          status: 'ACTIVE',
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      await tx
        .insert(driveRoles)
        .values({
          roleCode: 'ROLE-DEMO-SWE-01',
          driveId: asterDrive.id,
          seasonId: season.id,
          title: 'Software Engineer',
          description: 'Synthetic full-time role for Officer demonstration (Aster Labs).',
          locations: ['Bengaluru'],
          jobType: 'FTE',
          ctcDisclosureStatus: 'DISCLOSED',
          annualCtcInr: '1800000.00',
          stipendDisclosureStatus: 'NOT_SET',
          monthlyStipendInr: null,
          eligibilitySummaryText: 'Illustrative demo criteria: CGPA >= 7.50, 0 active backlogs (evaluated outside portal).',
          cutoffAt: new Date('2026-10-10T12:30:00.000Z'), // 18:00:00 IST
          status: 'PUBLISHED_OPEN',
          publishedAt: effectiveAt,
        })
        .onConflictDoNothing({ target: driveRoles.roleCode });

      const [asterRole] = await tx
        .select()
        .from(driveRoles)
        .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));
      if (!asterRole) throw new Error('Missing ROLE-DEMO-SWE-01');

      await tx
        .insert(driveRoleQuestions)
        .values({
          driveRoleId: asterRole.id,
          questionKey: 'github_url',
          versionNumber: 1,
          label: 'GitHub Profile URL (optional)',
          fieldType: 'URL',
          isRequired: false,
          displayOrder: 1,
          isActive: true,
        })
        .onConflictDoNothing();

      const asterRounds = [
        { code: 'R1', order: 1, title: 'Round 1 — Online Screening', type: 'SCREENING' as const, isFinal: false, cutoff: null },
        { code: 'R2', order: 2, title: 'Round 2 — Intermediate Technical Interview', type: 'INTERMEDIATE' as const, isFinal: false, cutoff: new Date('2026-10-13T12:30:00.000Z') },
        { code: 'R3', order: 3, title: 'Round 3 — Final Leadership Interview', type: 'FINAL' as const, isFinal: true, cutoff: new Date('2026-10-16T12:30:00.000Z') },
      ];
      for (const r of asterRounds) {
        await tx
          .insert(recruitmentRounds)
          .values({
            driveRoleId: asterRole.id,
            roundCode: r.code,
            orderIndex: r.order,
            title: r.title,
            roundType: r.type,
            isFinal: r.isFinal,
            responseCutoffAt: r.cutoff,
            status: 'CONFIGURED',
          })
          .onConflictDoNothing();
      }

      // 7. Secondary multi-role drive: Beacon Systems (DRV-DEMO-02, CTC vs Stipend)
      await tx
        .insert(drives)
        .values({
          driveCode: 'DRV-DEMO-02',
          seasonId: season.id,
          companyName: 'Beacon Systems',
          recruiterContactName: 'Demo Recruiter (Beacon)',
          recruiterContactEmail: 'recruiter@beacon-demo.invalid',
          allowMultipleRoles: true,
          status: 'DRAFT',
          createdByUserId: adm01.id,
        })
        .onConflictDoNothing({ target: drives.driveCode });

      const [beaconDrive] = await tx
        .select()
        .from(drives)
        .where(eq(drives.driveCode, 'DRV-DEMO-02'));
      if (!beaconDrive) throw new Error('Missing DRV-DEMO-02');

      await tx
        .insert(driveAssignments)
        .values({
          driveId: beaconDrive.id,
          userId: coord02.id,
          scope: 'FULL_COORDINATOR',
          status: 'ACTIVE',
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      await tx
        .insert(driveRoles)
        .values([
          {
            roleCode: 'ROLE-BEACON-SWE',
            driveId: beaconDrive.id,
            seasonId: season.id,
            title: 'Backend Engineer',
            description: 'Synthetic multi-role FTE position (Beacon Systems).',
            locations: ['Hyderabad'],
            jobType: 'FTE',
            ctcDisclosureStatus: 'DISCLOSED',
            annualCtcInr: '1400000.00',
            stipendDisclosureStatus: 'NOT_SET',
            monthlyStipendInr: null,
            cutoffAt: new Date('2026-10-20T12:30:00.000Z'),
            status: 'DRAFT',
          },
          {
            roleCode: 'ROLE-BEACON-ANALYST',
            driveId: beaconDrive.id,
            seasonId: season.id,
            title: 'Data Analyst Intern',
            description: 'Synthetic multi-role internship with monthly stipend (Beacon Systems).',
            locations: ['Gurugram'],
            jobType: 'INTERNSHIP',
            ctcDisclosureStatus: 'NOT_SET',
            annualCtcInr: null,
            stipendDisclosureStatus: 'DISCLOSED',
            monthlyStipendInr: '45000.00',
            cutoffAt: new Date('2026-10-22T12:30:00.000Z'),
            status: 'DRAFT',
          },
        ])
        .onConflictDoNothing({ target: driveRoles.roleCode });

      // 8. One-time seed audit event (checked idempotently so repeat seeds stay clean)
      const existingAudit = await tx
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityType, 'placement_season'),
            eq(auditEvents.entityId, season.code),
            eq(auditEvents.action, 'SYNTHETIC_DEMO_SEED_APPLIED'),
          ),
        )
        .limit(1);

      let auditSeedInserted = false;
      if (existingAudit.length === 0) {
        await tx.insert(auditEvents).values({
          seasonId: season.id,
          actorUserId: adm01.id,
          actingRoleContext: 'ADMIN',
          entityType: 'placement_season',
          entityId: season.code,
          action: 'SYNTHETIC_DEMO_SEED_APPLIED',
          reason: 'Task 3.3 synthetic demo seed initialized (no real records).',
          metadataRedacted: {
            cohort_count: SYNTHETIC_COHORT.length,
            drives: ['DRV-DEMO-01', 'DRV-DEMO-02'],
          },
        });
        auditSeedInserted = true;
      }

      const [counts] = await tx.execute<{
        users_cnt: string;
        members_cnt: string;
        drives_cnt: string;
        roles_cnt: string;
        rounds_cnt: string;
      }>(sql`
        SELECT
          (SELECT count(*)::text FROM "app"."users") AS users_cnt,
          (SELECT count(*)::text FROM "app"."season_memberships") AS members_cnt,
          (SELECT count(*)::text FROM "app"."drives") AS drives_cnt,
          (SELECT count(*)::text FROM "app"."drive_roles") AS roles_cnt,
          (SELECT count(*)::text FROM "app"."recruitment_rounds") AS rounds_cnt
      `).then((r) => r.rows);

      return {
        seasonCode: season.code,
        usersCount: Number(counts?.users_cnt ?? 0),
        studentMembershipsCount: Number(counts?.members_cnt ?? 0),
        drivesCount: Number(counts?.drives_cnt ?? 0),
        rolesCount: Number(counts?.roles_cnt ?? 0),
        roundsCount: Number(counts?.rounds_cnt ?? 0),
        auditSeedInserted,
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
    throw new Error('MIGRATOR_DATABASE_URL or APP_DATABASE_URL is required for seeding.');
  }
  const result = await seedDemoData({ connectionString, nodeEnv, appMode });
  process.stdout.write(`[placemd/db] Synthetic seed complete: ${JSON.stringify(result)}\n`);
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectEntry) {
  main().catch((err) => {
    console.error('[placemd/db] Seed failed:', err);
    process.exit(1);
  });
}
