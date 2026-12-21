import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeAppMode, type AppMode, type NodeEnv } from '@placemd/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { assertSafeLocalResetUrl, createDatabaseClient } from './index.js';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  applications,
  applicationVersions,
  auditEvents,
  driveRoles,
  placementSeasons,
  resumeLinkVersions,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  studentProfiles,
  users,
  verifiedOffers,
  writebackRecords,
} from './schema/index.js';

const __filename = fileURLToPath(import.meta.url);

export interface LocalReviewFixtureOptions {
  connectionString: string;
  nodeEnv: NodeEnv;
  appMode: AppMode;
}

/**
 * Repeatable, strictly additive Task 4.3 synthetic fixture for `placemd_dev` manual review.
 * Kept OUTSIDE `seed.ts` so canonical 12-student / 14-user counts remain untouched.
 * NEVER deletes or resets existing rows; NEVER alters existing registration receipts.
 *
 * Ensures realistic manual inspection data across all implemented states:
 * - USR-S01 (26DEMO001): Verified offer (₹30,000/month + ₹12.5 LPA), earlier Sem 4 history
 *   alongside Sem 6 Latest Overall, 1 impacted Aster Labs roster role, and 1 correction
 *   request in `APPROVED_PENDING_REGISTER_SYNC` (ready for Confirm Official Register Update).
 * - USR-S02 (26DEMO002): 1 correction request in `SUBMITTED` (Sem 6 CGPA, ready for Admin Review).
 * - USR-S03 (26DEMO003): 1 historical correction in `RECONCILED_WITH_REGISTER` (matches existing tenth_score=91.00).
 * - USR-S04 (26DEMO004): 1 historical correction in `REJECTED`.
 */
export async function seedLocalReviewDemoFixtures(
  options: LocalReviewFixtureOptions,
): Promise<{
  seasonCode: string;
  offerCode: string;
  s01RosterSeeded: boolean;
  s01Sem4Seeded: boolean;
  correctionsInserted: string[];
  resumesSeeded: string[];
  s01AppSnapshotSeeded: boolean;
}> {
  assertSafeAppMode(options.nodeEnv, options.appMode);
  if (options.appMode !== 'demo') {
    throw new Error(
      `SECURITY_VIOLATION: Local review demo fixture is forbidden when APP_MODE=${options.appMode}.`,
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

      const loadUser = async (code: string) => {
        const [u] = await tx.select().from(users).where(eq(users.canonicalCode, code));
        if (!u) throw new Error(`${code} must be seeded first.`);
        return u;
      };
      const loadMember = async (userId: string) => {
        const [m] = await tx
          .select()
          .from(seasonMemberships)
          .where(
            and(
              eq(seasonMemberships.seasonId, season26.id),
              eq(seasonMemberships.userId, userId),
            ),
          )
          .for('update');
        if (!m) throw new Error(`Season membership missing for user ${userId}.`);
        return m;
      };

      const adm01 = await loadUser('USR-ADM01');
      const s01 = await loadUser('USR-S01');
      const s02 = await loadUser('USR-S02');
      const s03 = await loadUser('USR-S03');
      const s04 = await loadUser('USR-S04');

      const s01Mem = await loadMember(s01.id);
      const s02Mem = await loadMember(s02.id);
      const s03Mem = await loadMember(s03.id);
      const s04Mem = await loadMember(s04.id);

      const [s01Profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, s01Mem.id));
      const [s02Profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, s02Mem.id));
      const [s03Profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, s03Mem.id));
      const [s04Profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.seasonMembershipId, s04Mem.id));

      const clockRes = await tx.execute<{ effective_at: Date }>(
        sql`SELECT clock_timestamp() AS effective_at`,
      );
      const effectiveAt = new Date(clockRes.rows[0]?.effective_at ?? new Date());

      // 1. S01 verified offer (dual compensation: INR/month stipend + LPA CTC)
      const offerCode = 'OFR-DEV-S01-01';
      await tx
        .insert(verifiedOffers)
        .values({
          offerCode,
          seasonId: season26.id,
          seasonMembershipId: s01Mem.id,
          companyName: 'Aster Labs',
          jobType: 'INTERNSHIP_PLUS_FTE',
          isPrefinalPpo: false,
          offerOrigin: 'ON_CAMPUS_CURRENT_SEASON',
          annualCtcInr: '1250000.00',
          monthlyStipendInr: '30000.00',
          verificationStatus: 'RECONCILED_ACKNOWLEDGED',
          evidenceRef: 'EV-DEV-S01-01',
          verifiedByUserId: adm01.id,
          verifiedAt: new Date('2026-10-05T10:00:00.000Z'),
          writebackIdempotencyKey: 'WB-OFR-DEV-S01-01',
        })
        .onConflictDoNothing({ target: verifiedOffers.offerCode });

      // 2. S01 earlier Semester 4 history (keeps Sem 6 isLatest=true untouched)
      const sem4Inserted = await tx
        .insert(academicSemesterRecords)
        .values({
          seasonMembershipId: s01Mem.id,
          programmeType: 'B_TECH',
          semesterNumber: 4,
          cgpaValue: '7.80',
          registerRevision: 1,
          isLatest: false,
          verifiedByUserId: adm01.id,
          verifiedAt: new Date('2026-05-10T09:00:00.000Z'),
        })
        .onConflictDoNothing()
        .returning({ id: academicSemesterRecords.id });

      // 3. S01 impacted drive roster link (Aster Labs — ROLE-DEMO-SWE-01)
      let s01RosterSeeded = false;
      const [asterRole] = await tx
        .select()
        .from(driveRoles)
        .where(
          and(
            eq(driveRoles.seasonId, season26.id),
            eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'),
          ),
        );
      if (asterRole) {
        const insertedRoster = await tx
          .insert(rosterEntries)
          .values({
            seasonId: season26.id,
            driveRoleId: asterRole.id,
            seasonMembershipId: s01Mem.id,
            status: 'ELIGIBLE_APPROVED',
            sourceRegisterRev: s01Profile?.registerRevision ?? 1,
          })
          .onConflictDoNothing()
          .returning({ id: rosterEntries.id });
        s01RosterSeeded = insertedRoster.length > 0;
      }

      const correctionsInserted: string[] = [];

      // 4. S01 APPROVED_PENDING_REGISTER_SYNC (contact_number) — ready for Confirm Official Register Update
      const s01ExistingContact = await tx
        .select({ id: academicCorrectionRequests.id })
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonMembershipId, s01Mem.id),
            eq(academicCorrectionRequests.fieldName, 'contact_number'),
          ),
        )
        .limit(1);

      if (s01ExistingContact.length === 0) {
        const s01Rev = s01Profile?.registerRevision ?? 1;
        const s01ContactRev = s01Profile?.contactRevision ?? 0;
        const s01CorrId = 'a0000000-0000-4000-8000-000000000431';
        const wbKey = 'WB-CORR-DEV-S01-PHONE';

        await tx
          .insert(writebackRecords)
          .values({
            writebackIdempotencyKey: wbKey,
            seasonId: season26.id,
            seasonMembershipId: s01Mem.id,
            entityType: 'ACADEMIC_CORRECTION',
            entityId: s01CorrId,
            payloadDelta: {
              field_name: 'contact_number',
              semester_number: null,
              score_scale: null,
              proposed_value: '+919876540123',
              source_register_revision: s01Rev,
              source_contact_revision: s01ContactRev,
            },
            evidenceRef: 'STU-ID-2026-S01',
            verifiedByUserId: adm01.id,
            verifiedAt: effectiveAt,
            expectedRegisterRev: s01Rev,
            status: 'PENDING_WRITEBACK',
          })
          .onConflictDoNothing({ target: writebackRecords.writebackIdempotencyKey });

        const [wb] = await tx
          .select()
          .from(writebackRecords)
          .where(eq(writebackRecords.writebackIdempotencyKey, wbKey));

        await tx.insert(academicCorrectionRequests).values({
          id: s01CorrId,
          seasonId: season26.id,
          seasonMembershipId: s01Mem.id,
          requestedByUserId: s01.id,
          fieldName: 'contact_number',
          semesterNumber: null,
          scoreScale: null,
          sourceRegisterRevision: s01Rev,
          sourceContactRevision: s01ContactRev,
          currentValueSnapshot: s01Profile?.contactNumber ?? null,
          proposedValue: '+919876540123',
          reason: 'Primary mobile number changed; kindly update in official placement register.',
          evidenceRef: 'STU-ID-2026-S01',
          idempotencyKey: 'corr_dev_s01_phone_0001',
          payloadSha256: '1'.repeat(64),
          writebackId: wb!.id,
          status: 'APPROVED_PENDING_REGISTER_SYNC',
          reviewedByUserId: adm01.id,
          reviewReason:
            'Identity and updated contact number verified; queued for official register confirmation.',
          reviewedAt: effectiveAt,
          version: 2,
          createdAt: new Date('2026-12-19T10:15:00.000Z'),
          updatedAt: effectiveAt,
        });
        await tx.insert(auditEvents).values({
          seasonId: season26.id,
          actorUserId: adm01.id,
          actingRoleContext: 'ADMIN',
          targetStudentUserId: s01.id,
          entityType: 'academic_correction_request',
          entityId: s01CorrId,
          action: 'ACADEMIC_CORRECTION_APPROVED_PENDING_SYNC',
          reason: 'Synthetic local review fixture seeded for Task 4.3 manual inspection.',
          metadataRedacted: { field_name: 'contact_number', source_register_revision: s01Rev },
        });
        correctionsInserted.push('S01:contact_number:APPROVED_PENDING_REGISTER_SYNC');
      }

      // 5. S02 SUBMITTED (semester_cgpa Sem 6) — ready for Admin Review decision
      const s02ExistingSem6 = await tx
        .select({ id: academicCorrectionRequests.id })
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonMembershipId, s02Mem.id),
            eq(academicCorrectionRequests.fieldName, 'semester_cgpa'),
          ),
        )
        .limit(1);

      if (s02ExistingSem6.length === 0) {
        const s02Rev = s02Profile?.registerRevision ?? 1;
        const s02CorrId = 'a0000000-0000-4000-8000-000000000432';
        await tx.insert(academicCorrectionRequests).values({
          id: s02CorrId,
          seasonId: season26.id,
          seasonMembershipId: s02Mem.id,
          requestedByUserId: s02.id,
          fieldName: 'semester_cgpa',
          semesterNumber: 6,
          scoreScale: 'CGPA_10',
          sourceRegisterRevision: s02Rev,
          currentValueSnapshot: '8.40',
          proposedValue: '8.55',
          reason: 'Updated Semester 6 cumulative GPA published in revised examination notification.',
          evidenceRef: 'EXAM-2026-S06-204',
          idempotencyKey: 'corr_dev_s02_sem6_0001',
          payloadSha256: '2'.repeat(64),
          status: 'SUBMITTED',
          version: 1,
          createdAt: new Date('2026-12-19T11:00:00.000Z'),
          updatedAt: new Date('2026-12-19T11:00:00.000Z'),
        });
        await tx.insert(auditEvents).values({
          seasonId: season26.id,
          actorUserId: s02.id,
          actingRoleContext: 'STUDENT',
          targetStudentUserId: s02.id,
          entityType: 'academic_correction_request',
          entityId: s02CorrId,
          action: 'ACADEMIC_CORRECTION_REQUESTED',
          metadataRedacted: {
            field_name: 'semester_cgpa',
            semester_number: 6,
            source_register_revision: s02Rev,
            has_evidence_ref: true,
          },
        });
        correctionsInserted.push('S02:semester_cgpa:SUBMITTED');
      }

      // 6. S03 RECONCILED_WITH_REGISTER (matches existing tenth_score=91.00; zero profile mutation)
      const s03Existing = await tx
        .select({ id: academicCorrectionRequests.id })
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonMembershipId, s03Mem.id),
            eq(academicCorrectionRequests.fieldName, 'tenth_score'),
          ),
        )
        .limit(1);

      if (s03Existing.length === 0) {
        const s03Rev = s03Profile?.registerRevision ?? 1;
        const s03CorrId = 'a0000000-0000-4000-8000-000000000433';
        const wbKey = 'WB-CORR-DEV-S03-10TH';
        const ackAt = new Date('2026-12-18T14:30:00.000Z');

        await tx
          .insert(writebackRecords)
          .values({
            writebackIdempotencyKey: wbKey,
            seasonId: season26.id,
            seasonMembershipId: s03Mem.id,
            entityType: 'ACADEMIC_CORRECTION',
            entityId: s03CorrId,
            payloadDelta: {
              field_name: 'tenth_score',
              semester_number: null,
              score_scale: 'PERCENTAGE',
              proposed_value: '91.00',
              source_register_revision: Math.max(0, s03Rev - 1),
            },
            evidenceRef: 'BOARD-2020-S03',
            verifiedByUserId: adm01.id,
            verifiedAt: new Date('2026-12-18T12:00:00.000Z'),
            expectedRegisterRev: Math.max(0, s03Rev - 1),
            status: 'RECONCILED_ACKNOWLEDGED',
            ackId: 'REG-CONF-DEV-003',
            acknowledgedRegisterRev: s03Rev,
            acknowledgedAt: ackAt,
          })
          .onConflictDoNothing({ target: writebackRecords.writebackIdempotencyKey });

        const [wb] = await tx
          .select()
          .from(writebackRecords)
          .where(eq(writebackRecords.writebackIdempotencyKey, wbKey));

        await tx.insert(academicCorrectionRequests).values({
          id: s03CorrId,
          seasonId: season26.id,
          seasonMembershipId: s03Mem.id,
          requestedByUserId: s03.id,
          fieldName: 'tenth_score',
          semesterNumber: null,
          scoreScale: 'PERCENTAGE',
          sourceRegisterRevision: Math.max(0, s03Rev - 1),
          currentValueSnapshot: '90.00',
          proposedValue: '91.00',
          reason: 'Corrected rounding error on Class 10th percentage against board marksheet.',
          evidenceRef: 'BOARD-2020-S03',
          idempotencyKey: 'corr_dev_s03_10th_0001',
          payloadSha256: '3'.repeat(64),
          writebackId: wb!.id,
          status: 'RECONCILED_WITH_REGISTER',
          reviewedByUserId: adm01.id,
          reviewReason: 'Confirmed 91.00% against official board certificate copy.',
          reviewedAt: new Date('2026-12-18T12:00:00.000Z'),
          registerRevisionAcked: s03Rev,
          version: 3,
          createdAt: new Date('2026-12-18T09:00:00.000Z'),
          updatedAt: ackAt,
        });
        correctionsInserted.push('S03:tenth_score:RECONCILED_WITH_REGISTER');
      }

      // 7. S04 REJECTED (historical review example)
      const s04Existing = await tx
        .select({ id: academicCorrectionRequests.id })
        .from(academicCorrectionRequests)
        .where(
          and(
            eq(academicCorrectionRequests.seasonMembershipId, s04Mem.id),
            eq(academicCorrectionRequests.fieldName, 'semester_cgpa'),
          ),
        )
        .limit(1);

      if (s04Existing.length === 0) {
        const s04Rev = s04Profile?.registerRevision ?? 1;
        const s04CorrId = 'a0000000-0000-4000-8000-000000000434';
        await tx.insert(academicCorrectionRequests).values({
          id: s04CorrId,
          seasonId: season26.id,
          seasonMembershipId: s04Mem.id,
          requestedByUserId: s04.id,
          fieldName: 'semester_cgpa',
          semesterNumber: 6,
          scoreScale: 'CGPA_10',
          sourceRegisterRevision: s04Rev,
          currentValueSnapshot: '7.90',
          proposedValue: '8.50',
          reason: 'Requesting revision based on provisional internal assessment sheet.',
          evidenceRef: 'PROV-NOTE-S04',
          idempotencyKey: 'corr_dev_s04_sem6_0001',
          payloadSha256: '4'.repeat(64),
          status: 'REJECTED',
          reviewedByUserId: adm01.id,
          reviewReason:
            'Official revised examination marksheet is required; provisional internal sheets cannot update verified CGPA.',
          reviewedAt: new Date('2026-12-18T16:00:00.000Z'),
          version: 2,
          createdAt: new Date('2026-12-18T13:00:00.000Z'),
          updatedAt: new Date('2026-12-18T16:00:00.000Z'),
        });
        correctionsInserted.push('S04:semester_cgpa:REJECTED');
      }

      // 8. Task 4.4 anonymized resume-link fixtures (strictly additive — never overwrites user edits)
      const resumesSeeded: string[] = [];

      const s01ResumeVers = await tx
        .select({
          id: resumeLinkVersions.id,
          versionNumber: resumeLinkVersions.versionNumber,
          resumeUrl: resumeLinkVersions.resumeUrl,
          changeSource: resumeLinkVersions.changeSource,
        })
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, s01Mem.id));
      let s01SnapshotFallbackUrl = 'https://drive.google.com/file/d/DEMO_S01_RESUME_V1/view';
      const s01V1Existing = s01ResumeVers.find((r) => r.versionNumber === 1 && r.resumeUrl);
      if (s01V1Existing?.resumeUrl) {
        s01SnapshotFallbackUrl = s01V1Existing.resumeUrl;
      }
      if (!s01Mem.currentResumeUrl && s01ResumeVers.length === 0) {
        const s01V1Url = 'https://drive.google.com/file/d/DEMO_S01_RESUME_V1/view';
        const s01V2Url = 'https://drive.google.com/file/d/DEMO_S01_RESUME_V2/view';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s01Mem.id,
          versionNumber: 1,
          resumeUrl: s01V1Url,
          linkType: 'GOOGLE_DRIVE_FILE',
          displayLabel: 'Core SWE Resume v1',
          changeSource: 'SEED_BACKFILL',
          changedByUserId: s01.id,
          createdAt: effectiveAt,
        });
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s01Mem.id,
          versionNumber: 2,
          resumeUrl: s01V2Url,
          linkType: 'GOOGLE_DRIVE_FILE',
          displayLabel: 'Updated Campus Resume v2',
          changeSource: 'PROFILE_UPDATE',
          changedByUserId: s01.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s01V2Url,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s01Mem.id));
        resumesSeeded.push('S01:v1+v2:GOOGLE_DRIVE_FILE');
      } else if (
        s01Mem.currentResumeUrl === 'https://demo.invalid/resumes/s01-a.pdf' &&
        s01ResumeVers.length === 1 &&
        s01ResumeVers[0]?.versionNumber === 1 &&
        s01ResumeVers[0]?.resumeUrl === 'https://demo.invalid/resumes/s01-a.pdf' &&
        s01ResumeVers[0]?.changeSource === 'SEED_BACKFILL'
      ) {
        const s01V2Url = 'https://drive.google.com/file/d/DEMO_S01_RESUME_V2/view';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s01Mem.id,
          versionNumber: 2,
          resumeUrl: s01V2Url,
          linkType: 'GOOGLE_DRIVE_FILE',
          displayLabel: 'Updated Campus Resume v2',
          changeSource: 'PROFILE_UPDATE',
          changedByUserId: s01.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s01V2Url,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s01Mem.id));
        resumesSeeded.push('S01:v2:GOOGLE_DRIVE_FILE');
      }

      // Seed 1 finalized roster revision + 1 frozen application snapshot (capturing DEMO_S01_RESUME_V1)
      let s01AppSnapshotSeeded = false;
      if (asterRole) {
        await tx
          .insert(rosterRevisions)
          .values({
            seasonId: season26.id,
            driveRoleId: asterRole.id,
            revisionNo: 1,
            sourceRevision: 'DEV-DEMO-REV-01',
            sourcePreparedAt: new Date('2026-10-02T09:00:00.000Z'),
            normalizedSetHash: createHash('sha256').update('dev-demo-aster-rev-1').digest('hex'),
            approvedCount: 1,
            addedCount: 1,
            isFinalized: false,
            approvedByUserId: adm01.id,
          })
          .onConflictDoNothing();

        const [rev1] = await tx
          .select()
          .from(rosterRevisions)
          .where(and(eq(rosterRevisions.driveRoleId, asterRole.id), eq(rosterRevisions.revisionNo, 1)));

        if (rev1 && !rev1.isFinalized) {
          await tx
            .insert(rosterRevisionMembers)
            .values({
              rosterRevisionId: rev1.id,
              seasonId: season26.id,
              driveRoleId: asterRole.id,
              seasonMembershipId: s01Mem.id,
              rollNumberSnapshot: s01Mem.rollNumber,
            })
            .onConflictDoNothing();
          await tx
            .update(rosterRevisions)
            .set({ isFinalized: true })
            .where(eq(rosterRevisions.id, rev1.id));
        }

        const existingApp = await tx
          .select({ id: applications.id })
          .from(applications)
          .where(
            and(
              eq(applications.driveRoleId, asterRole.id),
              eq(applications.seasonMembershipId, s01Mem.id),
            ),
          )
          .limit(1);

        if (rev1 && existingApp.length === 0) {
          const [appRow] = await tx
            .insert(applications)
            .values({
              seasonId: season26.id,
              driveId: asterRole.driveId,
              driveRoleId: asterRole.id,
              seasonMembershipId: s01Mem.id,
              receiptCode: 'APP-DEV-S01-01',
              status: 'SUBMITTED',
              activeVersionNo: 1,
              submittedAt: new Date('2026-10-03T10:00:00.000Z'),
            })
            .returning();

          if (appRow) {
            await tx.insert(applicationVersions).values({
              applicationId: appRow.id,
              driveRoleId: asterRole.id,
              versionNumber: 1,
              rosterRevisionId: rev1.id,
              submittedResumeUrl: s01SnapshotFallbackUrl,
              snapshotRollNumber: s01Mem.rollNumber,
              snapshotFullName: s01.fullName,
              snapshotInstitutionalEmail: s01.institutionalEmail,
              snapshotBranch: s01Mem.programmeBranch,
              snapshotCgpaLatest: '8.62',
              snapshotHasActiveBacklog: false,
              submittedAt: effectiveAt,
            });
            s01AppSnapshotSeeded = true;
          }
        }
      }

      // S02 keeps its existing backfilled Direct PDF link untouched.
      // USR-S15VF / USR-S13MT already have empty resume links for Empty State manual review!

      const s03ResumeVers = await tx
        .select({
          id: resumeLinkVersions.id,
          versionNumber: resumeLinkVersions.versionNumber,
          resumeUrl: resumeLinkVersions.resumeUrl,
          changeSource: resumeLinkVersions.changeSource,
        })
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, s03Mem.id));
      if (!s03Mem.currentResumeUrl && s03ResumeVers.length === 0) {
        const s03DocUrl = 'https://docs.google.com/document/d/DEMO_S03_RESUME_DOC/edit';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s03Mem.id,
          versionNumber: 1,
          resumeUrl: s03DocUrl,
          linkType: 'GOOGLE_DOCS',
          displayLabel: 'Editable Resume Draft',
          changeSource: 'SEED_BACKFILL',
          changedByUserId: s03.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s03DocUrl,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s03Mem.id));
        resumesSeeded.push('S03:v1:GOOGLE_DOCS');
      } else if (
        s03Mem.currentResumeUrl === 'https://demo.invalid/resumes/s03-a.pdf' &&
        s03ResumeVers.length === 1 &&
        s03ResumeVers[0]?.versionNumber === 1 &&
        s03ResumeVers[0]?.resumeUrl === 'https://demo.invalid/resumes/s03-a.pdf' &&
        s03ResumeVers[0]?.changeSource === 'SEED_BACKFILL'
      ) {
        const s03DocUrl = 'https://docs.google.com/document/d/DEMO_S03_RESUME_DOC/edit';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s03Mem.id,
          versionNumber: 2,
          resumeUrl: s03DocUrl,
          linkType: 'GOOGLE_DOCS',
          displayLabel: 'Editable Resume Draft',
          changeSource: 'PROFILE_UPDATE',
          changedByUserId: s03.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s03DocUrl,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s03Mem.id));
        resumesSeeded.push('S03:v2:GOOGLE_DOCS');
      }

      const s04ResumeVers = await tx
        .select({
          id: resumeLinkVersions.id,
          versionNumber: resumeLinkVersions.versionNumber,
          resumeUrl: resumeLinkVersions.resumeUrl,
          changeSource: resumeLinkVersions.changeSource,
        })
        .from(resumeLinkVersions)
        .where(eq(resumeLinkVersions.seasonMembershipId, s04Mem.id));
      if (!s04Mem.currentResumeUrl && s04ResumeVers.length === 0) {
        const s04FolderUrl = 'https://drive.google.com/drive/folders/DEMO_S04_RESUME_FOLDER';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s04Mem.id,
          versionNumber: 1,
          resumeUrl: s04FolderUrl,
          linkType: 'GOOGLE_DRIVE_FOLDER',
          displayLabel: 'Portfolio & Resume Folder',
          changeSource: 'SEED_BACKFILL',
          changedByUserId: s04.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s04FolderUrl,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s04Mem.id));
        resumesSeeded.push('S04:v1:GOOGLE_DRIVE_FOLDER');
      } else if (
        s04Mem.currentResumeUrl === 'https://demo.invalid/resumes/s04-a.pdf' &&
        s04ResumeVers.length === 1 &&
        s04ResumeVers[0]?.versionNumber === 1 &&
        s04ResumeVers[0]?.resumeUrl === 'https://demo.invalid/resumes/s04-a.pdf' &&
        s04ResumeVers[0]?.changeSource === 'SEED_BACKFILL'
      ) {
        const s04FolderUrl = 'https://drive.google.com/drive/folders/DEMO_S04_RESUME_FOLDER';
        await tx.insert(resumeLinkVersions).values({
          seasonId: season26.id,
          seasonMembershipId: s04Mem.id,
          versionNumber: 2,
          resumeUrl: s04FolderUrl,
          linkType: 'GOOGLE_DRIVE_FOLDER',
          displayLabel: 'Portfolio & Resume Folder',
          changeSource: 'PROFILE_UPDATE',
          changedByUserId: s04.id,
          createdAt: effectiveAt,
        });
        await tx
          .update(seasonMemberships)
          .set({
            currentResumeUrl: s04FolderUrl,
            version: sql`${seasonMemberships.version} + 1`,
            updatedAt: effectiveAt,
          })
          .where(eq(seasonMemberships.id, s04Mem.id));
        resumesSeeded.push('S04:v2:GOOGLE_DRIVE_FOLDER');
      }

      return {
        seasonCode: season26.code,
        offerCode,
        s01RosterSeeded,
        s01Sem4Seeded: sem4Inserted.length > 0,
        correctionsInserted,
        resumesSeeded,
        s01AppSnapshotSeeded,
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
  const result = await seedLocalReviewDemoFixtures({ connectionString, nodeEnv, appMode });
  process.stdout.write(
    `[placemd/db] Local review demo fixture ready: ${JSON.stringify(result)}\n`,
  );
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectEntry) {
  main().catch((err) => {
    console.error('[placemd/db] Local review fixture failed:', err);
    process.exit(1);
  });
}
