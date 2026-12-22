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
  actingRoleContextEnum,
  appSchema,
  compensationDisclosureStatusEnum,
  driveAssignmentScopeEnum,
  driveAssignmentStatusEnum,
  driveDocumentCategoryEnum,
  driveDocumentStatusEnum,
  driveDocumentVisibilityEnum,
  driveRoleStatusEnum,
  driveStatusEnum,
  jobTypeEnum,
  questionFieldTypeEnum,
  roundStatusEnum,
  roundTypeEnum,
  tzTimestamp,
  workModeEnum,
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
    driveTitle: text('drive_title'),
    companyWebsite: text('company_website'),
    companyDescription: text('company_description'),
    // Confidential internal-only recruiter contacts (never returned to students or unassigned read-only coordinators)
    recruiterContactName: text('recruiter_contact_name'),
    recruiterContactEmail: text('recruiter_contact_email'),
    recruiterContactPhone: text('recruiter_contact_phone'),
    supportingRefUrl: text('supporting_ref_url'),
    timelineNotes: text('timeline_notes'),
    joiningDetails: text('joining_details'),
    additionalInstructions: text('additional_instructions'),
    // Configurable per drive under [DEMO DEFAULT Q05]
    allowMultipleRoles: boolean('allow_multiple_roles').notNull().default(true),
    status: driveStatusEnum('status').notNull().default('DRAFT'),
    idempotencyKey: text('idempotency_key'),
    idempotencyPayloadSha256: text('idempotency_payload_sha256'),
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
    unique('uq_drives_idempotency_key').on(t.idempotencyKey),
    index('idx_drives_season_status').on(t.seasonId, t.status),
    check(
      'chk_drives_cancel_reason',
      sql`${t.status} <> 'CANCELLED' OR (${t.cancelledAt} IS NOT NULL AND char_length(btrim(coalesce(${t.cancellationReason}, ''))) > 0)`,
    ),
    check(
      'chk_drives_website_https',
      sql`${t.companyWebsite} IS NULL OR (${t.companyWebsite} ~ '^https://' AND char_length(${t.companyWebsite}) <= 2048)`,
    ),
    check(
      'chk_drives_supporting_ref_https',
      sql`${t.supportingRefUrl} IS NULL OR (${t.supportingRefUrl} ~ '^https://' AND char_length(${t.supportingRefUrl}) <= 2048)`,
    ),
    check(
      'chk_drives_idem_pair',
      sql`(${t.idempotencyKey} IS NULL) = (${t.idempotencyPayloadSha256} IS NULL)`,
    ),
    check(
      'chk_drives_idem_hash_len',
      sql`${t.idempotencyPayloadSha256} IS NULL OR char_length(${t.idempotencyPayloadSha256}) = 64`,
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
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    revokeReason: text('revoke_reason'),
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
    workMode: workModeEnum('work_mode'),
    jobType: jobTypeEnum('job_type').notNull(),
    ctcDisclosureStatus: compensationDisclosureStatusEnum('ctc_disclosure_status')
      .notNull()
      .default('NOT_SET'),
    annualCtcInr: numeric('annual_ctc_inr', { precision: 14, scale: 2 }),
    stipendDisclosureStatus: compensationDisclosureStatusEnum(
      'stipend_disclosure_status',
    )
      .notNull()
      .default('NOT_SET'),
    monthlyStipendInr: numeric('monthly_stipend_inr', { precision: 12, scale: 2 }),
    fixedCtcInr: numeric('fixed_ctc_inr', { precision: 14, scale: 2 }),
    variableCtcInr: numeric('variable_ctc_inr', { precision: 14, scale: 2 }),
    bonusNotes: text('bonus_notes'),
    internshipDurationMonths: integer('internship_duration_months'),
    ppoDetails: text('ppo_details'),
    eligibilitySummaryText: text('eligibility_summary_text').notNull().default(''),
    // Strictly informational recruiter-stated criteria (NEVER evaluated by portal / PlaceD owns rules)
    displayCriteriaJson: jsonb('display_criteria_json').$type<Record<
      string,
      unknown
    > | null>(),
    applicationInstructions: text('application_instructions'),
    // Informational tentative process steps for Task 5.1 (formal execution rounds live in Task 7.1)
    tentativeProcessStepsJson: jsonb('tentative_process_steps_json')
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    cutoffAt: tzTimestamp('cutoff_at'),
    deadlineRevisionNo: integer('deadline_revision_no').notNull().default(1),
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
    closeReason: text('close_reason'),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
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
      'chk_drive_roles_fixed_var_nonneg',
      sql`(${t.fixedCtcInr} IS NULL OR (${t.fixedCtcInr} >= 0 AND ${t.fixedCtcInr} <> 'NaN'::numeric)) AND (${t.variableCtcInr} IS NULL OR (${t.variableCtcInr} >= 0 AND ${t.variableCtcInr} <> 'NaN'::numeric))`,
    ),
    check(
      'chk_drive_roles_intern_months',
      sql`${t.internshipDurationMonths} IS NULL OR (${t.internshipDurationMonths} BETWEEN 1 AND 24)`,
    ),
    check(
      'chk_drive_roles_ctc_disclosure_pair',
      sql`(${t.ctcDisclosureStatus} = 'DISCLOSED') = (${t.annualCtcInr} IS NOT NULL)`,
    ),
    check(
      'chk_drive_roles_stipend_disclosure_pair',
      sql`(${t.stipendDisclosureStatus} = 'DISCLOSED') = (${t.monthlyStipendInr} IS NOT NULL)`,
    ),
    check(
      'chk_drive_roles_publish_complete',
      sql`${t.status} <> 'PUBLISHED_OPEN' OR (
        ${t.cutoffAt} IS NOT NULL
        AND ${t.publishedAt} IS NOT NULL
        AND char_length(btrim(${t.description})) > 0
        AND cardinality(${t.locations}) >= 1
        AND (
          (${t.jobType} = 'INTERNSHIP' AND ${t.stipendDisclosureStatus} = 'DISCLOSED' AND ${t.monthlyStipendInr} IS NOT NULL)
          OR (${t.jobType} = 'INTERNSHIP_PLUS_PPO' AND ${t.stipendDisclosureStatus} = 'DISCLOSED' AND ${t.monthlyStipendInr} IS NOT NULL)
          OR (${t.jobType} = 'INTERNSHIP_PLUS_FTE' AND ${t.ctcDisclosureStatus} = 'DISCLOSED' AND ${t.annualCtcInr} IS NOT NULL)
          OR (${t.jobType} = 'FTE' AND (
            (${t.ctcDisclosureStatus} = 'DISCLOSED' AND ${t.annualCtcInr} IS NOT NULL)
            OR (${t.ctcDisclosureStatus} = 'UNDISCLOSED' AND ${t.annualCtcInr} IS NULL)
          ))
        )
      )`,
    ),
    check(
      'chk_drive_roles_closed_timestamp',
      sql`${t.status} <> 'CLOSED' OR (${t.closedAt} IS NOT NULL AND (${t.closedByUserId} IS NULL OR char_length(btrim(coalesce(${t.closeReason}, ''))) > 0))`,
    ),
    check(
      'chk_drive_roles_cancel_reason',
      sql`${t.status} <> 'CANCELLED' OR (${t.cancelledAt} IS NOT NULL AND char_length(btrim(coalesce(${t.cancellationReason}, ''))) > 0)`,
    ),
    check('chk_drive_roles_deadline_rev_pos', sql`${t.deadlineRevisionNo} >= 1`),
    check('chk_drive_roles_roster_rev_nonneg', sql`${t.activeRosterRevisionNo} >= 0`),
    check('chk_drive_roles_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Append-only deadline change history per DriveRole (Task 5.1).
 * Enables reminder invalidation (Tasks 5.4 / 7.3) and preserved actor attribution
 * even if a coordinator account is later deactivated (`ON DELETE RESTRICT`).
 */
export const driveRoleDeadlineHistory = appSchema.table(
  'drive_role_deadline_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id')
      .notNull()
      .references(() => driveRoles.id, { onDelete: 'restrict' }),
    revisionNo: integer('revision_no').notNull(),
    previousCutoffAt: tzTimestamp('previous_cutoff_at'),
    newCutoffAt: tzTimestamp('new_cutoff_at').notNull(),
    reason: text('reason').notNull(),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingRoleContext: actingRoleContextEnum('acting_role_context').notNull(),
    changedAt: tzTimestamp('changed_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_role_deadline_history_rev').on(t.driveRoleId, t.revisionNo),
    index('idx_drive_role_deadline_history_role_time').on(t.driveRoleId, t.changedAt),
    check('chk_drive_role_deadline_history_rev_pos', sql`${t.revisionNo} >= 1`),
    check(
      'chk_drive_role_deadline_history_reason',
      sql`char_length(btrim(${t.reason})) > 0`,
    ),
  ],
);

/**
 * Append-only JD, compensation, criteria, and lifecycle revision snapshots per DriveRole.
 * Protected at runtime by `app.prevent_mutation()` and SELECT/INSERT-only grants.
 */
export const driveRoleRevisions = appSchema.table(
  'drive_role_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id')
      .notNull()
      .references(() => driveRoles.id, { onDelete: 'restrict' }),
    revisionNo: integer('revision_no').notNull(),
    changeType: text('change_type').notNull(),
    changeReason: text('change_reason'),
    changeCategories: text('change_categories')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isMaterialChange: boolean('is_material_change').notNull().default(false),
    requiresReconfirmation: boolean('requires_reconfirmation').notNull().default(false),
    reconfirmationCutoffAt: tzTimestamp('reconfirmation_cutoff_at'),
    linkedDocumentVersionIds: uuid('linked_document_version_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull(),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingRoleContext: actingRoleContextEnum('acting_role_context').notNull(),
    changedAt: tzTimestamp('changed_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_role_revisions_no').on(t.driveRoleId, t.revisionNo),
    index('idx_drive_role_revisions_role_time').on(t.driveRoleId, t.changedAt),
    check('chk_drive_role_revisions_no_pos', sql`${t.revisionNo} >= 1`),
    check(
      'chk_drive_role_revisions_change_type',
      sql`${t.changeType} IN ('CREATED', 'UPDATED', 'PUBLISHED', 'DEADLINE_CHANGED', 'REOPENED', 'CLOSED', 'CANCELLED')`,
    ),
  ],
);

/**
 * Logical PDF JD / supporting document attachment scoped to a single Drive.
 * Common drive-level docs use `is_drive_common = true`; role-specific and
 * combined multi-role PDFs associate via `drive_document_roles`.
 */
export const driveDocuments = appSchema.table(
  'drive_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveId: uuid('drive_id').notNull(),
    seasonId: uuid('season_id').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    category: driveDocumentCategoryEnum('category').notNull().default('JD'),
    visibility: driveDocumentVisibilityEnum('visibility')
      .notNull()
      .default('STUDENT_VISIBLE'),
    isDriveCommon: boolean('is_drive_common').notNull().default(false),
    status: driveDocumentStatusEnum('status').notNull().default('ACTIVE'),
    activeVersionNo: integer('active_version_no').notNull().default(1),
    archiveReason: text('archive_reason'),
    archivedByUserId: uuid('archived_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    archivedAt: tzTimestamp('archived_at'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_documents_drive_id').on(t.driveId, t.id),
    foreignKey({
      name: 'fk_drive_documents_season_drive',
      columns: [t.seasonId, t.driveId],
      foreignColumns: [drives.seasonId, drives.id],
    }).onDelete('restrict'),
    index('idx_drive_documents_drive_status').on(t.driveId, t.status, t.visibility),
    check('chk_drive_documents_title_nonempty', sql`char_length(btrim(${t.title})) > 0`),
    check('chk_drive_documents_active_ver_pos', sql`${t.activeVersionNo} >= 1`),
    check('chk_drive_documents_version_pos', sql`${t.version} >= 1`),
    check(
      'chk_drive_documents_archive_complete',
      sql`${t.status} <> 'ARCHIVED' OR (${t.archivedAt} IS NOT NULL AND char_length(btrim(coalesce(${t.archiveReason}, ''))) > 0)`,
    ),
  ],
);

/**
 * Immutable, append-only version history for uploaded PDF JD/supporting files.
 * Protected by `app.prevent_mutation()` and SELECT/INSERT-only runtime grants.
 */
export const driveDocumentVersions = appSchema.table(
  'drive_document_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    documentId: uuid('document_id').notNull(),
    driveId: uuid('drive_id').notNull(),
    versionNo: integer('version_no').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull().default('application/pdf'),
    byteSize: integer('byte_size').notNull(),
    sha256Hex: text('sha256_hex').notNull(),
    storageKey: text('storage_key').notNull(),
    changeReason: text('change_reason'),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    actingRoleContext: actingRoleContextEnum('acting_role_context').notNull(),
    uploadedAt: tzTimestamp('uploaded_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_drive_document_versions_doc_ver').on(t.documentId, t.versionNo),
    unique('uq_drive_document_versions_storage_key').on(t.storageKey),
    foreignKey({
      name: 'fk_drive_document_versions_drive_doc',
      columns: [t.driveId, t.documentId],
      foreignColumns: [driveDocuments.driveId, driveDocuments.id],
    }).onDelete('restrict'),
    index('idx_drive_document_versions_doc_time').on(t.documentId, t.uploadedAt),
    check('chk_drive_document_versions_ver_pos', sql`${t.versionNo} >= 1`),
    check('chk_drive_document_versions_mime_pdf', sql`${t.mimeType} = 'application/pdf'`),
    check(
      'chk_drive_document_versions_size_bounds',
      sql`${t.byteSize} >= 64 AND ${t.byteSize} <= 10485760`,
    ),
    check('chk_drive_document_versions_sha256_len', sql`char_length(${t.sha256Hex}) = 64`),
    check(
      'chk_drive_document_versions_filename_nonempty',
      sql`char_length(btrim(${t.originalFilename})) > 0`,
    ),
  ],
);

/**
 * Role association join table supporting single-role and combined multi-role PDFs.
 * Uses soft-unlink (`unlinked_at`) so portal_app retains zero DELETE privileges
 * and full association history remains traceable.
 */
export const driveDocumentRoles = appSchema.table(
  'drive_document_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveId: uuid('drive_id').notNull(),
    documentId: uuid('document_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    linkedByUserId: uuid('linked_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    linkedAt: tzTimestamp('linked_at').notNull().default(sql`clock_timestamp()`),
    unlinkedByUserId: uuid('unlinked_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    unlinkedAt: tzTimestamp('unlinked_at'),
  },
  (t) => [
    uniqueIndex('uq_drive_document_roles_active')
      .on(t.documentId, t.driveRoleId)
      .where(sql`${t.unlinkedAt} IS NULL`),
    foreignKey({
      name: 'fk_drive_document_roles_drive_doc',
      columns: [t.driveId, t.documentId],
      foreignColumns: [driveDocuments.driveId, driveDocuments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_drive_document_roles_drive_role',
      columns: [t.driveId, t.driveRoleId],
      foreignColumns: [driveRoles.driveId, driveRoles.id],
    }).onDelete('restrict'),
    index('idx_drive_document_roles_role').on(t.driveRoleId, t.unlinkedAt),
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
