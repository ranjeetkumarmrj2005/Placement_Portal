import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeAppMode, type AppMode, type NodeEnv } from '@placemd/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { assertSafeLocalResetUrl, createDatabaseClient } from './index.js';
import { buildSyntheticPdfBuffer } from './synthetic-pdf.js';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  applications,
  applicationVersions,
  auditEvents,
  driveAssignments,
  driveDocumentRoles,
  driveDocuments,
  driveDocumentVersions,
  driveRoleDeadlineHistory,
  driveRoleRevisions,
  driveRoles,
  drives,
  externalIdentities,
  logicalNotifications,
  notificationBatches,
  placementSeasons,
  resumeLinkVersions,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  studentProfiles,
  userRoleAssignments,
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
  task51DrivesSeeded: string[];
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
      const coord02 = await loadUser('USR-C02');
      const s01 = await loadUser('USR-S01');
      const s02 = await loadUser('USR-S02');
      const s03 = await loadUser('USR-S03');
      const s04 = await loadUser('USR-S04');
      const s11 = await loadUser('USR-S11');
      const s11Mem = await loadMember(s11.id);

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

      // 9. Task 5.1 additive synthetic drives, historical season & inactive coordinator attribution
      const task51DrivesSeeded: string[] = [];

      // 9a. Archived historical season 2025-26
      await tx
        .insert(placementSeasons)
        .values({
          code: '2025-26',
          name: 'Academic Season 2025-26 (Historical Demo)',
          status: 'ARCHIVED',
          startsAt: new Date('2025-07-01T00:00:00.000Z'),
          endsAt: new Date('2026-06-30T23:59:59.000Z'),
        })
        .onConflictDoNothing({ target: placementSeasons.code });
      const [season25] = await tx
        .select()
        .from(placementSeasons)
        .where(eq(placementSeasons.code, '2025-26'));

      // 9b. Second active coordinator (USR-C03) for legacy VIEW_ONLY & unassigned cross-drive review
      await tx
        .insert(users)
        .values({
          canonicalCode: 'USR-C03',
          fullName: 'C03 Demo Coordinator',
          institutionalEmail: 'coord03@demo.invalid',
          isSyntheticDemo: true,
          status: 'ACTIVE',
        })
        .onConflictDoNothing({ target: users.canonicalCode });
      const c03 = await loadUser('USR-C03');
      await tx
        .insert(externalIdentities)
        .values({
          userId: c03.id,
          idpIssuer: 'https://demo-idp.invalid',
          idpSubject: 'sso-sub-c03',
          hostedDomain: 'demo.invalid',
          emailVerified: true,
          boundByUserId: adm01.id,
        })
        .onConflictDoNothing();
      await tx
        .insert(userRoleAssignments)
        .values({
          userId: c03.id,
          seasonId: season26.id,
          role: 'COORDINATOR',
          canCreateDrives: true,
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      // 9b-ii. Equal co-manager coordinator (USR-C04) sharing FULL_COORDINATOR access on Horizon Labs
      // (Preserves USR-C03's legacy VIEW_ONLY row untouched for negative authorization testing.)
      await tx
        .insert(users)
        .values({
          canonicalCode: 'USR-C04',
          fullName: 'C04 Demo Co-Coordinator',
          institutionalEmail: 'coord04@demo.invalid',
          isSyntheticDemo: true,
          status: 'ACTIVE',
        })
        .onConflictDoNothing({ target: users.canonicalCode });
      const c04 = await loadUser('USR-C04');
      await tx
        .insert(externalIdentities)
        .values({
          userId: c04.id,
          idpIssuer: 'https://demo-idp.invalid',
          idpSubject: 'sso-sub-c04',
          hostedDomain: 'demo.invalid',
          emailVerified: true,
          boundByUserId: adm01.id,
        })
        .onConflictDoNothing();
      await tx
        .insert(userRoleAssignments)
        .values({
          userId: c04.id,
          seasonId: season26.id,
          role: 'COORDINATOR',
          canCreateDrives: true,
          assignedByUserId: adm01.id,
        })
        .onConflictDoNothing();

      // 9c. Deactivated former coordinator (USR-C09HIST) preserving historical attribution
      await tx
        .insert(users)
        .values({
          canonicalCode: 'USR-C09HIST',
          fullName: 'C09 Former Coordinator',
          institutionalEmail: 'coord09-former@demo.invalid',
          isSyntheticDemo: true,
          status: 'DEACTIVATED',
        })
        .onConflictDoNothing({ target: users.canonicalCode });
      const c09 = await loadUser('USR-C09HIST');
      if (season25) {
        const existingC09Grant = await tx
          .select({ id: userRoleAssignments.id })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, c09.id),
              eq(userRoleAssignments.seasonId, season25.id),
              eq(userRoleAssignments.role, 'COORDINATOR'),
            ),
          )
          .limit(1);
        if (existingC09Grant.length === 0) {
          await tx.insert(userRoleAssignments).values({
            userId: c09.id,
            seasonId: season25.id,
            role: 'COORDINATOR',
            canCreateDrives: false,
            assignedByUserId: adm01.id,
            revokedAt: new Date('2026-07-01T00:00:00.000Z'),
          });
        }

        // Historical completed drive (Vertex Analytics — 2025-26)
        const insHistDrive = await tx
          .insert(drives)
          .values({
            driveCode: 'DRV-HIST-25-01',
            seasonId: season25.id,
            companyName: 'Vertex Analytics',
            driveTitle: '2025-26 Campus Hiring',
            companyWebsite: 'https://vertex-hist-demo.invalid',
            companyDescription: 'Completed synthetic drive retained from the 2025-26 placement cycle.',
            recruiterContactName: 'Historical Recruiter (Synthetic)',
            recruiterContactEmail: 'recruiter@vertex-hist-demo.invalid',
            timelineNotes: 'Completed campus interviews in January 2026.',
            allowMultipleRoles: false,
            status: 'PUBLISHED',
            createdByUserId: c09.id,
            createdAt: new Date('2026-01-05T08:00:00.000Z'),
            updatedAt: new Date('2026-01-28T12:00:00.000Z'),
          })
          .onConflictDoNothing({ target: drives.driveCode })
          .returning({ id: drives.id });
        const [histDrive] = await tx
          .select()
          .from(drives)
          .where(eq(drives.driveCode, 'DRV-HIST-25-01'));
        if (histDrive && insHistDrive.length > 0) {
          await tx.insert(driveAssignments).values({
            driveId: histDrive.id,
            userId: c09.id,
            scope: 'FULL_COORDINATOR',
            status: 'REVOKED',
            assignedByUserId: adm01.id,
            assignedAt: new Date('2026-01-05T08:05:00.000Z'),
            revokedAt: new Date('2026-07-01T00:00:00.000Z'),
          });
          const [histRole] = await tx
            .insert(driveRoles)
            .values({
              roleCode: 'ROLE-HIST-DA-01',
              driveId: histDrive.id,
              seasonId: season25.id,
              title: 'Data Analyst',
              description: 'Historical data analytics campus role from 2025-26.',
              locations: ['New Delhi'],
              workMode: 'ONSITE',
              jobType: 'FTE',
              ctcDisclosureStatus: 'DISCLOSED',
              annualCtcInr: '1125000.00',
              stipendDisclosureStatus: 'NOT_SET',
              monthlyStipendInr: null,
              eligibilitySummaryText: 'Recruiter-stated benchmark: B.Tech / M.Tech (historical record).',
              cutoffAt: new Date('2026-01-25T12:30:00.000Z'),
              deadlineRevisionNo: 1,
              status: 'CLOSED',
              publishedAt: new Date('2026-01-10T09:00:00.000Z'),
              closedAt: new Date('2026-01-25T12:30:00.000Z'),
              closeReason: 'Application window concluded after 2025-26 campus process.',
              closedByUserId: c09.id,
              createdAt: new Date('2026-01-05T08:10:00.000Z'),
              updatedAt: new Date('2026-01-25T12:30:00.000Z'),
            })
            .returning();
          if (histRole) {
            await tx.insert(driveRoleDeadlineHistory).values({
              driveRoleId: histRole.id,
              revisionNo: 1,
              previousCutoffAt: null,
              newCutoffAt: new Date('2026-01-25T12:30:00.000Z'),
              reason: 'Initial published deadline (2025-26 cycle).',
              changedByUserId: c09.id,
              actingRoleContext: 'COORDINATOR',
              changedAt: new Date('2026-01-10T09:00:00.000Z'),
            });
            await tx.insert(driveRoleRevisions).values([
              {
                driveRoleId: histRole.id,
                revisionNo: 1,
                changeType: 'PUBLISHED',
                changeReason: 'Published for 2025-26 season.',
                snapshotJson: { title: histRole.title, status: 'PUBLISHED_OPEN', jobType: 'FTE', annualCtcInr: '1125000.00' },
                changedByUserId: c09.id,
                actingRoleContext: 'COORDINATOR',
                changedAt: new Date('2026-01-10T09:00:00.000Z'),
              },
              {
                driveRoleId: histRole.id,
                revisionNo: 2,
                changeType: 'CLOSED',
                changeReason: 'Application window concluded after 2025-26 campus process.',
                snapshotJson: { title: histRole.title, status: 'CLOSED', jobType: 'FTE', annualCtcInr: '1125000.00' },
                changedByUserId: c09.id,
                actingRoleContext: 'COORDINATOR',
                changedAt: new Date('2026-01-25T12:30:00.000Z'),
              },
            ]);
          }
          await tx.insert(auditEvents).values([
            {
              seasonId: season25.id,
              actorUserId: c09.id,
              actingRoleContext: 'COORDINATOR',
              effectiveDriveId: histDrive.id,
              entityType: 'drive',
              entityId: histDrive.id,
              action: 'DRIVE_CREATED',
              reason: 'Created 2025-26 Vertex Analytics drive.',
              metadataRedacted: { drive_code: 'DRV-HIST-25-01' },
              occurredAt: new Date('2026-01-05T08:00:00.000Z'),
            },
            {
              seasonId: season25.id,
              actorUserId: c09.id,
              actingRoleContext: 'COORDINATOR',
              effectiveDriveId: histDrive.id,
              entityType: 'drive_role',
              entityId: histRole?.id ?? histDrive.id,
              action: 'DRIVE_ROLE_CLOSED',
              reason: 'Application window concluded after 2025-26 campus process.',
              metadataRedacted: { role_code: 'ROLE-HIST-DA-01' },
              occurredAt: new Date('2026-01-25T12:30:00.000Z'),
            },
          ]);
          task51DrivesSeeded.push('DRV-HIST-25-01');
        }
      }

      // 9d. Future-dated multi-role drive: Horizon Labs (DRV-REV-51-MULTI)
      // USR-C02 FULL_COORDINATOR, USR-C03 VIEW_ONLY, includes DISCLOSED FTE + INTERNSHIP_PLUS_PPO + CANCELLED role
      const insMultiDrive = await tx
        .insert(drives)
        .values({
          driveCode: 'DRV-REV-51-MULTI',
          seasonId: season26.id,
          companyName: 'Horizon Labs',
          driveTitle: '2026-27 Engineering & Research Track',
          companyWebsite: 'https://horizon-demo.invalid',
          companyDescription: 'Synthetic product engineering company used for multi-role drive review.',
          recruiterContactName: 'Priya Menon (Synthetic)',
          recruiterContactEmail: 'campus@horizon-demo.invalid',
          recruiterContactPhone: '+91-11-5550-0199',
          supportingRefUrl: 'https://horizon-demo.invalid/jd-packet',
          timelineNotes: 'Pre-placement talk planned for early March 2027; technical rounds mid-March.',
          joiningDetails: 'Summer 2027 onboarding (expected joining June/July 2027).',
          additionalInstructions: 'Students should keep their updated campus resume link ready before cutoff.',
          allowMultipleRoles: true,
          status: 'PUBLISHED',
          createdByUserId: coord02.id,
          createdAt: new Date('2026-12-18T08:00:00.000Z'),
          updatedAt: new Date('2026-12-20T11:00:00.000Z'),
        })
        .onConflictDoNothing({ target: drives.driveCode })
        .returning({ id: drives.id });
      const [multiDrive] = await tx
        .select()
        .from(drives)
        .where(eq(drives.driveCode, 'DRV-REV-51-MULTI'));
      if (multiDrive && insMultiDrive.length > 0) {
        await tx.insert(driveAssignments).values([
          {
            driveId: multiDrive.id,
            userId: coord02.id,
            scope: 'FULL_COORDINATOR',
            status: 'ACTIVE',
            assignedByUserId: adm01.id,
            assignedAt: new Date('2026-12-18T08:05:00.000Z'),
          },
          {
            driveId: multiDrive.id,
            userId: c03.id,
            scope: 'VIEW_ONLY',
            status: 'ACTIVE',
            assignedByUserId: adm01.id,
            assignedAt: new Date('2026-12-18T08:10:00.000Z'),
          },
        ]);

        const [sweRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: 'ROLE-REV-51-SWE',
            driveId: multiDrive.id,
            seasonId: season26.id,
            title: 'Software Engineer — Platform',
            description: 'Design and operate distributed backend services in a synthetic campus role.',
            locations: ['Bengaluru', 'Noida'],
            workMode: 'HYBRID',
            jobType: 'FTE',
            ctcDisclosureStatus: 'DISCLOSED',
            annualCtcInr: '1650000.00',
            fixedCtcInr: '1400000.00',
            variableCtcInr: '250000.00',
            stipendDisclosureStatus: 'NOT_SET',
            monthlyStipendInr: null,
            eligibilitySummaryText: 'Recruiter-stated criteria: B.Tech CSE/IT/ECE, CGPA >= 7.50, zero active backlogs.',
            displayCriteriaJson: {
              eligibleProgrammes: ['B_TECH'],
              eligibleBranches: ['CSE', 'IT', 'ECE'],
              eligibleBatches: ['2027'],
              tenthMin: null,
              twelfthMin: null,
              ugCgpaMin: { value: '7.50', scale: 'CGPA_10' },
              pgCgpaMin: null,
              backlogPolicy: 'NO_ACTIVE_BACKLOG',
              otherNotes: null,
            },
            tentativeProcessStepsJson: [
              { title: 'Online Coding Assessment', mode: 'Online', tentativeDate: 'Early March 2027', description: null },
              { title: 'Technical Interviews (2 rounds)', mode: 'Virtual', tentativeDate: 'Mid March 2027', description: null },
              { title: 'Hiring Manager Discussion', mode: 'On-campus', tentativeDate: null, description: null },
            ],
            cutoffAt: new Date('2027-03-15T12:30:00.000Z'),
            deadlineRevisionNo: 1,
            status: 'PUBLISHED_OPEN',
            publishedAt: new Date('2026-12-20T09:00:00.000Z'),
          })
          .returning();

        const [intRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: 'ROLE-REV-51-INT',
            driveId: multiDrive.id,
            seasonId: season26.id,
            title: 'Research Intern + PPO',
            description: 'Six-month applied systems internship with pre-placement offer review.',
            locations: ['Hyderabad'],
            workMode: 'ONSITE',
            jobType: 'INTERNSHIP_PLUS_PPO',
            ctcDisclosureStatus: 'UNDISCLOSED',
            annualCtcInr: null,
            stipendDisclosureStatus: 'DISCLOSED',
            monthlyStipendInr: '35000.00',
            internshipDurationMonths: 6,
            ppoDetails: 'PPO conversion offer decided after final internship review.',
            eligibilitySummaryText: 'Recruiter-stated criteria: B.Tech/M.Tech interested in applied systems.',
            tentativeProcessStepsJson: [
              { title: 'Resume Shortlisting', mode: 'Offline', tentativeDate: null, description: null },
              { title: 'Research Interview', mode: 'Virtual', tentativeDate: 'Late March 2027', description: null },
            ],
            cutoffAt: new Date('2027-03-20T12:30:00.000Z'),
            deadlineRevisionNo: 1,
            status: 'PUBLISHED_OPEN',
            publishedAt: new Date('2026-12-20T09:05:00.000Z'),
          })
          .returning();

        const [opsRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: 'ROLE-REV-51-OPS',
            driveId: multiDrive.id,
            seasonId: season26.id,
            title: 'Operations Analyst',
            description: 'Cancelled operations track retained to demonstrate selective role cancellation.',
            locations: ['Gurugram'],
            workMode: 'ONSITE',
            jobType: 'FTE',
            ctcDisclosureStatus: 'DISCLOSED',
            annualCtcInr: '950000.00',
            stipendDisclosureStatus: 'NOT_SET',
            monthlyStipendInr: null,
            eligibilitySummaryText: 'All eligible branches (role subsequently withdrawn by recruiter).',
            cutoffAt: new Date('2027-03-25T12:30:00.000Z'),
            deadlineRevisionNo: 1,
            status: 'CANCELLED',
            publishedAt: new Date('2026-12-18T09:00:00.000Z'),
            cancelledAt: new Date('2026-12-20T11:00:00.000Z'),
            cancelledByUserId: adm01.id,
            cancellationReason: 'Hiring freeze reported by recruiter for the operations track.',
          })
          .returning();

        for (const r of [sweRole, intRole, opsRole]) {
          if (!r) continue;
          await tx.insert(driveRoleDeadlineHistory).values({
            driveRoleId: r.id,
            revisionNo: 1,
            previousCutoffAt: null,
            newCutoffAt: r.cutoffAt!,
            reason: 'Initial published application deadline.',
            changedByUserId: coord02.id,
            actingRoleContext: 'COORDINATOR',
            changedAt: r.publishedAt!,
          });
          await tx.insert(driveRoleRevisions).values({
            driveRoleId: r.id,
            revisionNo: 1,
            changeType: 'PUBLISHED',
            changeReason: 'Published role for Task 5.1 local review.',
            snapshotJson: { title: r.title, status: 'PUBLISHED_OPEN', jobType: r.jobType },
            changedByUserId: coord02.id,
            actingRoleContext: 'COORDINATOR',
            changedAt: r.publishedAt!,
          });
        }
        if (opsRole) {
          await tx.insert(driveRoleRevisions).values({
            driveRoleId: opsRole.id,
            revisionNo: 2,
            changeType: 'CANCELLED',
            changeReason: opsRole.cancellationReason,
            snapshotJson: { title: opsRole.title, status: 'CANCELLED', jobType: opsRole.jobType },
            changedByUserId: adm01.id,
            actingRoleContext: 'ADMIN',
            changedAt: opsRole.cancelledAt!,
          });

          const [cancelBatch] = await tx
            .insert(notificationBatches)
            .values({
              driveRoleId: opsRole.id,
              batchType: 'DRIVE_CANCELLATION',
              recipientCount: 2,
              inAppCount: 2,
              emailCount: 2,
              previewTokenSha256: createHash('sha256').update('rev51-ops-cancel-batch').digest('hex'),
              confirmedByUserId: adm01.id,
              confirmedAt: opsRole.cancelledAt!,
              status: 'CONFIRMED_ENQUEUED',
              createdAt: opsRole.cancelledAt!,
            })
            .returning();
          if (cancelBatch) {
            const safeBody = 'A placement role (Horizon Labs — Operations Analyst) has been cancelled. Historical records remain preserved.';
            const payloadHash = createHash('sha256').update(safeBody).digest('hex');
            for (const uid of [s02.id, s03.id]) {
              for (const channel of ['IN_APP', 'EMAIL'] as const) {
                const idem = createHash('sha256')
                  .update(`${opsRole.id}:DRIVE_CANCELLATION:1:${uid}:${channel}`)
                  .digest('hex');
                await tx
                  .insert(logicalNotifications)
                  .values({
                    batchId: cancelBatch.id,
                    businessEventId: opsRole.id,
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
                    createdAt: opsRole.cancelledAt!,
                    updatedAt: opsRole.cancelledAt!,
                  })
                  .onConflictDoNothing({ target: logicalNotifications.idempotencyKey });
              }
            }
          }
        }
        await tx.insert(auditEvents).values({
          seasonId: season26.id,
          actorUserId: coord02.id,
          actingRoleContext: 'COORDINATOR',
          effectiveDriveId: multiDrive.id,
          entityType: 'drive',
          entityId: multiDrive.id,
          action: 'DRIVE_CREATED',
          reason: 'Synthetic multi-role drive seeded for Task 5.1 local review.',
          metadataRedacted: { drive_code: 'DRV-REV-51-MULTI', allow_multiple_roles: true },
          occurredAt: new Date('2026-12-18T08:00:00.000Z'),
        });
        task51DrivesSeeded.push('DRV-REV-51-MULTI');
      }

      // Ensure equal co-manager USR-C04 is assigned on Horizon Labs (strictly additive; leaves USR-C03 legacy VIEW_ONLY untouched)
      if (multiDrive) {
        const existingC04Assign = await tx
          .select({ id: driveAssignments.id })
          .from(driveAssignments)
          .where(
            and(
              eq(driveAssignments.driveId, multiDrive.id),
              eq(driveAssignments.userId, c04.id),
            ),
          )
          .limit(1);
        if (existingC04Assign.length === 0) {
          await tx.insert(driveAssignments).values({
            driveId: multiDrive.id,
            userId: c04.id,
            scope: 'FULL_COORDINATOR',
            status: 'ACTIVE',
            assignedByUserId: coord02.id,
            assignedAt: new Date('2026-12-21T08:00:00.000Z'),
          });
        }

        // Seed 2 synthetic PDF JD attachments on Horizon Labs (outside public web dirs)
        const storageRoot = path.resolve(
          process.env.DOCUMENT_STORAGE_ROOT ||
            path.resolve(path.dirname(__filename), '../../../local-storage/drive-documents'),
        );
        const existingDocs = await tx
          .select({ id: driveDocuments.id, title: driveDocuments.title })
          .from(driveDocuments)
          .where(eq(driveDocuments.driveId, multiDrive.id));

        const writeSeedPdf = async (
          driveId: string,
          docId: string,
          buf: Buffer,
        ): Promise<{ storageKey: string; sha256Hex: string }> => {
          const storageKey = `${driveId}/${docId}/v1-${randomUUID()}.pdf`;
          const target = path.resolve(storageRoot, storageKey);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, buf, { mode: 0o600 });
          const sha256Hex = createHash('sha256').update(buf).digest('hex');
          return { storageKey, sha256Hex };
        };

        if (!existingDocs.some((d) => d.title === 'Horizon Labs — Campus Hiring Packet')) {
          const pdf = buildSyntheticPdfBuffer(
            'Horizon Labs - Campus Hiring Packet (Synthetic)',
            [
              'Drive: 2026-27 Engineering and Research Track',
              'Applies to: All roles in this recruitment drive (Common JD)',
              'Role 1: Software Engineer - Platform (Rs 16.5 LPA CTC, Hybrid)',
              'Role 2: Research Intern + PPO (Rs 35,000/month stipend, 6 months)',
              'Note: Synthetic demonstration document only. No real student or recruiter data.',
            ],
          );
          const docId = randomUUID();
          const { storageKey, sha256Hex } = await writeSeedPdf(multiDrive.id, docId, pdf.buffer);
          await tx.insert(driveDocuments).values({
            id: docId,
            driveId: multiDrive.id,
            seasonId: season26.id,
            title: 'Horizon Labs — Campus Hiring Packet',
            description: 'Common drive-level JD packet visible to students and coordinators.',
            category: 'JD',
            visibility: 'STUDENT_VISIBLE',
            isDriveCommon: true,
            status: 'ACTIVE',
            activeVersionNo: 1,
            createdByUserId: coord02.id,
          });
          await tx.insert(driveDocumentVersions).values({
            documentId: docId,
            driveId: multiDrive.id,
            versionNo: 1,
            originalFilename: 'Horizon-Labs-Campus-Hiring-Packet.pdf',
            mimeType: 'application/pdf',
            byteSize: pdf.byteSize,
            sha256Hex,
            storageKey,
            changeReason: 'Initial synthetic common JD uploaded for local review.',
            uploadedByUserId: coord02.id,
            actingRoleContext: 'COORDINATOR',
          });
        }

        if (!existingDocs.some((d) => d.title === 'Internal Compensation Breakdown')) {
          const [sweExisting] = await tx
            .select({ id: driveRoles.id })
            .from(driveRoles)
            .where(
              and(
                eq(driveRoles.driveId, multiDrive.id),
                eq(driveRoles.roleCode, 'ROLE-REV-51-SWE'),
              ),
            );
          if (sweExisting) {
            const pdf = buildSyntheticPdfBuffer(
              'INTERNAL ONLY - Compensation Notes (Synthetic)',
              [
                'CONFIDENTIAL - ASSIGNED T&P STAFF AND ADMINISTRATORS ONLY',
                'Role: Software Engineer - Platform (Horizon Labs)',
                'Fixed CTC: Rs 14 LPA | Variable: Rs 2.5 LPA | Total: Rs 16.5 LPA',
                'Must return HTTP 403 to unassigned coordinators and self-participants.',
              ],
            );
            const docId = randomUUID();
            const { storageKey, sha256Hex } = await writeSeedPdf(multiDrive.id, docId, pdf.buffer);
            await tx.insert(driveDocuments).values({
              id: docId,
              driveId: multiDrive.id,
              seasonId: season26.id,
              title: 'Internal Compensation Breakdown',
              description: 'Confidential recruiter note restricted to assigned managers and admins.',
              category: 'COMPENSATION_SHEET',
              visibility: 'INTERNAL_ONLY',
              isDriveCommon: false,
              status: 'ACTIVE',
              activeVersionNo: 1,
              createdByUserId: coord02.id,
            });
            await tx.insert(driveDocumentVersions).values({
              documentId: docId,
              driveId: multiDrive.id,
              versionNo: 1,
              originalFilename: 'Horizon-Internal-Comp-Note.pdf',
              mimeType: 'application/pdf',
              byteSize: pdf.byteSize,
              sha256Hex,
              storageKey,
              changeReason: 'Internal compensation reference attached for authorized staff.',
              uploadedByUserId: coord02.id,
              actingRoleContext: 'COORDINATOR',
            });
            await tx.insert(driveDocumentRoles).values({
              driveId: multiDrive.id,
              documentId: docId,
              driveRoleId: sweExisting.id,
              linkedByUserId: coord02.id,
            });
          }
        }
      }

      // 9e. Undisclosed-CTC FTE drive: Solstice Systems (DRV-REV-51-UNDISC)
      const insUndiscDrive = await tx
        .insert(drives)
        .values({
          driveCode: 'DRV-REV-51-UNDISC',
          seasonId: season26.id,
          companyName: 'Solstice Systems',
          driveTitle: 'Systems Graduate Hiring',
          companyWebsite: 'https://solstice-demo.invalid',
          companyDescription: 'Embedded & systems role demonstrating undisclosed FTE CTC manual approval advisory.',
          recruiterContactName: 'Arjun Dev (Synthetic)',
          recruiterContactEmail: 'talent@solstice-demo.invalid',
          allowMultipleRoles: false,
          status: 'PUBLISHED',
          createdByUserId: coord02.id,
          createdAt: new Date('2026-12-19T08:00:00.000Z'),
          updatedAt: new Date('2026-12-20T10:00:00.000Z'),
        })
        .onConflictDoNothing({ target: drives.driveCode })
        .returning({ id: drives.id });
      const [undiscDrive] = await tx
        .select()
        .from(drives)
        .where(eq(drives.driveCode, 'DRV-REV-51-UNDISC'));
      if (undiscDrive && insUndiscDrive.length > 0) {
        await tx.insert(driveAssignments).values({
          driveId: undiscDrive.id,
          userId: coord02.id,
          scope: 'FULL_COORDINATOR',
          status: 'ACTIVE',
          assignedByUserId: adm01.id,
        });
        const [uRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: 'ROLE-REV-51-UFTE',
            driveId: undiscDrive.id,
            seasonId: season26.id,
            title: 'Associate Systems Engineer',
            description: 'Full-time embedded systems role with compensation finalized after interview stage.',
            locations: ['Pune'],
            workMode: 'ONSITE',
            jobType: 'FTE',
            ctcDisclosureStatus: 'UNDISCLOSED',
            annualCtcInr: null,
            stipendDisclosureStatus: 'NOT_SET',
            monthlyStipendInr: null,
            eligibilitySummaryText: 'Recruiter-stated criteria: B.Tech ECE/CSE. Manual eligibility review required because CTC is undisclosed.',
            cutoffAt: new Date('2027-04-05T12:30:00.000Z'),
            deadlineRevisionNo: 1,
            status: 'PUBLISHED_OPEN',
            publishedAt: new Date('2026-12-20T10:00:00.000Z'),
          })
          .returning();
        if (uRole) {
          await tx.insert(driveRoleDeadlineHistory).values({
            driveRoleId: uRole.id,
            revisionNo: 1,
            previousCutoffAt: null,
            newCutoffAt: uRole.cutoffAt!,
            reason: 'Initial published application deadline.',
            changedByUserId: coord02.id,
            actingRoleContext: 'COORDINATOR',
            changedAt: uRole.publishedAt!,
          });
          await tx.insert(driveRoleRevisions).values({
            driveRoleId: uRole.id,
            revisionNo: 1,
            changeType: 'PUBLISHED',
            changeReason: 'Published with undisclosed FTE CTC (manual eligibility approval acknowledged).',
            snapshotJson: { title: uRole.title, status: 'PUBLISHED_OPEN', jobType: 'FTE', ctcDisclosureStatus: 'UNDISCLOSED' },
            changedByUserId: coord02.id,
            actingRoleContext: 'COORDINATOR',
            changedAt: uRole.publishedAt!,
          });
        }
        task51DrivesSeeded.push('DRV-REV-51-UNDISC');
      }

      // 9f. Self-participating dual-role drive: Meridian Cloud (DRV-REV-51-SELF)
      // USR-S11 is assigned AND listed as a candidate on ROLE-REV-51-SELF1 -> peerDataHiddenForSelfConflict = true
      const insSelfDrive = await tx
        .insert(drives)
        .values({
          driveCode: 'DRV-REV-51-SELF',
          seasonId: season26.id,
          companyName: 'Meridian Cloud',
          driveTitle: 'Cloud Engineering Draft',
          companyWebsite: 'https://meridian-demo.invalid',
          companyDescription: 'Draft drive where dual-role coordinator S11 also participates as a candidate.',
          recruiterContactName: 'Confidential HR Contact (Synthetic)',
          recruiterContactEmail: 'confidential-hr@meridian-demo.invalid',
          recruiterContactPhone: '+91-11-5550-0144',
          allowMultipleRoles: true,
          status: 'DRAFT',
          createdByUserId: adm01.id,
          createdAt: new Date('2026-12-20T07:00:00.000Z'),
          updatedAt: new Date('2026-12-20T07:00:00.000Z'),
        })
        .onConflictDoNothing({ target: drives.driveCode })
        .returning({ id: drives.id });
      const [selfDrive] = await tx
        .select()
        .from(drives)
        .where(eq(drives.driveCode, 'DRV-REV-51-SELF'));
      if (selfDrive && insSelfDrive.length > 0) {
        await tx.insert(driveAssignments).values({
          driveId: selfDrive.id,
          userId: s11.id,
          scope: 'FULL_COORDINATOR',
          status: 'ACTIVE',
          assignedByUserId: adm01.id,
        });
        const [selfRole] = await tx
          .insert(driveRoles)
          .values({
            roleCode: 'ROLE-REV-51-SELF1',
            driveId: selfDrive.id,
            seasonId: season26.id,
            title: 'Cloud Infrastructure Engineer',
            description: 'Draft infrastructure engineering role demonstrating dual-role conflict protection.',
            locations: ['Bengaluru'],
            workMode: 'REMOTE',
            jobType: 'FTE',
            ctcDisclosureStatus: 'DISCLOSED',
            annualCtcInr: '1400000.00',
            stipendDisclosureStatus: 'NOT_SET',
            monthlyStipendInr: null,
            eligibilitySummaryText: 'Recruiter-stated criteria: B.Tech CSE/IT/ECE, CGPA >= 7.50.',
            cutoffAt: new Date('2027-04-10T12:30:00.000Z'),
            deadlineRevisionNo: 1,
            status: 'DRAFT',
          })
          .returning();
        if (selfRole) {
          await tx.insert(driveRoleRevisions).values({
            driveRoleId: selfRole.id,
            revisionNo: 1,
            changeType: 'CREATED',
            changeReason: 'Draft role seeded for dual-role conflict-of-interest review.',
            snapshotJson: { title: selfRole.title, status: 'DRAFT', jobType: 'FTE', annualCtcInr: '1400000.00' },
            changedByUserId: adm01.id,
            actingRoleContext: 'ADMIN',
            changedAt: new Date('2026-12-20T07:05:00.000Z'),
          });
          await tx
            .insert(rosterEntries)
            .values({
              seasonId: season26.id,
              driveRoleId: selfRole.id,
              seasonMembershipId: s11Mem.id,
              status: 'ELIGIBLE_APPROVED',
              sourceRegisterRev: 1,
            })
            .onConflictDoNothing();
        }
        task51DrivesSeeded.push('DRV-REV-51-SELF');
      }

      return {
        seasonCode: season26.code,
        offerCode,
        s01RosterSeeded,
        s01Sem4Seeded: sem4Inserted.length > 0,
        correctionsInserted,
        resumesSeeded,
        s01AppSnapshotSeeded,
        task51DrivesSeeded,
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
