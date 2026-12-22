import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { fromDrizzle, PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertLiveTestDatabaseIdentity,
  buildIntegrationTestDbSpecs,
  buildSafePgBossConfig,
  createDatabaseClient,
} from './index.js';
import { runMigrations } from './migrate.js';
import {
  academicCorrectionRequests,
  applications,
  applicationVersions,
  auditEvents,
  completedRoundResults,
  deliveryAttempts,
  driveAssignments,
  driveDocumentRoles,
  driveDocuments,
  driveDocumentVersions,
  driveRoleDeadlineHistory,
  driveRoleRevisions,
  driveRoles,
  drives,
  eligibilityAppeals,
  eligibilityHandoffRuns,
  externalIdentities,
  logicalNotifications,
  participationDecisions,
  placedDerivedSnapshots,
  placementSeasons,
  recruitmentRounds,
  resumeLinkVersions,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  selections,
  studentProfiles,
  users,
  verifiedOffers,
} from './schema/index.js';
import { seedDemoData } from './seed.js';
import { seedLocalReviewDemoFixtures } from './seed-local-review-demo.js';
import { buildSyntheticPdfBuffer } from './synthetic-pdf.js';

/**
 * Live PostgreSQL 18 integration tests against isolated `placemd_test`.
 * NEVER silently skips when REQUIRE_DB_INTEGRATION=1 (used by `pnpm test:integration` and CI).
 * NEVER point these variables at production or Ranjeet's local PG 19 (5432).
 */
const MIGRATOR_URL = process.env.TEST_MIGRATOR_DATABASE_URL;
const APP_URL = process.env.TEST_APP_DATABASE_URL;
const WORKER_URL = process.env.TEST_WORKER_DATABASE_URL;
const READONLY_URL = process.env.TEST_READONLY_DATABASE_URL;
const REQUIRE_LIVE = process.env.REQUIRE_DB_INTEGRATION === '1';

const hasAllUrls = Boolean(MIGRATOR_URL && APP_URL && WORKER_URL && READONLY_URL);
if (REQUIRE_LIVE && !hasAllUrls) {
  throw new Error(
    'CONFIG_ERROR: REQUIRE_DB_INTEGRATION=1 requires all four TEST_*_DATABASE_URL variables; silent skip is forbidden.',
  );
}

const describeLive = hasAllUrls ? describe : describe.skip;

function pgCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === 'string' ? cause.code : undefined;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describeLive('PostgreSQL 18 data foundation integrity & security suite (placemd_test)', () => {
  let migratorClient: ReturnType<typeof createDatabaseClient>;
  let appClient: ReturnType<typeof createDatabaseClient>;
  let workerPool: Pool;
  let readonlyPool: Pool;

  beforeAll(async () => {
    // PM-12: Verify EVERY resolved test connection read-only BEFORE any migration/DDL/seed!
    await assertLiveTestDatabaseIdentity(buildIntegrationTestDbSpecs(process.env));

    await runMigrations({ migratorConnectionString: MIGRATOR_URL! });
    // Repeat migration run immediately to verify strict idempotency
    await runMigrations({ migratorConnectionString: MIGRATOR_URL! });

    migratorClient = createDatabaseClient(MIGRATOR_URL!, { max: 4 });
    appClient = createDatabaseClient(APP_URL!, { max: 4 });
    workerPool = new Pool({ connectionString: WORKER_URL!, max: 4 });
    readonlyPool = new Pool({ connectionString: READONLY_URL!, max: 2 });
  });

  afterAll(async () => {
    await migratorClient?.pool.end();
    await appClient?.pool.end();
    await workerPool?.end();
    await readonlyPool?.end();
  });

  it('seeds synthetic demo cohort idempotently with exact expected counts', async () => {
    const first = await seedDemoData({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });
    expect(first.usersCount).toBe(14);
    expect(first.studentMembershipsCount).toBe(12);
    expect(first.drivesCount).toBe(2);
    expect(first.rolesCount).toBe(3);
    expect(first.roundsCount).toBe(3);
    expect(first.auditSeedInserted).toBe(true);

    const second = await seedDemoData({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });
    expect(second.usersCount).toBe(14);
    expect(second.studentMembershipsCount).toBe(12);
    expect(second.drivesCount).toBe(2);
    expect(second.rolesCount).toBe(3);
    expect(second.roundsCount).toBe(3);
    expect(second.auditSeedInserted).toBe(false);
  });

  it('rolls back domain write, logical_notification, and pg-boss enqueue atomically on failure', async () => {
    const [season] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [asterRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));
    const [s02User] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S02'));
    const [s02Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season!.id),
          eq(seasonMemberships.userId, s02User!.id),
        ),
      );

    const rollbackReceipt = 'APP-ROLLBACK-S02';
    const rollbackIdemKey = sha256('evt-rollback|SUBMIT|1|USR-S02|EMAIL');
    const rollbackSingleton = `rollback-job:${rollbackReceipt}`;

    const appBoss = new PgBoss({
      ...buildSafePgBossConfig('portal_app', APP_URL!, 'pgboss'),
      schedule: false,
    });
    await appBoss.start();
    try {
      await expect(
        appClient.db.transaction(async (tx) => {
          await tx.insert(applications).values({
            seasonId: season!.id,
            driveId: asterRole!.driveId,
            driveRoleId: asterRole!.id,
            seasonMembershipId: s02Member!.id,
            receiptCode: rollbackReceipt,
            status: 'DRAFT',
            activeVersionNo: 0,
          });

          await tx.insert(logicalNotifications).values({
            businessEventId: 'evt-rollback',
            eventType: 'APPLICATION_RECEIPT',
            eventRevision: 1,
            recipientUserId: s02User!.id,
            channel: 'EMAIL',
            idempotencyKey: rollbackIdemKey,
            payloadSha256: sha256('rollback-payload'),
            subjectTemplateKey: 'receipt.v1',
            safeBodyPreview: 'Should roll back completely.',
            status: 'PENDING_DISPATCH',
          });

          const jobId = await appBoss.send(
            'notification.email.dispatch',
            { receiptCode: rollbackReceipt },
            { db: fromDrizzle(tx, sql), singletonKey: rollbackSingleton },
          );
          expect(jobId).toBeTruthy();

          throw new Error('SIMULATED_TX_FAILURE');
        }),
      ).rejects.toThrow('SIMULATED_TX_FAILURE');
    } finally {
      await appBoss.stop({ graceful: true });
    }

    const appCheck = await appClient.db
      .select()
      .from(applications)
      .where(eq(applications.receiptCode, rollbackReceipt));
    const notifCheck = await appClient.db
      .select()
      .from(logicalNotifications)
      .where(eq(logicalNotifications.idempotencyKey, rollbackIdemKey));
    const bossCheck = await migratorClient.pool.query(
      `SELECT count(*)::int AS cnt FROM pgboss.job WHERE singleton_key = $1`,
      [rollbackSingleton],
    );

    expect(appCheck).toHaveLength(0);
    expect(notifCheck).toHaveLength(0);
    expect(bossCheck.rows[0]?.cnt).toBe(0);
  });

  it('handles identical and conflicting concurrent idempotency keys safely without aborting transactions', async () => {
    const [s03User] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S03'));

    async function concurrentInsert(idemKey: string, payloadHash: string) {
      const c = new Client({ connectionString: APP_URL! });
      await c.connect();
      try {
        await c.query('BEGIN');
        const ins = await c.query<{ id: string; payload_sha256: string }>(
          `INSERT INTO app.logical_notifications
             (business_event_id, event_type, event_revision, recipient_user_id, channel,
              idempotency_key, payload_sha256, subject_template_key, safe_body_preview, status)
           VALUES ($1, 'CONC_TEST', 1, $2, 'EMAIL', $3, $4, 'conc.v1', 'Concurrent check', 'PENDING_DISPATCH')
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING id, payload_sha256`,
          ['evt-conc', s03User!.id, idemKey, payloadHash],
        );

        let outcome: 'inserted' | 'idempotent_match' | 'payload_conflict';
        if (ins.rowCount === 1) {
          outcome = 'inserted';
        } else {
          const sel = await c.query<{ payload_sha256: string }>(
            `SELECT payload_sha256 FROM app.logical_notifications WHERE idempotency_key = $1`,
            [idemKey],
          );
          outcome =
            sel.rows[0]?.payload_sha256 === payloadHash
              ? 'idempotent_match'
              : 'payload_conflict';
        }
        // Transaction must stay completely healthy (no 25P02 aborted state)
        await c.query('SELECT 1');
        await c.query('COMMIT');
        return outcome;
      } finally {
        await c.end();
      }
    }

    // Case A: two concurrent identical payloads
    const sameKey = sha256('conc-same-key');
    const sameHash = sha256('conc-same-payload');
    const sameResults = await Promise.all([
      concurrentInsert(sameKey, sameHash),
      concurrentInsert(sameKey, sameHash),
    ]);
    expect([...sameResults].sort()).toEqual(['idempotent_match', 'inserted']);

    const sameRows = await appClient.db
      .select()
      .from(logicalNotifications)
      .where(eq(logicalNotifications.idempotencyKey, sameKey));
    expect(sameRows).toHaveLength(1);

    // Case B: two concurrent conflicting payloads sharing the same idempotency_key
    const conflictKey = sha256('conc-conflict-key');
    const conflictResults = await Promise.all([
      concurrentInsert(conflictKey, sha256('payload-alpha')),
      concurrentInsert(conflictKey, sha256('payload-beta')),
    ]);
    expect([...conflictResults].sort()).toEqual(['inserted', 'payload_conflict']);

    const conflictRows = await appClient.db
      .select()
      .from(logicalNotifications)
      .where(eq(logicalNotifications.idempotencyKey, conflictKey));
    expect(conflictRows).toHaveLength(1);
  });

  it('rejects duplicate season membership, preserves leading zeros, and enforces identity binding', async () => {
    const [season] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [s01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S01'));
    const [s02] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S02'));

    await expect(
      appClient.db.insert(seasonMemberships).values({
        seasonId: season!.id,
        userId: s01!.id,
        rollNumber: '26DEMO991',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23505');

    const [tempUser] = await appClient.db
      .insert(users)
      .values({
        canonicalCode: 'USR-TEST-LZ',
        fullName: 'Leading Zero Synthetic',
        institutionalEmail: 'lz@demo.invalid',
        isSyntheticDemo: true,
      })
      .returning();

    await expect(
      appClient.db.insert(seasonMemberships).values({
        seasonId: season!.id,
        userId: tempUser!.id,
        rollNumber: '26DEMO001',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23505');

    await expect(
      appClient.db.insert(seasonMemberships).values({
        seasonId: season!.id,
        userId: tempUser!.id,
        rollNumber: '=26DEMO001',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(seasonMemberships).values({
        seasonId: season!.id,
        userId: tempUser!.id,
        rollNumber: '0026DEMO01',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
        currentResumeUrl: 'javascript:alert(1)',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    const [lzMember] = await appClient.db
      .insert(seasonMemberships)
      .values({
        seasonId: season!.id,
        userId: tempUser!.id,
        rollNumber: '0026DEMO01',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
        currentResumeUrl: 'https://demo.invalid/resumes/lz.pdf',
      })
      .returning();
    expect(lzMember!.rollNumber).toBe('0026DEMO01');

    // (idp_issuer, idp_subject) composite uniqueness
    await expect(
      appClient.db.insert(externalIdentities).values({
        userId: s02!.id,
        idpIssuer: 'https://demo-idp.invalid',
        idpSubject: 'sso-sub-s01',
        emailVerified: true,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23505');

    const [otherIss] = await appClient.db
      .insert(externalIdentities)
      .values({
        userId: s01!.id,
        idpIssuer: 'https://other-idp.invalid',
        idpSubject: 'sso-sub-s01',
        emailVerified: true,
      })
      .returning();
    expect(otherIss!.idpIssuer).toBe('https://other-idp.invalid');
  });

  it('enforces anti-self-approval, immutable roster_revision_members, published result tamper guards, and state CHECKs', async () => {
    const [adm01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));
    const [s11] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S11'));
    const [s01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S01'));
    const [season] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [s11Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season!.id),
          eq(seasonMemberships.userId, s11!.id),
        ),
      );
    const [s01Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season!.id),
          eq(seasonMemberships.userId, s01!.id),
        ),
      );
    const [asterRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));
    const [beaconRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-BEACON-SWE'));
    const [r3] = await appClient.db
      .select()
      .from(recruitmentRounds)
      .where(
        and(
          eq(recruitmentRounds.driveRoleId, asterRole!.id),
          eq(recruitmentRounds.roundCode, 'R3'),
        ),
      );

    // Self-approval CHECKs & triggers across canonical dual-role USR-S11
    await expect(
      appClient.db.insert(academicCorrectionRequests).values({
        seasonId: season!.id,
        seasonMembershipId: s11Member!.id,
        requestedByUserId: s11!.id,
        fieldName: 'cgpa',
        proposedValue: '9.99',
        reason: 'Self attempt',
        status: 'APPROVED_PENDING_REGISTER_SYNC',
        reviewedByUserId: s11!.id,
        reviewReason: 'Approved self',
        reviewedAt: new Date(),
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(eligibilityAppeals).values({
        seasonId: season!.id,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s11Member!.id,
        submittedByUserId: s11!.id,
        reason: 'Self appeal',
        status: 'APPROVED',
        decidedByUserId: s11!.id,
        decisionReason: 'Approved self',
        decidedAt: new Date(),
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db
        .update(studentProfiles)
        .set({ bonafideVerifiedByUserId: s11!.id })
        .where(eq(studentProfiles.seasonMembershipId, s11Member!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    await expect(
      appClient.db.insert(verifiedOffers).values({
        offerCode: 'OFR-SELF-S11',
        seasonId: season!.id,
        seasonMembershipId: s11Member!.id,
        companyName: 'Self Check Corp',
        jobType: 'FTE',
        annualCtcInr: '1200000.00',
        evidenceRef: 'EV-SELF',
        verifiedByUserId: s11!.id,
        verifiedAt: new Date(),
        writebackIdempotencyKey: 'WB-SELF-S11',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // Create roster revision v1 + immutable member snapshot atomically and finalize
    const { rev1, revMember } = await appClient.db.transaction(async (tx) => {
      const [createdRev] = await tx
        .insert(rosterRevisions)
        .values({
          seasonId: season!.id,
          driveRoleId: asterRole!.id,
          revisionNo: 1,
          sourceRevision: 'AllDB-test-r1',
          sourcePreparedAt: new Date('2026-10-01T05:00:00.000Z'),
          normalizedSetHash: sha256('26DEMO011'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: adm01!.id,
        })
        .returning();

      const [createdMember] = await tx
        .insert(rosterRevisionMembers)
        .values({
          rosterRevisionId: createdRev!.id,
          seasonId: season!.id,
          driveRoleId: asterRole!.id,
          seasonMembershipId: s11Member!.id,
          rollNumberSnapshot: '26DEMO011',
        })
        .returning();

      await tx
        .update(rosterRevisions)
        .set({ isFinalized: true })
        .where(eq(rosterRevisions.id, createdRev!.id));

      return { rev1: createdRev!, revMember: createdMember! };
    });

    // Inserting an additional member into an already finalized roster revision MUST fail (even for migrator!)
    await expect(
      appClient.db.insert(rosterRevisionMembers).values({
        rosterRevisionId: rev1.id,
        seasonId: season!.id,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s01Member!.id,
        rollNumberSnapshot: '26DEMO001',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db.insert(rosterRevisionMembers).values({
        rosterRevisionId: rev1.id,
        seasonId: season!.id,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s01Member!.id,
        rollNumberSnapshot: '26DEMO001',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Un-finalizing or tampering with metadata on finalized roster revision MUST fail
    await expect(
      appClient.db
        .update(rosterRevisions)
        .set({ isFinalized: false })
        .where(eq(rosterRevisions.id, rev1.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      appClient.db
        .update(rosterRevisions)
        .set({ approvedCount: 99 })
        .where(eq(rosterRevisions.id, rev1.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // Committing an unfinalized or count-mismatched roster revision MUST fail at COMMIT
    await expect(
      appClient.db.transaction(async (tx) => {
        await tx.insert(rosterRevisions).values({
          seasonId: season!.id,
          driveRoleId: asterRole!.id,
          revisionNo: 99,
          sourceRevision: 'Unfinalized-test',
          sourcePreparedAt: new Date('2026-10-01T05:00:00.000Z'),
          normalizedSetHash: sha256('unfinalized'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: adm01!.id,
        });
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    const [entry] = await appClient.db
      .insert(rosterEntries)
      .values({
        seasonId: season!.id,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s11Member!.id,
        status: 'ELIGIBLE_APPROVED',
        latestRosterRevisionId: rev1!.id,
      })
      .returning();

    // Mutating current mutable `roster_entries` does NOT alter immutable `roster_revision_members`
    await appClient.db
      .update(rosterEntries)
      .set({ status: 'ELIGIBLE_FLAGGED_FOR_REVIEW', flagReason: 'Simulated recheck' })
      .where(eq(rosterEntries.id, entry!.id));

    const [snapshotAfterFlag] = await appClient.db
      .select()
      .from(rosterRevisionMembers)
      .where(eq(rosterRevisionMembers.id, revMember!.id));
    expect(snapshotAfterFlag!.rollNumberSnapshot).toBe('26DEMO011');

    // Direct tamper on `roster_revision_members` blocked for runtime AND table owner
    await expect(
      appClient.db
        .update(rosterRevisionMembers)
        .set({ rollNumberSnapshot: '26TAMPER' })
        .where(eq(rosterRevisionMembers.id, revMember!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    await expect(
      migratorClient.db
        .update(rosterRevisionMembers)
        .set({ rollNumberSnapshot: '26TAMPER' })
        .where(eq(rosterRevisionMembers.id, revMember!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db
        .delete(rosterRevisionMembers)
        .where(eq(rosterRevisionMembers.id, revMember!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Setup valid application, version, published result for S11
    const [app] = await appClient.db
      .insert(applications)
      .values({
        seasonId: season!.id,
        driveId: asterRole!.driveId,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s11Member!.id,
        receiptCode: 'APP-TEST-S11',
        status: 'SUBMITTED',
        activeVersionNo: 1,
        submittedAt: new Date('2026-10-02T05:00:00.000Z'),
      })
      .returning();

    const [appV1] = await appClient.db
      .insert(applicationVersions)
      .values({
        applicationId: app!.id,
        driveRoleId: asterRole!.id,
        versionNumber: 1,
        rosterRevisionId: rev1!.id,
        submittedResumeUrl: 'https://demo.invalid/resumes/s11-a.pdf',
        snapshotRollNumber: '26DEMO011',
        snapshotFullName: 'S11 Demo Dual-Role',
        snapshotInstitutionalEmail: 's11@demo.invalid',
        snapshotBranch: 'CSE',
        snapshotCgpaLatest: '8.25',
        snapshotHasActiveBacklog: false,
        submittedAt: new Date('2026-10-02T05:00:00.000Z'),
      })
      .returning();

    const [roundRes] = await appClient.db
      .insert(completedRoundResults)
      .values({
        roundId: r3!.id,
        driveRoleId: asterRole!.id,
        applicationId: app!.id,
        seasonMembershipId: s11Member!.id,
        outcome: 'SELECTED_IN_FINAL',
        publishedByUserId: adm01!.id,
        publishedAt: new Date(),
      })
      .returning();

    // Selection self-record blocked
    await expect(
      appClient.db.insert(selections).values({
        driveRoleId: asterRole!.id,
        applicationId: app!.id,
        seasonMembershipId: s11Member!.id,
        finalRoundResultId: roundRes!.id,
        recordedByUserId: s11!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // Published round result historical column tamper & DELETE blocked even for migrator
    await expect(
      migratorClient.db
        .update(completedRoundResults)
        .set({ outcome: 'UNSUCCESSFUL' })
        .where(eq(completedRoundResults.id, roundRes!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db
        .delete(completedRoundResults)
        .where(eq(completedRoundResults.id, roundRes!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Other immutable tables
    await expect(
      migratorClient.db
        .update(applicationVersions)
        .set({ submittedResumeUrl: 'https://demo.invalid/tampered.pdf' })
        .where(eq(applicationVersions.id, appV1!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db
        .delete(rosterRevisions)
        .where(eq(rosterRevisions.id, rev1!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db
        .update(auditEvents)
        .set({ action: 'TAMPERED' })
        .where(eq(auditEvents.action, 'SYNTHETIC_DEMO_SEED_APPLIED')),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Forward-only supersession on a separate published row (insert rev 2 on same round? No — separate check using app for S01 on R1)
    const [r1] = await appClient.db
      .select()
      .from(recruitmentRounds)
      .where(
        and(
          eq(recruitmentRounds.driveRoleId, asterRole!.id),
          eq(recruitmentRounds.roundCode, 'R1'),
        ),
      );
    const [s01App] = await appClient.db
      .insert(applications)
      .values({
        seasonId: season!.id,
        driveId: asterRole!.driveId,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s01Member!.id,
        receiptCode: 'APP-TEST-S01',
        status: 'SUBMITTED',
        activeVersionNo: 1,
        submittedAt: new Date(),
      })
      .returning();
    const [pubR1] = await appClient.db
      .insert(completedRoundResults)
      .values({
        roundId: r1!.id,
        driveRoleId: asterRole!.id,
        applicationId: s01App!.id,
        seasonMembershipId: s01Member!.id,
        outcome: 'PENDING_UNREPORTED',
        publishedByUserId: adm01!.id,
        publishedAt: new Date(),
      })
      .returning();
    await appClient.db
      .update(completedRoundResults)
      .set({ isSuperseded: true, correctionReason: 'Delayed recruiter list' })
      .where(eq(completedRoundResults.id, pubR1!.id));
    // Cannot un-supersede once superseded!
    await expect(
      appClient.db
        .update(completedRoundResults)
        .set({ isSuperseded: false })
        .where(eq(completedRoundResults.id, pubR1!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Valid selection & duplicate active offer protection
    const [selOk] = await appClient.db
      .insert(selections)
      .values({
        driveRoleId: asterRole!.id,
        applicationId: app!.id,
        seasonMembershipId: s11Member!.id,
        finalRoundResultId: roundRes!.id,
        recordedByUserId: adm01!.id,
      })
      .returning();

    await appClient.db.insert(verifiedOffers).values({
      offerCode: 'OFR-AST-S11-OK',
      seasonId: season!.id,
      seasonMembershipId: s11Member!.id,
      driveId: asterRole!.driveId,
      driveRoleId: asterRole!.id,
      selectionId: selOk!.id,
      companyName: 'Aster Labs',
      jobType: 'FTE',
      annualCtcInr: '1800000.00',
      evidenceRef: 'EV-AST-S11',
      verifiedByUserId: adm01!.id,
      verifiedAt: new Date(),
      writebackIdempotencyKey: 'WB-AST-S11-1',
    });

    // Duplicate non-revoked offer for same selection -> 23505 partial unique index
    await expect(
      appClient.db.insert(verifiedOffers).values({
        offerCode: 'OFR-AST-S11-DUP',
        seasonId: season!.id,
        seasonMembershipId: s11Member!.id,
        driveId: asterRole!.driveId,
        driveRoleId: asterRole!.id,
        selectionId: selOk!.id,
        companyName: 'Aster Labs',
        jobType: 'FTE',
        annualCtcInr: '1800000.00',
        evidenceRef: 'EV-AST-S11-DUP',
        verifiedByUserId: adm01!.id,
        verifiedAt: new Date(),
        writebackIdempotencyKey: 'WB-AST-S11-2',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23505');

    // Cross-record composite FK mismatch checks (empty finalized revision with approvedCount=0)
    const [beaconRev] = await appClient.db
      .insert(rosterRevisions)
      .values({
        seasonId: season!.id,
        driveRoleId: beaconRole!.id,
        revisionNo: 1,
        sourceRevision: 'Beacon-r1',
        sourcePreparedAt: new Date('2026-10-01T05:00:00.000Z'),
        normalizedSetHash: sha256('beacon'),
        approvedCount: 0,
        addedCount: 0,
        isFinalized: true,
        approvedByUserId: adm01!.id,
      })
      .returning();

    // Even into a finalized 0-member revision, inserting a member MUST fail
    await expect(
      appClient.db.insert(rosterRevisionMembers).values({
        rosterRevisionId: beaconRev!.id,
        seasonId: season!.id,
        driveRoleId: beaconRole!.id,
        seasonMembershipId: s01Member!.id,
        rollNumberSnapshot: '26DEMO001',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // Application version for Aster role referencing Beacon's roster revision -> 23503
    await expect(
      appClient.db.insert(applicationVersions).values({
        applicationId: app!.id,
        driveRoleId: asterRole!.id,
        versionNumber: 2,
        rosterRevisionId: beaconRev!.id,
        submittedResumeUrl: 'https://demo.invalid/resumes/s11-b.pdf',
        snapshotRollNumber: '26DEMO011',
        snapshotFullName: 'S11 Demo Dual-Role',
        snapshotInstitutionalEmail: 's11@demo.invalid',
        snapshotBranch: 'CSE',
        submittedAt: new Date(),
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Roster entry for Aster role pointing to Beacon's roster revision -> 23503
    await expect(
      appClient.db
        .update(rosterEntries)
        .set({ latestRosterRevisionId: beaconRev!.id })
        .where(eq(rosterEntries.id, entry!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Completed round result mismatching student vs application -> 23503
    await expect(
      appClient.db.insert(completedRoundResults).values({
        roundId: r1!.id,
        driveRoleId: asterRole!.id,
        applicationId: s01App!.id,
        seasonMembershipId: s11Member!.id,
        outcome: 'UNSUCCESSFUL',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Participation decision referencing S11's result under S01 -> 23503
    await expect(
      appClient.db.insert(participationDecisions).values({
        driveRoleId: asterRole!.id,
        roundId: r3!.id,
        sourceRoundResultId: roundRes!.id,
        seasonMembershipId: s01Member!.id,
        participationStatus: 'AWAITING_REPLY',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Selection mismatching S01 application/member vs S11 final result -> 23503
    await expect(
      appClient.db.insert(selections).values({
        driveRoleId: asterRole!.id,
        applicationId: s01App!.id,
        seasonMembershipId: s01Member!.id,
        finalRoundResultId: roundRes!.id,
        recordedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Verified offer mismatching drive vs role -> 23503, and selection without drive_role -> 23514
    await expect(
      appClient.db.insert(verifiedOffers).values({
        offerCode: 'OFR-MISMATCH-DRIVE',
        seasonId: season!.id,
        seasonMembershipId: s01Member!.id,
        driveId: asterRole!.driveId,
        driveRoleId: beaconRole!.id,
        companyName: 'Mismatch Corp',
        jobType: 'FTE',
        annualCtcInr: '1200000.00',
        evidenceRef: 'EV-MISMATCH',
        verifiedByUserId: adm01!.id,
        verifiedAt: new Date(),
        writebackIdempotencyKey: 'WB-MISMATCH-1',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    await expect(
      appClient.db.insert(verifiedOffers).values({
        offerCode: 'OFR-NO-ROLE-SEL',
        seasonId: season!.id,
        seasonMembershipId: s01Member!.id,
        selectionId: selOk!.id,
        companyName: 'Chain Check Corp',
        jobType: 'FTE',
        annualCtcInr: '1200000.00',
        evidenceRef: 'EV-CHAIN',
        verifiedByUserId: adm01!.id,
        verifiedAt: new Date(),
        writebackIdempotencyKey: 'WB-CHAIN-1',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    // Two-way pre-final PPO consistency & NaN / negative compensation & state-dependent CHECKs
    await expect(
      appClient.db.insert(verifiedOffers).values({
        offerCode: 'OFR-ORIGIN-ONLY',
        seasonId: season!.id,
        seasonMembershipId: s01Member!.id,
        companyName: 'Origin Only Corp',
        jobType: 'FTE',
        isPrefinalPpo: false,
        offerOrigin: 'PRE_FINAL_YEAR_PPO',
        annualCtcInr: '1200000.00',
        evidenceRef: 'EV-ORIG',
        verifiedByUserId: adm01!.id,
        verifiedAt: new Date(),
        writebackIdempotencyKey: 'WB-ORIG-1',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.pool.query(
        `INSERT INTO app.verified_offers
           (offer_code, season_id, season_membership_id, company_name, job_type,
            annual_ctc_inr, evidence_ref, verified_by_user_id, verified_at, writeback_idempotency_key)
         VALUES ('OFR-NAN', $1, $2, 'NaN Corp', 'FTE', 'NaN'::numeric, 'EV-NAN', $3, clock_timestamp(), 'WB-NAN')`,
        [season!.id, s01Member!.id, adm01!.id],
      ),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db
        .update(studentProfiles)
        .set({ tenthScore: '105.00', tenthScoreScale: 'PERCENTAGE' })
        .where(eq(studentProfiles.seasonMembershipId, s01Member!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-BAD-CLOSED',
        driveId: asterRole!.driveId,
        seasonId: season!.id,
        title: 'Closed Without Timestamp',
        description: 'Should fail state CHECK.',
        jobType: 'FTE',
        annualCtcInr: '1000000.00',
        status: 'CLOSED',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(academicCorrectionRequests).values({
        seasonId: season!.id,
        seasonMembershipId: s01Member!.id,
        requestedByUserId: s01!.id,
        fieldName: 'cgpa',
        proposedValue: '9.00',
        reason: 'Missing review reason',
        status: 'REJECTED',
        reviewedByUserId: adm01!.id,
        reviewedAt: new Date(),
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(logicalNotifications).values({
        businessEventId: 'evt-bad-chan',
        eventType: 'TEST',
        recipientUserId: s01!.id,
        channel: 'IN_APP',
        idempotencyKey: sha256('bad-chan'),
        payloadSha256: sha256('bad-chan-payload'),
        subjectTemplateKey: 't.v1',
        safeBodyPreview: 'Bad channel status.',
        status: 'PENDING_DISPATCH',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    const [validEmailNotif] = await appClient.db
      .insert(logicalNotifications)
      .values({
        businessEventId: 'evt-attempt-chk',
        eventType: 'TEST',
        recipientUserId: s01!.id,
        channel: 'EMAIL',
        idempotencyKey: sha256('attempt-chk'),
        payloadSha256: sha256('attempt-chk-payload'),
        subjectTemplateKey: 't.v1',
        safeBodyPreview: 'Attempt check.',
        status: 'PENDING_DISPATCH',
      })
      .returning();

    await expect(
      appClient.db.insert(deliveryAttempts).values({
        logicalNotificationId: validEmailNotif!.id,
        attemptNo: 1,
        outboundMessageId: 'msg-no-provider-id',
        status: 'ACCEPTED_BY_PROVIDER',
        finishedAt: new Date(),
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    // Raw PlaceD CTC preserved verbatim & participation lock independent of status
    const [placedRow] = await appClient.db
      .insert(placedDerivedSnapshots)
      .values({
        seasonMembershipId: s11Member!.id,
        policyRevision: 'PLACED-POL-TEST-1',
        legacyMinEligibleCtcRaw: '150',
        blockingOfferRaw: '0',
        nonBlockingOfferRaw: '0',
        asOf: new Date(),
      })
      .returning();
    expect(placedRow!.legacyMinEligibleCtcRaw).toBe('150');

    const [part] = await appClient.db
      .insert(participationDecisions)
      .values({
        driveRoleId: asterRole!.id,
        roundId: r3!.id,
        sourceRoundResultId: roundRes!.id,
        seasonMembershipId: s11Member!.id,
        participationStatus: 'AWAITING_REPLY',
        withdrawalLocked: true,
        lockReason: 'FINAL_ROUND_QUALIFIED',
      })
      .returning();
    const [confirmedPart] = await appClient.db
      .update(participationDecisions)
      .set({ participationStatus: 'CONFIRMED', respondedAt: new Date() })
      .where(eq(participationDecisions.id, part!.id))
      .returning();
    expect(confirmedPart!.participationStatus).toBe('CONFIRMED');
    expect(confirmedPart!.withdrawalLocked).toBe(true);
  });

  it('enforces cross-season composite FKs, single active final round, and PLACED policy_revision', async () => {
    const [adm01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));
    const [otherSeason] = await appClient.db
      .insert(placementSeasons)
      .values({
        code: '2027-28',
        name: 'Next Synthetic Season',
        status: 'DRAFT',
        startsAt: new Date('2027-07-01T00:00:00.000Z'),
        endsAt: new Date('2028-06-30T23:59:59.000Z'),
      })
      .returning();
    const [asterDrive] = await appClient.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-DEMO-01'));
    const [asterRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));
    const [s01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S01'));
    const [s01Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(eq(seasonMemberships.userId, s01!.id));

    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-BAD-SEASON',
        driveId: asterDrive!.id,
        seasonId: otherSeason!.id,
        title: 'Mismatched Season Role',
        description: 'Should fail composite FK.',
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1000000.00',
        status: 'DRAFT',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    await expect(
      appClient.db.insert(eligibilityAppeals).values({
        seasonId: otherSeason!.id,
        driveRoleId: asterRole!.id,
        seasonMembershipId: s01Member!.id,
        submittedByUserId: s01!.id,
        reason: 'Wrong season appeal',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    await expect(
      appClient.db.insert(recruitmentRounds).values({
        driveRoleId: asterRole!.id,
        roundCode: 'R4',
        orderIndex: 4,
        title: 'Duplicate Final',
        roundType: 'FINAL',
        isFinal: true,
        status: 'CONFIGURED',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23505');

    await expect(
      appClient.db.insert(eligibilityHandoffRuns).values({
        handoffRunCode: 'RUN-NO-POL',
        producer: 'PLACED',
        seasonId: asterDrive!.seasonId,
        driveId: asterDrive!.id,
        driveRoleId: asterRole!.id,
        sourceRevision: 'src-1',
        asOf: new Date(),
        payloadSha256: sha256('empty'),
        stagedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');
  });

  it('blocks TRUNCATE, DISABLE TRIGGER, GRANT, replication-role bypass, function tamper, and view PII exposure', async () => {
    for (const [label, pool] of [
      ['portal_app', appClient.pool],
      ['portal_worker', workerPool],
      ['portal_readonly_audit', readonlyPool],
    ] as const) {
      for (const stmt of [
        'TRUNCATE app.audit_events',
        'ALTER TABLE app.audit_events DISABLE TRIGGER ALL',
        'SET session_replication_role = replica',
        `CREATE OR REPLACE FUNCTION app.prevent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`,
      ]) {
        await expect(pool.query(stmt), `${label}: ${stmt}`).rejects.toSatisfy(
          (e) => pgCode(e) === '42501',
        );
      }

      // PostgreSQL emits a warning/no-op rather than 42501 when non-owners attempt GRANT without GRANT OPTION;
      // verify effective ACL and PUBLIC / portal_worker SELECT rights remain strictly denied!
      await pool.query('GRANT SELECT ON app.audit_events TO PUBLIC');
    }

    const aclCheck = await migratorClient.pool.query<{
      public_sel: boolean;
      worker_sel: boolean;
      readonly_ins: boolean;
    }>(`
      SELECT
        has_table_privilege('public', 'app.audit_events', 'SELECT') AS public_sel,
        has_table_privilege('portal_worker', 'app.audit_events', 'SELECT') AS worker_sel,
        has_table_privilege('portal_readonly_audit', 'app.audit_events', 'INSERT') AS readonly_ins
    `);
    expect(aclCheck.rows[0]).toEqual({
      public_sel: false,
      worker_sel: false,
      readonly_ins: false,
    });

    // Readonly audit cannot execute trigger functions or read raw base tables
    await expect(
      readonlyPool.query(`SELECT has_function_privilege('portal_readonly_audit', 'app.prevent_mutation()', 'EXECUTE') AS can_exec`),
    ).resolves.toSatisfy((r) => r.rows[0]?.can_exec === false);

    for (const baseTable of [
      'app.writeback_records',
      'app.logical_notifications',
      'app.roster_revisions',
      'app.season_memberships',
      'app.student_profiles',
      'app.sessions',
    ]) {
      await expect(readonlyPool.query(`SELECT 1 FROM ${baseTable} LIMIT 1`)).rejects.toSatisfy(
        (e) => pgCode(e) === '42501',
      );
    }

    // Audit views must expose zero sensitive PII or secret columns
    const bannedColumns = new Set([
      'personal_email',
      'contact_number',
      'date_of_birth',
      'permanent_address',
      'is_pwd',
      'current_resume_url',
      'submitted_resume_url',
      'answers_json',
      'safe_body_preview',
      'token_sha256',
      'payload_delta',
    ]);
    const viewCols = await migratorClient.pool.query<{
      table_name: string;
      column_name: string;
    }>(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name LIKE 'v_%'`,
    );
    const leaked = viewCols.rows.filter((c) => bannedColumns.has(c.column_name));
    expect(leaked).toEqual([]);
  });

  it('enforces least-privilege role separation and pg-boss v12 send/supervise without DDL or pgboss.bam writes', async () => {
    await expect(appClient.pool.query('CREATE TABLE app._bad(id int)')).rejects.toSatisfy(
      (e) => pgCode(e) === '42501',
    );
    await expect(
      appClient.pool.query(
        `INSERT INTO pgboss.bam (id, command, queue, status) VALUES ('00000000-0000-0000-0000-000000000001', 'x', 'q', 'pending')`,
      ),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');
    await expect(appClient.pool.query('DELETE FROM app.applications')).rejects.toSatisfy(
      (e) => pgCode(e) === '42501',
    );
    await expect(
      appClient.pool.query(`UPDATE app.audit_events SET action = 'X'`),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');

    const [s01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S01'));
    const idemKey = sha256('evt-1|EMAIL|1|USR-S01|EMAIL');
    const payloadHash = sha256('canonical-payload-v1');

    await appClient.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(logicalNotifications)
        .values({
          businessEventId: 'evt-1',
          eventType: 'ELIGIBILITY_INVITE',
          eventRevision: 1,
          recipientUserId: s01!.id,
          channel: 'EMAIL',
          idempotencyKey: idemKey,
          payloadSha256: payloadHash,
          subjectTemplateKey: 'invite.v1',
          safeBodyPreview: 'You are eligible for Aster Labs.',
          status: 'PENDING_DISPATCH',
        })
        .onConflictDoNothing({ target: logicalNotifications.idempotencyKey })
        .returning({ id: logicalNotifications.id });
      expect(inserted).toHaveLength(1);

      const appBoss = new PgBoss({
        ...buildSafePgBossConfig('portal_app', APP_URL!, 'pgboss'),
        schedule: false,
      });
      const appBossErrors: string[] = [];
      appBoss.on('error', (err) => appBossErrors.push(err.message));
      await appBoss.start();
      try {
        const jobId = await appBoss.send(
          'notification.email.dispatch',
          { logicalNotificationId: inserted[0]!.id },
          { db: fromDrizzle(tx, sql), singletonKey: `email:${inserted[0]!.id}` },
        );
        expect(jobId).toBeTruthy();
        expect(appBossErrors).toEqual([]);
      } finally {
        await appBoss.stop({ graceful: true });
      }
    });

    await expect(workerPool.query('SELECT * FROM app.student_profiles')).rejects.toSatisfy(
      (e) => pgCode(e) === '42501',
    );
    await expect(workerPool.query('DELETE FROM app.applications')).rejects.toSatisfy(
      (e) => pgCode(e) === '42501',
    );
    await expect(
      workerPool.query(`UPDATE app.verified_offers SET company_name = 'Evil'`),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');
    await expect(
      workerPool.query(
        `INSERT INTO pgboss.bam (id, command, queue, status) VALUES ('00000000-0000-0000-0000-000000000002', 'x', 'q', 'pending')`,
      ),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');
    await expect(
      workerPool.query(`UPDATE pgboss.version SET version = 999`),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');

    const safeWorkerBoss = new PgBoss({
      ...buildSafePgBossConfig('portal_worker', WORKER_URL!, 'pgboss'),
      schedule: false,
    });
    const workerBossErrors: string[] = [];
    safeWorkerBoss.on('error', (err) => workerBossErrors.push(err.message));
    await safeWorkerBoss.start();
    try {
      await safeWorkerBoss.supervise('notification.email.dispatch');
      const jobs = await safeWorkerBoss.fetch('notification.email.dispatch', { batchSize: 1 });
      expect(jobs).toHaveLength(1);
      await safeWorkerBoss.complete('notification.email.dispatch', jobs[0]!.id);
      expect(workerBossErrors).toEqual([]);
    } finally {
      await safeWorkerBoss.stop({ graceful: true });
    }

    for (const view of [
      'app.audit_events',
      'app.v_unacknowledged_writebacks',
      'app.v_delivery_reconciliation_queue',
      'app.v_roster_revision_summary',
    ]) {
      const res = await readonlyPool.query(`SELECT * FROM ${view} LIMIT 5`);
      expect(res.rows).toBeDefined();
    }
    await expect(
      readonlyPool.query(
        `INSERT INTO app.audit_events (acting_role_context, entity_type, entity_id, action) VALUES ('ADMIN', 'x', 'y', 'z')`,
      ),
    ).rejects.toSatisfy((e) => pgCode(e) === '42501');
  });

  it('proves post-lock clock_timestamp() detects cutoff elapsed even when transaction-start now() was earlier', async () => {
    const connA = new Client({ connectionString: APP_URL! });
    const connB = new Client({ connectionString: APP_URL! });
    await connA.connect();
    await connB.connect();
    try {
      const cutoffRes = await connA.query<{ cutoff_at: string }>(
        `SELECT (clock_timestamp() + interval '800 milliseconds') AS cutoff_at`,
      );
      const cutoffAt = cutoffRes.rows[0]!.cutoff_at;
      const roleRow = await connA.query<{ id: string }>(
        `SELECT id FROM app.drive_roles WHERE role_code = 'ROLE-DEMO-SWE-01'`,
      );
      const roleId = roleRow.rows[0]!.id;

      await connA.query('BEGIN');
      await connA.query(`SELECT id FROM app.drive_roles WHERE id = $1 FOR UPDATE`, [roleId]);

      await connB.query('BEGIN');
      const startNow = await connB.query<{ before_cutoff: boolean }>(
        `SELECT (now() < $1::timestamptz) AS before_cutoff`,
        [cutoffAt],
      );
      expect(startNow.rows[0]!.before_cutoff).toBe(true);

      const lockPromise = connB.query(
        `SELECT id FROM app.drive_roles WHERE id = $1 FOR SHARE`,
        [roleId],
      );

      await new Promise((r) => setTimeout(r, 1100));
      await connA.query('ROLLBACK');
      await lockPromise;

      const afterLock = await connB.query<{
        tx_now_before: boolean;
        clock_before: boolean;
      }>(
        `SELECT (now() < $1::timestamptz) AS tx_now_before, (clock_timestamp() < $1::timestamptz) AS clock_before`,
        [cutoffAt],
      );
      await connB.query('ROLLBACK');

      expect(afterLock.rows[0]!.tx_now_before).toBe(true);
      expect(afterLock.rows[0]!.clock_before).toBe(false);
    } finally {
      await connA.end();
      await connB.end();
    }
  });

  it('enforces composite roster provenance FK across matching role, same-drive role mismatch, cross-drive, cross-season, null source, finalized lock, and historical preservation (PM-05)', async () => {
    const [season26] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [season27] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2027-28'));
    const [adm01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));
    const [s01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S01'));
    const [s01Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season26!.id),
          eq(seasonMemberships.userId, s01!.id),
        ),
      );
    const [asterRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));
    const [beaconDrive] = await appClient.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-DEMO-02'));
    const [beaconSweRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-BEACON-SWE'));
    const [beaconAnalystRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-BEACON-ANALYST'));

    // Create a drive + role in a different season (2027-28)
    const [otherDrive] = await appClient.db
      .insert(drives)
      .values({
        driveCode: 'DRV-PM05-OTHER',
        seasonId: season27!.id,
        companyName: 'Cedar Test Corp',
        status: 'DRAFT',
        createdByUserId: adm01!.id,
      })
      .returning();
    const [otherSeasonRole] = await appClient.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-PM05-OTHER',
        driveId: otherDrive!.id,
        seasonId: season27!.id,
        title: 'Test Engineer',
        description: 'Synthetic PM-05 cross-season check role.',
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '900000.00',
        status: 'DRAFT',
      })
      .returning();

    // Handoff run bound specifically to (2026-27, DRV-DEMO-02, ROLE-BEACON-SWE)
    const [runBeaconSwe] = await appClient.db
      .insert(eligibilityHandoffRuns)
      .values({
        handoffRunCode: 'RUN-PM05-BEACON-SWE',
        producer: 'MANUAL_EXCEL',
        seasonId: season26!.id,
        driveId: beaconDrive!.id,
        driveRoleId: beaconSweRole!.id,
        sourceRevision: 'pm05-rev-1',
        asOf: new Date(),
        payloadSha256: sha256('pm05-beacon-swe-payload'),
        status: 'APPROVED',
        stagedByUserId: adm01!.id,
        approvedByUserId: adm01!.id,
        approvedAt: new Date(),
      })
      .returning();

    // 1. Matching source run & roster role succeeds and finalizes cleanly
    const [matchedRev] = await appClient.db.transaction(async (tx) => {
      const [rev] = await tx
        .insert(rosterRevisions)
        .values({
          seasonId: season26!.id,
          driveRoleId: beaconSweRole!.id,
          revisionNo: 91,
          sourceHandoffRunId: runBeaconSwe!.id,
          sourceRevision: 'pm05-rev-1',
          sourcePreparedAt: new Date(),
          normalizedSetHash: sha256('pm05-matched-set'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: adm01!.id,
        })
        .returning();
      await tx.insert(rosterRevisionMembers).values({
        rosterRevisionId: rev!.id,
        seasonId: season26!.id,
        driveRoleId: beaconSweRole!.id,
        seasonMembershipId: s01Member!.id,
        rollNumberSnapshot: s01Member!.rollNumber,
      });
      return tx
        .update(rosterRevisions)
        .set({ isFinalized: true })
        .where(eq(rosterRevisions.id, rev!.id))
        .returning();
    });
    expect(matchedRev?.sourceHandoffRunId).toBe(runBeaconSwe!.id);
    expect(matchedRev?.isFinalized).toBe(true);

    // 2. Different role belonging to the SAME drive (ROLE-BEACON-ANALYST vs ROLE-BEACON-SWE on DRV-DEMO-02)
    await expect(
      appClient.db.insert(rosterRevisions).values({
        seasonId: season26!.id,
        driveRoleId: beaconAnalystRole!.id,
        revisionNo: 92,
        sourceHandoffRunId: runBeaconSwe!.id,
        sourceRevision: 'pm05-bad-same-drive',
        sourcePreparedAt: new Date(),
        normalizedSetHash: sha256('pm05-bad-same-drive'),
        approvedCount: 0,
        addedCount: 0,
        isFinalized: true,
        approvedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // 3. Different drive (ROLE-DEMO-SWE-01 on DRV-DEMO-01 vs DRV-DEMO-02)
    await expect(
      appClient.db.insert(rosterRevisions).values({
        seasonId: season26!.id,
        driveRoleId: asterRole!.id,
        revisionNo: 93,
        sourceHandoffRunId: runBeaconSwe!.id,
        sourceRevision: 'pm05-bad-cross-drive',
        sourcePreparedAt: new Date(),
        normalizedSetHash: sha256('pm05-bad-cross-drive'),
        approvedCount: 0,
        addedCount: 0,
        isFinalized: true,
        approvedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // 4. Different season (2027-28 role vs 2026-27 handoff run)
    await expect(
      appClient.db.insert(rosterRevisions).values({
        seasonId: season27!.id,
        driveRoleId: otherSeasonRole!.id,
        revisionNo: 94,
        sourceHandoffRunId: runBeaconSwe!.id,
        sourceRevision: 'pm05-bad-cross-season',
        sourcePreparedAt: new Date(),
        normalizedSetHash: sha256('pm05-bad-cross-season'),
        approvedCount: 0,
        addedCount: 0,
        isFinalized: true,
        approvedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // 5. Permitted NULL source reference (e.g., manual legacy/appeal revision without handoff run)
    const [nullSourceRev] = await appClient.db
      .insert(rosterRevisions)
      .values({
        seasonId: season26!.id,
        driveRoleId: beaconAnalystRole!.id,
        revisionNo: 95,
        sourceHandoffRunId: null,
        sourceRevision: 'pm05-null-source',
        sourcePreparedAt: new Date(),
        normalizedSetHash: sha256('pm05-null-source'),
        approvedCount: 0,
        addedCount: 0,
        isFinalized: true,
        approvedByUserId: adm01!.id,
      })
      .returning();
    expect(nullSourceRev?.sourceHandoffRunId).toBeNull();
    expect(nullSourceRev?.isFinalized).toBe(true);

    // 6. Finalized roster protection preserved (cannot insert extra member or unfinalize/repoint source)
    const [s02] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-S02'));
    const [s02Member] = await appClient.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season26!.id),
          eq(seasonMemberships.userId, s02!.id),
        ),
      );
    await expect(
      appClient.db.insert(rosterRevisionMembers).values({
        rosterRevisionId: matchedRev!.id,
        seasonId: season26!.id,
        driveRoleId: beaconSweRole!.id,
        seasonMembershipId: s02Member!.id,
        rollNumberSnapshot: s02Member!.rollNumber,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      migratorClient.db
        .update(rosterRevisions)
        .set({ isFinalized: false })
        .where(eq(rosterRevisions.id, matchedRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      appClient.db
        .update(rosterRevisions)
        .set({ sourceHandoffRunId: null })
        .where(eq(rosterRevisions.id, matchedRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // 7. Historical revisions & referenced handoff runs preserved intact
    await expect(
      migratorClient.db
        .delete(eligibilityHandoffRuns)
        .where(eq(eligibilityHandoffRuns.id, runBeaconSwe!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '23001');
    await expect(
      migratorClient.db
        .delete(rosterRevisions)
        .where(eq(rosterRevisions.id, matchedRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    const persisted = await migratorClient.db
      .select()
      .from(rosterRevisionMembers)
      .where(eq(rosterRevisionMembers.rosterRevisionId, matchedRev!.id));
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.seasonMembershipId).toBe(s01Member!.id);
  });

  it('maintains coherent resume_link_versions on fresh seed, repeat idempotency, manual edits, snapshots, and empty state (PM-06)', async () => {
    const [season26] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const loadMemberByCode = async (code: string) => {
      const [u] = await appClient.db.select().from(users).where(eq(users.canonicalCode, code));
      const [m] = await appClient.db
        .select()
        .from(seasonMemberships)
        .where(and(eq(seasonMemberships.seasonId, season26!.id), eq(seasonMemberships.userId, u!.id)));
      return { user: u!, member: m! };
    };

    // 1. Fresh seedDemoData initialized v1 SEED_BACKFILL for all 12 seeded cohort memberships
    const seededCodes = Array.from({ length: 12 }, (_, i) => `USR-S${String(i + 1).padStart(2, '0')}`);
    for (const code of seededCodes) {
      const { member: m } = await loadMemberByCode(code);
      expect(m.currentResumeUrl).not.toBeNull();
      const vers = await migratorClient.db
        .select()
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, m.id));
      expect(vers.length).toBeGreaterThanOrEqual(1);
      const v1 = vers.find((v) => v.versionNumber === 1);
      expect(v1?.changeSource).toBe('SEED_BACKFILL');
      expect(v1?.resumeUrl).toBe(m.currentResumeUrl);
      expect(v1?.linkType).toBe('DIRECT_PDF_URL');
      expect(v1?.createdAt.toISOString()).toBe(m.registeredAt?.toISOString());
    }

    // 2. Simulate manual edit on USR-S02 + immutable registration receipt snapshot before running review fixture
    const s02Before = await loadMemberByCode('USR-S02');
    const s02ManualUrl = 'https://drive.google.com/file/d/MANUAL_S02_USER_EDIT/view';
    await appClient.db.transaction(async (tx) => {
      await tx.insert(resumeLinkVersions).values({
        seasonId: season26!.id,
        seasonMembershipId: s02Before.member.id,
        versionNumber: 2,
        resumeUrl: s02ManualUrl,
        linkType: 'GOOGLE_DRIVE_FILE',
        displayLabel: 'My Edited Resume',
        changeSource: 'PROFILE_UPDATE',
        changedByUserId: s02Before.user.id,
      });
      await tx
        .update(seasonMemberships)
        .set({
          currentResumeUrl: s02ManualUrl,
          version: sql`${seasonMemberships.version} + 1`,
          registrationReceiptCode: 'RCPT-PM06-S02',
          registrationConfirmedAt: new Date(),
          registrationReceiptSnapshot: {
            submittedResumeUrl: 'https://demo.invalid/resumes/s02-a.pdf',
            reviewAcknowledged: true,
          },
        })
        .where(eq(seasonMemberships.id, s02Before.member.id));
    });

    // 3. Empty resume state member must remain null with 0 history rows across repeated seeds
    const [emptyUser] = await migratorClient.db
      .insert(users)
      .values({
        canonicalCode: 'USR-PM06-EMPTY',
        fullName: 'PM06 Empty Resume Test',
        institutionalEmail: 'pm06empty@demo.invalid',
        isSyntheticDemo: true,
        status: 'ACTIVE',
      })
      .returning();
    const [emptyMem] = await migratorClient.db
      .insert(seasonMemberships)
      .values({
        seasonId: season26!.id,
        userId: emptyUser!.id,
        rollNumber: '26PM06E01',
        programmeType: 'B_TECH',
        programmeBranch: 'ECE',
        registrationStatus: 'COHORT_PRELOADED',
        currentResumeUrl: null,
      })
      .returning();

    // 4. Run seedLocalReviewDemoFixtures + repeat BOTH seeds to prove idempotency & version bumps
    const review1 = await seedLocalReviewDemoFixtures({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });
    expect(review1.resumesSeeded).toEqual([
      'S01:v2:GOOGLE_DRIVE_FILE',
      'S03:v2:GOOGLE_DOCS',
      'S04:v2:GOOGLE_DRIVE_FOLDER',
    ]);
    // Earlier test #5 already created APP-TEST-S01 on ROLE-DEMO-SWE-01 for USR-S01,
    // so seedLocalReviewDemoFixtures must NOT create a duplicate application row.
    expect(review1.s01AppSnapshotSeeded).toBe(false);

    const review2 = await seedLocalReviewDemoFixtures({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });
    expect(review2.resumesSeeded).toEqual([]);
    expect(review2.s01AppSnapshotSeeded).toBe(false);

    await seedDemoData({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });

    // 5. Verify current URL <-> latest history consistency & incremented membership.version
    for (const [code, expectedUrl, expectedType] of [
      ['USR-S01', 'https://drive.google.com/file/d/DEMO_S01_RESUME_V2/view', 'GOOGLE_DRIVE_FILE'],
      ['USR-S03', 'https://docs.google.com/document/d/DEMO_S03_RESUME_DOC/edit', 'GOOGLE_DOCS'],
      ['USR-S04', 'https://drive.google.com/drive/folders/DEMO_S04_RESUME_FOLDER', 'GOOGLE_DRIVE_FOLDER'],
    ] as const) {
      const m = await loadMemberByCode(code);
      const vers = await migratorClient.db
        .select()
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, m.member.id));
      expect(m.member.version).toBe(2);
      expect(m.member.currentResumeUrl).toBe(expectedUrl);
      expect(vers).toHaveLength(2);
      const v2 = vers.find((v) => v.versionNumber === 2);
      expect(v2?.resumeUrl).toBe(expectedUrl);
      expect(v2?.linkType).toBe(expectedType);
      expect(v2?.changeSource).toBe('PROFILE_UPDATE');
    }

    // 6. Manually edited S02 & its immutable receipt snapshot remain untouched
    const s02After = await loadMemberByCode('USR-S02');
    const s02Vers = await migratorClient.db
      .select()
      .from(resumeLinkVersions)
      .where(eq(resumeLinkVersions.seasonMembershipId, s02After.member.id));
    expect(s02After.member.currentResumeUrl).toBe(s02ManualUrl);
    expect(s02After.member.version).toBe(2);
    expect(s02Vers).toHaveLength(2);
    expect(
      (s02After.member.registrationReceiptSnapshot as { submittedResumeUrl?: string } | null)
        ?.submittedResumeUrl,
    ).toBe('https://demo.invalid/resumes/s02-a.pdf');

    // Immutable application_versions snapshot preserves v1 (s01-a.pdf) even though current link is v2
    // (Verified via a fresh ROLE-BEACON-ANALYST application for USR-S01 referencing the existing finalized rev 95)
    const [beaconDrive2] = await migratorClient.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-DEMO-02'));
    const [beaconAnalyst2] = await migratorClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-BEACON-ANALYST'));
    const [rev95] = await migratorClient.db
      .select()
      .from(rosterRevisions)
      .where(and(eq(rosterRevisions.driveRoleId, beaconAnalyst2!.id), eq(rosterRevisions.revisionNo, 95)));
    const s01After = await loadMemberByCode('USR-S01');
    const [pm06App] = await migratorClient.db
      .insert(applications)
      .values({
        seasonId: season26!.id,
        driveId: beaconDrive2!.id,
        driveRoleId: beaconAnalyst2!.id,
        seasonMembershipId: s01After.member.id,
        receiptCode: 'APP-PM06-S01',
        status: 'SUBMITTED',
        activeVersionNo: 1,
        submittedAt: new Date(),
      })
      .returning();
    await migratorClient.db.insert(applicationVersions).values({
      applicationId: pm06App!.id,
      driveRoleId: beaconAnalyst2!.id,
      versionNumber: 1,
      rosterRevisionId: rev95!.id,
      submittedResumeUrl: 'https://demo.invalid/resumes/s01-a.pdf',
      snapshotRollNumber: s01After.member.rollNumber,
      snapshotFullName: s01After.user.fullName,
      snapshotInstitutionalEmail: s01After.user.institutionalEmail,
      snapshotBranch: s01After.member.programmeBranch,
      snapshotCgpaLatest: '8.62',
      snapshotHasActiveBacklog: false,
      submittedAt: new Date(),
    });
    // Re-run seedLocalReviewDemoFixtures + append v3; verify app snapshot stays at s01-a.pdf
    await appClient.db.transaction(async (tx) => {
      await tx.insert(resumeLinkVersions).values({
        seasonId: season26!.id,
        seasonMembershipId: s01After.member.id,
        versionNumber: 3,
        resumeUrl: 'https://drive.google.com/file/d/DEMO_S01_RESUME_V3/view',
        linkType: 'GOOGLE_DRIVE_FILE',
        displayLabel: 'V3 Resume',
        changeSource: 'PROFILE_UPDATE',
        changedByUserId: s01After.user.id,
      });
      await tx
        .update(seasonMemberships)
        .set({
          currentResumeUrl: 'https://drive.google.com/file/d/DEMO_S01_RESUME_V3/view',
          version: sql`${seasonMemberships.version} + 1`,
        })
        .where(eq(seasonMemberships.id, s01After.member.id));
    });
    const review3 = await seedLocalReviewDemoFixtures({
      connectionString: MIGRATOR_URL!,
      nodeEnv: 'test',
      appMode: 'demo',
    });
    expect(review3.resumesSeeded).toEqual([]);
    const [s01AppV1] = await migratorClient.db
      .select()
      .from(applicationVersions)
      .where(eq(applicationVersions.applicationId, pm06App!.id));
    expect(s01AppV1?.submittedResumeUrl).toBe('https://demo.invalid/resumes/s01-a.pdf');

    // 7. Empty resume member stays null with 0 history rows
    const [emptyAfter] = await migratorClient.db
      .select()
      .from(seasonMemberships)
      .where(eq(seasonMemberships.id, emptyMem!.id));
    const emptyVers = await migratorClient.db
      .select()
      .from(resumeLinkVersions)
      .where(eq(resumeLinkVersions.seasonMembershipId, emptyMem!.id));
    expect(emptyAfter?.currentResumeUrl).toBeNull();
    expect(emptyAfter?.version).toBe(1);
    expect(emptyVers).toHaveLength(0);
  });

  it('enforces Task 5.1 drive/role lifecycle triggers, A3 disclosure CHECKs, append-only history, and baseline backfill (0014–0015)', async () => {
    const [season26] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [adm01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));
    const [asterRole] = await appClient.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));

    // 1. Insert baseline revision on ROLE-DEMO-SWE-01 (fresh DB migrates before seed;
    //    existing rows on upgraded DBs such as placemd_dev are backfilled by 0015).
    const [baselineRev] = await appClient.db
      .insert(driveRoleRevisions)
      .values({
        driveRoleId: asterRole!.id,
        revisionNo: 1,
        changeType: 'PUBLISHED',
        changeReason: 'Baseline test revision snapshot.',
        snapshotJson: { title: asterRole!.title, status: asterRole!.status },
        changedByUserId: adm01!.id,
        actingRoleContext: 'ADMIN',
      })
      .returning();

    // 2. Append-only protection on drive_role_revisions & drive_role_deadline_history
    await expect(
      appClient.db
        .update(driveRoleRevisions)
        .set({ changeReason: 'Tamper attempt' })
        .where(eq(driveRoleRevisions.id, baselineRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');
    await expect(
      migratorClient.db
        .update(driveRoleRevisions)
        .set({ changeReason: 'Owner tamper attempt' })
        .where(eq(driveRoleRevisions.id, baselineRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      migratorClient.db
        .delete(driveRoleRevisions)
        .where(eq(driveRoleRevisions.id, baselineRev!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      appClient.pool.query('TRUNCATE TABLE app.drive_role_revisions'),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // 3. Create fresh drive with recruiter contact for lifecycle & A3 CHECK tests
    const [testDrive] = await appClient.db
      .insert(drives)
      .values({
        driveCode: 'DRV-DB51-CHECK',
        seasonId: season26!.id,
        companyName: 'DB51 Verification Labs',
        recruiterContactEmail: 'hr@db51-demo.invalid',
        allowMultipleRoles: true,
        status: 'DRAFT',
        createdByUserId: adm01!.id,
      })
      .returning();

    // 4. A3 disclosure pair CHECKs
    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-DB51-PAIR1',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'Bad Pair Disclosed Null',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: null,
        status: 'DRAFT',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-DB51-PAIR2',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'Bad Pair Undisclosed Amt',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
        annualCtcInr: '1000000.00',
        status: 'DRAFT',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    // 5. PUBLISHED_OPEN A3 CHECK across job types
    const futureCutoff = new Date('2027-05-01T12:30:00.000Z');
    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-DB51-FTE-NOTSET',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'FTE Missing CTC',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        cutoffAt: futureCutoff,
        publishedAt: new Date(),
        status: 'PUBLISHED_OPEN',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-DB51-INT-UNDISC',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'Internship Undisclosed Stipend',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'INTERNSHIP',
        stipendDisclosureStatus: 'UNDISCLOSED',
        monthlyStipendInr: null,
        cutoffAt: futureCutoff,
        publishedAt: new Date(),
        status: 'PUBLISHED_OPEN',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23514');

    // Valid undisclosed FTE & valid unpaid (0.00) Internship succeed
    const [openRole] = await appClient.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-DB51-FTE-UNDISC',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'FTE Undisclosed OK',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
        annualCtcInr: null,
        cutoffAt: futureCutoff,
        publishedAt: new Date(),
        status: 'PUBLISHED_OPEN',
      })
      .returning();

    const [dhRow] = await appClient.db
      .insert(driveRoleDeadlineHistory)
      .values({
        driveRoleId: openRole!.id,
        revisionNo: 1,
        previousCutoffAt: null,
        newCutoffAt: futureCutoff,
        reason: 'Initial publish deadline',
        changedByUserId: adm01!.id,
        actingRoleContext: 'ADMIN',
      })
      .returning();
    await expect(
      migratorClient.db
        .update(driveRoleDeadlineHistory)
        .set({ reason: 'Tamper deadline' })
        .where(eq(driveRoleDeadlineHistory.id, dhRow!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // 6. Trigger blocks clearing last recruiter contact while role is PUBLISHED_OPEN
    await expect(
      appClient.db
        .update(drives)
        .set({ recruiterContactEmail: null, recruiterContactPhone: null })
        .where(eq(drives.id, testDrive!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // 7. Trigger blocks reverting PUBLISHED_OPEN -> DRAFT, reopening CLOSED, deleting roles/drives
    await expect(
      appClient.db
        .update(driveRoles)
        .set({ status: 'DRAFT' })
        .where(eq(driveRoles.id, openRole!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await appClient.db
      .update(driveRoles)
      .set({
        status: 'CLOSED',
        closedAt: new Date(),
        closedByUserId: adm01!.id,
        closeReason: 'Completed intake',
      })
      .where(eq(driveRoles.id, openRole!.id));

    await expect(
      appClient.db
        .update(driveRoles)
        .set({ status: 'PUBLISHED_OPEN' })
        .where(eq(driveRoles.id, openRole!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      migratorClient.db.delete(driveRoles).where(eq(driveRoles.id, openRole!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // 8. Cancelling parent drive blocks adding new roles & reopening CANCELLED drive
    await appClient.db
      .update(drives)
      .set({
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledByUserId: adm01!.id,
        cancellationReason: 'Cancelled for trigger verification',
      })
      .where(eq(drives.id, testDrive!.id));

    await expect(
      appClient.db
        .update(drives)
        .set({ status: 'PUBLISHED' })
        .where(eq(drives.id, testDrive!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    await expect(
      appClient.db.insert(driveRoles).values({
        roleCode: 'ROLE-DB51-AFTER-CANCEL',
        driveId: testDrive!.id,
        seasonId: season26!.id,
        title: 'Blocked New Role',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        status: 'DRAFT',
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    // 9. Verify drive_assignments row remains intact with non-null lock check
    const [asgn] = await appClient.db
      .select()
      .from(driveAssignments)
      .where(eq(driveAssignments.driveId, asterRole!.driveId));
    expect(asgn).toBeDefined();
  });

  it('enforces migrations 0016-0017: immutable PDF versions, cross-drive link FK, reopen-by-deadline trigger, and terminal CANCELLED', async () => {
    const [season26] = await appClient.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    const [adm01] = await appClient.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));

    const [d1] = await appClient.db
      .insert(drives)
      .values({
        driveCode: 'DRV-DB51-0017A',
        seasonId: season26!.id,
        companyName: 'DB 0017 Drive A',
        recruiterContactEmail: 'hr-a@db0017.invalid',
        allowMultipleRoles: true,
        status: 'PUBLISHED',
        createdByUserId: adm01!.id,
      })
      .returning();
    const [d2] = await appClient.db
      .insert(drives)
      .values({
        driveCode: 'DRV-DB51-0017B',
        seasonId: season26!.id,
        companyName: 'DB 0017 Drive B',
        recruiterContactEmail: 'hr-b@db0017.invalid',
        allowMultipleRoles: false,
        status: 'DRAFT',
        createdByUserId: adm01!.id,
      })
      .returning();

    const cutoff1 = new Date('2027-07-01T12:30:00.000Z');
    const cutoff2 = new Date('2027-07-15T12:30:00.000Z');
    const [r1] = await appClient.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-DB51-0017A1',
        driveId: d1!.id,
        seasonId: season26!.id,
        title: 'Platform Engineer',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1400000.00',
        cutoffAt: cutoff1,
        deadlineRevisionNo: 1,
        publishedAt: new Date(),
        status: 'PUBLISHED_OPEN',
      })
      .returning();
    const [r2Other] = await appClient.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-DB51-0017B1',
        driveId: d2!.id,
        seasonId: season26!.id,
        title: 'Other Drive Role',
        description: 'Desc',
        locations: ['Delhi'],
        jobType: 'FTE',
        status: 'DRAFT',
      })
      .returning();

    // PDF document + immutable version
    const pdf = buildSyntheticPdfBuffer('DB 0017 Check', ['Synthetic test payload']);
    const [doc] = await appClient.db
      .insert(driveDocuments)
      .values({
        driveId: d1!.id,
        seasonId: season26!.id,
        title: 'Drive A JD PDF',
        category: 'JD',
        visibility: 'STUDENT_VISIBLE',
        isDriveCommon: false,
        status: 'ACTIVE',
        activeVersionNo: 1,
        createdByUserId: adm01!.id,
      })
      .returning();
    const [ver] = await appClient.db
      .insert(driveDocumentVersions)
      .values({
        documentId: doc!.id,
        driveId: d1!.id,
        versionNo: 1,
        originalFilename: 'drive-a.pdf',
        mimeType: 'application/pdf',
        byteSize: pdf.byteSize,
        sha256Hex: pdf.sha256Hex,
        storageKey: `${d1!.id}/${doc!.id}/v1-00000000-0000-4000-8000-000000000001.pdf`,
        uploadedByUserId: adm01!.id,
        actingRoleContext: 'ADMIN',
      })
      .returning();

    // Tamper/DELETE/TRUNCATE on drive_document_versions blocked
    await expect(
      migratorClient.db
        .update(driveDocumentVersions)
        .set({ originalFilename: 'tampered.pdf' })
        .where(eq(driveDocumentVersions.id, ver!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      migratorClient.db
        .delete(driveDocumentVersions)
        .where(eq(driveDocumentVersions.id, ver!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
    await expect(
      appClient.db.execute(sql`TRUNCATE TABLE app.drive_document_versions`),
    ).rejects.toSatisfy((err) => pgCode(err) === '42501');

    // Cross-drive link rejected by composite FK
    await expect(
      appClient.db.insert(driveDocumentRoles).values({
        driveId: d1!.id,
        documentId: doc!.id,
        driveRoleId: r2Other!.id,
        linkedByUserId: adm01!.id,
      }),
    ).rejects.toSatisfy((err) => pgCode(err) === '23503');

    // Valid same-drive link succeeds
    await appClient.db.insert(driveDocumentRoles).values({
      driveId: d1!.id,
      documentId: doc!.id,
      driveRoleId: r1!.id,
      linkedByUserId: adm01!.id,
    });

    // Close role, verify bare reopen blocked, then verify authorized reopen WITH future cutoff + deadline_revision_no++ succeeds!
    await appClient.db
      .update(driveRoles)
      .set({ status: 'CLOSED', closedAt: new Date(), closedByUserId: adm01!.id, closeReason: 'Temporary pause' })
      .where(eq(driveRoles.id, r1!.id));

    await expect(
      appClient.db
        .update(driveRoles)
        .set({ status: 'PUBLISHED_OPEN' })
        .where(eq(driveRoles.id, r1!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');

    const [reopened] = await appClient.db
      .update(driveRoles)
      .set({
        status: 'PUBLISHED_OPEN',
        cutoffAt: cutoff2,
        deadlineRevisionNo: 2,
      })
      .where(eq(driveRoles.id, r1!.id))
      .returning();
    expect(reopened?.status).toBe('PUBLISHED_OPEN');
    expect(reopened?.deadlineRevisionNo).toBe(2);

    // Cancel role -> terminal (even with future cutoff + incremented deadline_revision_no!)
    await appClient.db
      .update(driveRoles)
      .set({
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledByUserId: adm01!.id,
        cancellationReason: 'Terminal cancellation test',
      })
      .where(eq(driveRoles.id, r1!.id));
    await expect(
      appClient.db
        .update(driveRoles)
        .set({
          status: 'PUBLISHED_OPEN',
          cutoffAt: new Date('2027-08-01T12:30:00.000Z'),
          deadlineRevisionNo: 3,
        })
        .where(eq(driveRoles.id, r1!.id)),
    ).rejects.toSatisfy((err) => pgCode(err) === '55000');
  });
});
