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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appSchema,
  driveAssignmentScopeEnum,
  driveAssignmentStatusEnum,
  driveRoleStatusEnum,
  driveStatusEnum,
  jobTypeEnum,
  questionFieldTypeEnum,
  roundStatusEnum,
  roundTypeEnum,
  tzTimestamp,
} from './common.js';
import { placementSeasons, users } from './identity.js';

export const DEFAULT_EXPORT_ALLOWLIST = [
  'roll_number',
  'full_name',
  'institutional_email',
  'programme_branch',
  'cgpa_latest',
  'has_active_backlog',
  'submitted_resume_url',
] as const;

/**
 * Placement Drive shell — kept distinct from individual job roles (`drive_roles`)
 * even when a demonstration drive contains a single role.
 */
export const drives = appSchema.table(
  'drives',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveCode: text('drive_code').notNull(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    companyName: text('company_name').notNull(),
    recruiterContactName: text('recruiter_contact_name'),
    recruiterContactEmail: text('recruiter_contact_email'),
    recruiterContactPhone: text('recruiter_contact_phone'),
    // Configurable per drive under [DEMO DEFAULT Q05]
    allowMultipleRoles: boolean('allow_multiple_roles').notNull().default(true),
    status: driveStatusEnum('status').notNull().default('DRAFT'),
    cancellationReason: text('cancellation_reason'),
    cancelledByUserId: uuid('cancelled_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    cancelledAt: tzTimestamp('cancelled_at'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drives_code').on(t.driveCode),
    unique('uq_drives_season_id').on(t.seasonId, t.id),
    index('idx_drives_season_status').on(t.seasonId, t.status),
    check(
      'chk_drives_cancel_reason',
      sql`${t.status} <> 'CANCELLED' OR (${t.cancelledAt} IS NOT NULL AND char_length(btrim(coalesce(${t.cancellationReason}, ''))) > 0)`,
    ),
    check('chk_drives_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Explicit coordinator-to-drive assignment (WORKFLOWS.md §2.1 & Q13 demo default).
 */
export const driveAssignments = appSchema.table(
  'drive_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveId: uuid('drive_id')
      .notNull()
      .references(() => drives.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    scope: driveAssignmentScopeEnum('scope').notNull().default('FULL_COORDINATOR'),
    status: driveAssignmentStatusEnum('status').notNull().default('ACTIVE'),
    lockReason: text('lock_reason'),
    assignedByUserId: uuid('assigned_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    assignedAt: tzTimestamp('assigned_at').notNull().default(sql`clock_timestamp()`),
    revokedAt: tzTimestamp('revoked_at'),
  },
  (t) => [
    uniqueIndex('uq_drive_assignments_active')
      .on(t.driveId, t.userId)
      .where(sql`${t.revokedAt} IS NULL`),
    index('idx_drive_assignments_user').on(t.userId, t.status),
    check(
      'chk_drive_assignments_lock_reason',
      sql`${t.status} <> 'LOCKED_CONFLICT_OF_INTEREST' OR char_length(btrim(coalesce(${t.lockReason}, ''))) > 0`,
    ),
  ],
);

/**
 * Individual job role inside a Drive. Separate `annual_ctc_inr` and
 * `monthly_stipend_inr` columns prevent unit confusion. All cutoff checks compare
 * `clock_timestamp() < cutoff_at` directly on PostgreSQL `timestamptz`.
 */
export const driveRoles = appSchema.table(
  'drive_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roleCode: text('role_code').notNull(),
    driveId: uuid('drive_id').notNull(),
    seasonId: uuid('season_id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    locations: text('locations').array().notNull().default(sql`'{}'::text[]`),
    jobType: jobTypeEnum('job_type').notNull(),
    annualCtcInr: numeric('annual_ctc_inr', { precision: 14, scale: 2 }),
    monthlyStipendInr: numeric('monthly_stipend_inr', { precision: 12, scale: 2 }),
    eligibilitySummaryText: text('eligibility_summary_text').notNull().default(''),
    cutoffAt: tzTimestamp('cutoff_at'),
    status: driveRoleStatusEnum('status').notNull().default('DRAFT'),
    // Strict allowlist for recruiter exports (excludes sensitive PII by default — Q03 pending)
    exportFieldAllowlist: text('export_field_allowlist')
      .array()
      .notNull()
      .default(
        sql`ARRAY['roll_number','full_name','institutional_email','programme_branch','cgpa_latest','has_active_backlog','submitted_resume_url']::text[]`,
      ),
    activeRosterRevisionNo: integer('active_roster_revision_no').notNull().default(0),
    publishedAt: tzTimestamp('published_at'),
    closedAt: tzTimestamp('closed_at'),
    cancelledAt: tzTimestamp('cancelled_at'),
    cancellationReason: text('cancellation_reason'),
    cancelledByUserId: uuid('cancelled_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_roles_code').on(t.roleCode),
    unique('uq_drive_roles_season_id').on(t.seasonId, t.id),
    unique('uq_drive_roles_drive_id').on(t.driveId, t.id),
    foreignKey({
      name: 'fk_drive_roles_season_drive',
      columns: [t.seasonId, t.driveId],
      foreignColumns: [drives.seasonId, drives.id],
    }).onDelete('restrict'),
    index('idx_drive_roles_status_cutoff').on(t.status, t.cutoffAt),
    check(
      'chk_drive_roles_ctc_nonneg',
      sql`${t.annualCtcInr} IS NULL OR (${t.annualCtcInr} >= 0 AND ${t.annualCtcInr} <> 'NaN'::numeric)`,
    ),
    check(
      'chk_drive_roles_stipend_nonneg',
      sql`${t.monthlyStipendInr} IS NULL OR (${t.monthlyStipendInr} >= 0 AND ${t.monthlyStipendInr} <> 'NaN'::numeric)`,
    ),
    check(
      'chk_drive_roles_publish_complete',
      sql`${t.status} <> 'PUBLISHED_OPEN' OR (${t.cutoffAt} IS NOT NULL AND ${t.publishedAt} IS NOT NULL AND (${t.annualCtcInr} IS NOT NULL OR ${t.monthlyStipendInr} IS NOT NULL))`,
    ),
    check(
      'chk_drive_roles_closed_timestamp',
      sql`${t.status} <> 'CLOSED' OR ${t.closedAt} IS NOT NULL`,
    ),
    check(
      'chk_drive_roles_cancel_reason',
      sql`${t.status} <> 'CANCELLED' OR (${t.cancelledAt} IS NOT NULL AND char_length(btrim(coalesce(${t.cancellationReason}, ''))) > 0)`,
    ),
    check('chk_drive_roles_roster_rev_nonneg', sql`${t.activeRosterRevisionNo} >= 0`),
    check('chk_drive_roles_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Versioned company/role-specific application questions (preserves submitted schema).
 */
export const driveRoleQuestions = appSchema.table(
  'drive_role_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id')
      .notNull()
      .references(() => driveRoles.id, { onDelete: 'restrict' }),
    questionKey: text('question_key').notNull(),
    versionNumber: integer('version_number').notNull().default(1),
    label: text('label').notNull(),
    fieldType: questionFieldTypeEnum('field_type').notNull(),
    optionsJson: jsonb('options_json').$type<string[] | null>(),
    isRequired: boolean('is_required').notNull().default(false),
    displayOrder: integer('display_order').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_role_questions_key_ver').on(
      t.driveRoleId,
      t.questionKey,
      t.versionNumber,
    ),
    check('chk_drive_role_questions_ver_pos', sql`${t.versionNumber} >= 1`),
  ],
);

/**
 * Ordered recruitment rounds per DriveRole (supports Screening, Intermediate, Final).
 * At most one non-cancelled final round is allowed per role.
 */
export const recruitmentRounds = appSchema.table(
  'recruitment_rounds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id')
      .notNull()
      .references(() => driveRoles.id, { onDelete: 'restrict' }),
    roundCode: text('round_code').notNull(),
    orderIndex: integer('order_index').notNull(),
    title: text('title').notNull(),
    roundType: roundTypeEnum('round_type').notNull(),
    isFinal: boolean('is_final').notNull().default(false),
    venue: text('venue'),
    scheduledAt: tzTimestamp('scheduled_at'),
    responseCutoffAt: tzTimestamp('response_cutoff_at'),
    status: roundStatusEnum('status').notNull().default('CONFIGURED'),
    version: integer('version').notNull().default(1),
    publishedAt: tzTimestamp('published_at'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_recruitment_rounds_role_id').on(t.driveRoleId, t.id),
    unique('uq_recruitment_rounds_role_order').on(t.driveRoleId, t.orderIndex),
    unique('uq_recruitment_rounds_role_code').on(t.driveRoleId, t.roundCode),
    uniqueIndex('uq_recruitment_rounds_single_active_final')
      .on(t.driveRoleId)
      .where(sql`${t.isFinal} = true AND ${t.status} <> 'CANCELLED'`),
    check('chk_recruitment_rounds_order_pos', sql`${t.orderIndex} >= 1`),
    check('chk_recruitment_rounds_version_pos', sql`${t.version} >= 1`),
  ],
);
