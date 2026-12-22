import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appSchema,
  applicationStatusEnum,
  reconfirmationStatusEnum,
  tzTimestamp,
} from './common.js';
import { driveRoleRevisions, driveRoles, drives } from './drives.js';
import { rosterRevisions } from './eligibility.js';
import { placementSeasons, seasonMemberships } from './identity.js';

/**
 * Primary application header per (drive_role_id, season_membership_id).
 * Mutable lifecycle status only; submitted resume URLs, snapshot fields, and
 * answers live immutably in `application_versions` (Q16 demo default).
 */
export const applications = appSchema.table(
  'applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    driveId: uuid('drive_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    receiptCode: text('receipt_code').notNull(),
    status: applicationStatusEnum('status').notNull().default('DRAFT'),
    activeVersionNo: integer('active_version_no').notNull().default(0),
    postApplyEligibilityFlag: text('post_apply_eligibility_flag'),
    idempotencyKey: text('idempotency_key'),
    idempotencyPayloadSha256: text('idempotency_payload_sha256'),
    submittedAt: tzTimestamp('submitted_at'),
    lockedAt: tzTimestamp('locked_at'),
    cancelledAt: tzTimestamp('cancelled_at'),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_applications_role_member').on(t.driveRoleId, t.seasonMembershipId),
    unique('uq_applications_role_id').on(t.driveRoleId, t.id),
    unique('uq_applications_role_member_id').on(
      t.driveRoleId,
      t.seasonMembershipId,
      t.id,
    ),
    unique('uq_applications_receipt_code').on(t.receiptCode),
    unique('uq_applications_idempotency_key').on(t.idempotencyKey),
    foreignKey({
      name: 'fk_applications_season_drive',
      columns: [t.seasonId, t.driveId],
      foreignColumns: [drives.seasonId, drives.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_applications_drive_role',
      columns: [t.driveId, t.driveRoleId],
      foreignColumns: [driveRoles.driveId, driveRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_applications_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    index('idx_applications_role_status').on(t.driveRoleId, t.status),
    check('chk_applications_active_ver_nonneg', sql`${t.activeVersionNo} >= 0`),
    check('chk_applications_version_pos', sql`${t.version} >= 1`),
    check(
      'chk_applications_submitted_has_ver',
      sql`${t.status} = 'DRAFT' OR ${t.activeVersionNo} >= 1`,
    ),
    check(
      'chk_applications_idem_pair',
      sql`(${t.idempotencyKey} IS NULL) = (${t.idempotencyPayloadSha256} IS NULL)`,
    ),
  ],
);

/**
 * Immutable application submission & pre-deadline amendment versions (v1, v2...).
 * Composite FKs guarantee `application_id` and `roster_revision_id` belong to
 * the exact same `drive_role_id`. Protected by DB trigger `app.prevent_mutation()`.
 */
export const applicationVersions = appSchema.table(
  'application_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    rosterRevisionId: uuid('roster_revision_id').notNull(),
    submittedResumeUrl: text('submitted_resume_url').notNull(),
    snapshotRollNumber: text('snapshot_roll_number').notNull(),
    snapshotFullName: text('snapshot_full_name').notNull(),
    snapshotInstitutionalEmail: text('snapshot_institutional_email').notNull(),
    snapshotBranch: text('snapshot_branch').notNull(),
    snapshotCgpaLatest: numeric('snapshot_cgpa_latest', { precision: 4, scale: 2 }),
    snapshotHasActiveBacklog: boolean('snapshot_has_active_backlog'),
    answersJson: jsonb('answers_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    // Populated from post-lock SELECT clock_timestamp() (ARCHITECTURE.md §4.1)
    driveRoleRevisionId: uuid('drive_role_revision_id').references(
      () => driveRoleRevisions.id,
      { onDelete: 'restrict' },
    ),
    jdDocumentVersionIds: uuid('jd_document_version_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    submittedAt: tzTimestamp('submitted_at').notNull(),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_application_versions_app_ver').on(t.applicationId, t.versionNumber),
    foreignKey({
      name: 'fk_app_versions_role_app',
      columns: [t.driveRoleId, t.applicationId],
      foreignColumns: [applications.driveRoleId, applications.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_app_versions_role_roster',
      columns: [t.driveRoleId, t.rosterRevisionId],
      foreignColumns: [rosterRevisions.driveRoleId, rosterRevisions.id],
    }).onDelete('restrict'),
    check('chk_application_versions_ver_pos', sql`${t.versionNumber} >= 1`),
    check(
      'chk_application_versions_resume_https',
      sql`${t.submittedResumeUrl} ~ '^https://' AND char_length(${t.submittedResumeUrl}) <= 2048`,
    ),
    check(
      'chk_application_versions_cgpa_bounds',
      sql`${t.snapshotCgpaLatest} IS NULL OR (${t.snapshotCgpaLatest} <> 'NaN'::numeric AND ${t.snapshotCgpaLatest} BETWEEN 0.00 AND 10.00)`,
    ),
  ],
);

/**
 * Schema foundation for future mandatory applicant reconfirmation workflows
 * triggered by material JD/compensation/eligibility changes (Tasks 6.2 / 7.3).
 * Runtime reconfirmation flows are NOT implemented in Task 5.1.
 */
export const applicationReconfirmations = appSchema.table(
  'application_reconfirmations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    driveRoleRevisionId: uuid('drive_role_revision_id')
      .notNull()
      .references(() => driveRoleRevisions.id, { onDelete: 'restrict' }),
    status: reconfirmationStatusEnum('status').notNull().default('PENDING'),
    expiresAt: tzTimestamp('expires_at'),
    respondedAt: tzTimestamp('responded_at'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_app_reconfirm_app_rev').on(t.applicationId, t.driveRoleRevisionId),
    foreignKey({
      name: 'fk_app_reconfirm_role_app',
      columns: [t.driveRoleId, t.applicationId],
      foreignColumns: [applications.driveRoleId, applications.id],
    }).onDelete('restrict'),
    index('idx_app_reconfirm_status_exp').on(t.status, t.expiresAt),
  ],
);
