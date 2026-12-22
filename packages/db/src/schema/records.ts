import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  academicCorrectionStatusEnum,
  appSchema,
  bonafideStatusEnum,
  programmeTypeEnum,
  registerSyncBatchStatusEnum,
  scoreScaleEnum,
  tzTimestamp,
  writebackEntityTypeEnum,
  writebackStatusEnum,
} from './common.js';
import { placementSeasons, seasonMemberships, users } from './identity.js';

/**
 * Authoritative student profile & sensitive PII separated from core membership
 * so non-privileged/recruiter-facing queries never touch PII by default.
 * All fields map directly to docs/PLACED_HANDOFF.md §§2.1–2.2 (Q03 pending).
 */
export const studentProfiles = appSchema.table(
  'student_profiles',
  {
    seasonMembershipId: uuid('season_membership_id')
      .primaryKey()
      .references(() => seasonMemberships.id, { onDelete: 'restrict' }),
    personalEmail: text('personal_email'),
    dateOfBirth: date('date_of_birth', { mode: 'string' }),
    gender: text('gender'),
    contactNumber: text('contact_number'),
    nationality: text('nationality'),
    permanentAddress: text('permanent_address'),
    isPwd: boolean('is_pwd'),
    hasActiveBacklog: boolean('has_active_backlog'),
    // 10th & 12th history
    tenthPassingYear: smallint('tenth_passing_year'),
    tenthScore: numeric('tenth_score', { precision: 6, scale: 2 }),
    tenthScoreScale: scoreScaleEnum('tenth_score_scale'),
    tenthBoard: text('tenth_board'),
    twelfthPassingYear: smallint('twelfth_passing_year'),
    twelfthScore: numeric('twelfth_score', { precision: 6, scale: 2 }),
    twelfthScoreScale: scoreScaleEnum('twelfth_score_scale'),
    twelfthBoard: text('twelfth_board'),
    // M.Tech prior-UG & gap metadata (nullable for B.Tech; Q03 pending)
    ugBranch: text('ug_branch'),
    ugPassingYear: smallint('ug_passing_year'),
    ugInstitutionName: text('ug_institution_name'),
    ugCgpa: numeric('ug_cgpa', { precision: 5, scale: 2 }),
    ugScoreScale: scoreScaleEnum('ug_score_scale'),
    postUgWorkExperience: text('post_ug_work_experience'),
    academicGaps: smallint('academic_gaps'),
    // Bonafide certificate verification (WORKFLOWS.md §3.1, PLACED_HANDOFF.md §2.2)
    bonafideStatus: bonafideStatusEnum('bonafide_status')
      .notNull()
      .default('NOT_SUBMITTED'),
    bonafideEvidenceRef: text('bonafide_evidence_ref'),
    bonafideVerifiedByUserId: uuid('bonafide_verified_by_user_id').references(
      () => users.id,
      { onDelete: 'restrict' },
    ),
    bonafideVerifiedAt: tzTimestamp('bonafide_verified_at'),
    // Authoritative register revision mirror & independent contact-field revision (PM-10)
    registerRevision: integer('register_revision').notNull().default(0),
    contactRevision: integer('contact_revision').notNull().default(0),
    lastSyncedAt: tzTimestamp('last_synced_at'),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check(
      'chk_student_profiles_tenth_year',
      sql`${t.tenthPassingYear} IS NULL OR ${t.tenthPassingYear} BETWEEN 1995 AND 2100`,
    ),
    check(
      'chk_student_profiles_twelfth_year',
      sql`${t.twelfthPassingYear} IS NULL OR (${t.twelfthPassingYear} BETWEEN 1997 AND 2102 AND (${t.tenthPassingYear} IS NULL OR ${t.twelfthPassingYear} > ${t.tenthPassingYear}))`,
    ),
    check(
      'chk_student_profiles_tenth_score',
      sql`${t.tenthScore} IS NULL OR (${t.tenthScoreScale} IS NOT NULL AND ${t.tenthScore} <> 'NaN'::numeric AND ((${t.tenthScoreScale} = 'PERCENTAGE' AND ${t.tenthScore} BETWEEN 0 AND 100) OR (${t.tenthScoreScale} = 'CGPA_10' AND ${t.tenthScore} BETWEEN 0 AND 10) OR (${t.tenthScoreScale} = 'CGPA_4' AND ${t.tenthScore} BETWEEN 0 AND 4)))`,
    ),
    check(
      'chk_student_profiles_twelfth_score',
      sql`${t.twelfthScore} IS NULL OR (${t.twelfthScoreScale} IS NOT NULL AND ${t.twelfthScore} <> 'NaN'::numeric AND ((${t.twelfthScoreScale} = 'PERCENTAGE' AND ${t.twelfthScore} BETWEEN 0 AND 100) OR (${t.twelfthScoreScale} = 'CGPA_10' AND ${t.twelfthScore} BETWEEN 0 AND 10) OR (${t.twelfthScoreScale} = 'CGPA_4' AND ${t.twelfthScore} BETWEEN 0 AND 4)))`,
    ),
    check(
      'chk_student_profiles_ug_score',
      sql`${t.ugCgpa} IS NULL OR (${t.ugScoreScale} IS NOT NULL AND ${t.ugCgpa} <> 'NaN'::numeric AND ((${t.ugScoreScale} = 'PERCENTAGE' AND ${t.ugCgpa} BETWEEN 0 AND 100) OR (${t.ugScoreScale} = 'CGPA_10' AND ${t.ugCgpa} BETWEEN 0 AND 10) OR (${t.ugScoreScale} = 'CGPA_4' AND ${t.ugCgpa} BETWEEN 0 AND 4)))`,
    ),
    check(
      'chk_student_profiles_bonafide_verified',
      sql`${t.bonafideStatus} <> 'VERIFIED' OR (${t.bonafideVerifiedByUserId} IS NOT NULL AND ${t.bonafideVerifiedAt} IS NOT NULL)`,
    ),
    check(
      'chk_student_profiles_academic_gaps',
      sql`${t.academicGaps} IS NULL OR ${t.academicGaps} >= 0`,
    ),
    check(
      'chk_student_profiles_register_rev_nonneg',
      sql`${t.registerRevision} >= 0`,
    ),
    check(
      'chk_student_profiles_contact_rev_nonneg',
      sql`${t.contactRevision} >= 0`,
    ),
  ],
);

/**
 * Multi-semester verified CGPA history (B.Tech sem 1..8, M.Tech sem 1..4, etc.).
 * Only one row per student membership may be marked `is_latest = true`.
 */
export const academicSemesterRecords = appSchema.table(
  'academic_semester_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonMembershipId: uuid('season_membership_id')
      .notNull()
      .references(() => seasonMemberships.id, { onDelete: 'restrict' }),
    programmeType: programmeTypeEnum('programme_type').notNull(),
    semesterNumber: smallint('semester_number').notNull(),
    cgpaValue: numeric('cgpa_value', { precision: 4, scale: 2 }).notNull(),
    registerRevision: integer('register_revision').notNull(),
    isLatest: boolean('is_latest').notNull().default(true),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    verifiedAt: tzTimestamp('verified_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_academic_sem_revision').on(
      t.seasonMembershipId,
      t.programmeType,
      t.semesterNumber,
      t.registerRevision,
    ),
    uniqueIndex('uq_academic_sem_single_latest')
      .on(t.seasonMembershipId)
      .where(sql`${t.isLatest} = true`),
    check('chk_academic_sem_number', sql`${t.semesterNumber} BETWEEN 1 AND 10`),
    check(
      'chk_academic_sem_cgpa_bounds',
      sql`${t.cgpaValue} <> 'NaN'::numeric AND ${t.cgpaValue} BETWEEN 0.00 AND 10.00`,
    ),
    check('chk_academic_sem_rev_pos', sql`${t.registerRevision} >= 1`),
  ],
);

/**
 * Two-phase staged/confirmed bulk verified academic record updates (Task 5.2b / PM-14).
 * Never mutates immutable registration snapshots, application versions, resume history,
 * verified offers, or PlaceD-derived snapshots.
 */
export const registerSyncBatches = appSchema.table(
  'register_sync_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchCode: text('batch_code').notNull(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    sourceFilename: text('source_filename'),
    sourceRevision: text('source_revision').notNull(),
    academicRegisterRev: integer('academic_register_rev'),
    asOf: tzTimestamp('as_of'),
    fileSha256: text('file_sha256').notNull(),
    status: registerSyncBatchStatusEnum('status')
      .notNull()
      .default('STAGED_PREVIEW'),
    expectedBaseRevision: integer('expected_base_revision').notNull().default(0),
    previewTokenSha256: text('preview_token_sha256'),
    staleWarning: boolean('stale_warning').notNull().default(false),
    externalSourceRegressed: boolean('external_source_regressed').notNull().default(false),
    staleOverrideApplied: boolean('stale_override_applied').notNull().default(false),
    staleOverrideReason: text('stale_override_reason'),
    staleOverrideByUserId: uuid('stale_override_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    staleOverrideAt: tzTimestamp('stale_override_at'),
    staleReasons: text('stale_reasons').array().notNull().default(sql`'{}'::text[]`),
    errorSummary: text('error_summary'),
    affectedRolesHash: text('affected_roles_hash'),
    affectedDriveIds: uuid('affected_drive_ids').array().notNull().default(sql`'{}'::uuid[]`),
    affectedDriveRoleIds: uuid('affected_drive_role_ids').array().notNull().default(sql`'{}'::uuid[]`),
    appliedAffectedDriveIds: uuid('applied_affected_drive_ids').array(),
    appliedAffectedDriveRoleIds: uuid('applied_affected_drive_role_ids').array(),
    appliedSummaryCounts: jsonb('applied_summary_counts').$type<Record<string, unknown> | null>(),
    idempotencyKey: text('idempotency_key'),
    stagedByUserId: uuid('staged_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    confirmedByUserId: uuid('confirmed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    rejectedByUserId: uuid('rejected_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    rejectedReason: text('rejected_reason'),
    summaryCounts: jsonb('summary_counts').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    confirmedAt: tzTimestamp('confirmed_at'),
    rejectedAt: tzTimestamp('rejected_at'),
  },
  (t) => [
    unique('uq_register_sync_batches_code').on(t.batchCode),
    unique('uq_register_sync_batches_season_id').on(t.seasonId, t.id),
    uniqueIndex('uq_register_sync_batches_idem_key')
      .on(t.seasonId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index('idx_register_sync_batches_season_status').on(t.seasonId, t.status),
    check(
      'chk_register_sync_batches_hash_len',
      sql`char_length(${t.fileSha256}) = 64`,
    ),
    check(
      'chk_register_sync_batches_base_rev_nonneg',
      sql`${t.expectedBaseRevision} >= 0`,
    ),
  ],
);

/**
 * Append-only row-level staged entries and field-level diffs for a bulk academic
 * register synchronization batch (Task 5.2b / PM-14).
 */
export const registerSyncEntries = appSchema.table(
  'register_sync_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id').notNull(),
    seasonId: uuid('season_id').notNull(),
    rowNumber: integer('row_number').notNull(),
    rawRollNumber: text('raw_roll_number').notNull(),
    normalizedRollNumber: text('normalized_roll_number').notNull(),
    seasonMembershipId: uuid('season_membership_id').references(
      () => seasonMemberships.id,
      { onDelete: 'restrict' },
    ),
    expectedStudentRegisterRev: integer('expected_student_register_rev'),
    expectedHasProfile: boolean('expected_has_profile').notNull().default(false),
    expectedProgrammeBranch: text('expected_programme_branch'),
    hasPopulatedInputs: boolean('has_populated_inputs').notNull().default(false),
    uploadedFullName: text('uploaded_full_name'),
    validationOutcome: text('validation_outcome').notNull(),
    severity: text('severity').notNull().default('OK'),
    isBlocking: boolean('is_blocking').notNull().default(false),
    hasChanges: boolean('has_changes').notNull().default(false),
    hasCorrectionConflict: boolean('has_correction_conflict').notNull().default(false),
    proposedValuesJson: jsonb('proposed_values_json').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    fieldDiffsJson: jsonb('field_diffs_json').$type<Array<Record<string, unknown>>>().notNull().default(sql`'[]'::jsonb`),
    conflictCorrectionIds: uuid('conflict_correction_ids').array().notNull().default(sql`'{}'::uuid[]`),
    affectedDriveRoleIds: uuid('affected_drive_role_ids').array().notNull().default(sql`'{}'::uuid[]`),
    message: text('message').notNull().default(''),
    reasonCodes: text('reason_codes').array().notNull().default(sql`'{}'::text[]`),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_register_sync_entries_batch_row').on(t.batchId, t.rowNumber),
    foreignKey({
      name: 'fk_register_sync_entries_batch',
      columns: [t.seasonId, t.batchId],
      foreignColumns: [registerSyncBatches.seasonId, registerSyncBatches.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_register_sync_entries_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    index('idx_register_sync_entries_batch_outcome').on(t.batchId, t.validationOutcome),
    check('chk_register_sync_entries_row_pos', sql`${t.rowNumber} >= 1`),
    check(
      'chk_register_sync_entries_severity',
      sql`${t.severity} IN ('OK', 'WARNING', 'BLOCKING_ERROR')`,
    ),
    check(
      'chk_register_sync_entries_outcome',
      sql`${t.validationOutcome} IN ('MATCHED_CHANGED', 'MATCHED_UNCHANGED', 'DUPLICATE_IN_FILE', 'UNKNOWN_ROLL_NUMBER', 'WRONG_SEASON', 'MALFORMED_IDENTIFIER', 'AMBIGUOUS_MATCH', 'INVALID_VALUE', 'MISSING_SCORE_SCALE', 'PROGRAMME_FIELD_NOT_APPLICABLE', 'CORRECTION_CONFLICT', 'SELF_CONFLICT_BLOCKED')`,
    ),
  ],
);

/**
 * Individual student academic/profile correction requests with anti-self-review
 * CHECK constraint and explicit authoritative-register sync tracking.
 */
export const academicCorrectionRequests = appSchema.table(
  'academic_correction_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fieldName: text('field_name').notNull(),
    semesterNumber: smallint('semester_number'),
    scoreScale: scoreScaleEnum('score_scale'),
    sourceRegisterRevision: integer('source_register_revision').notNull().default(0),
    sourceContactRevision: integer('source_contact_revision'),
    currentValueSnapshot: text('current_value_snapshot'),
    currentValueScaleSnapshot: scoreScaleEnum('current_value_scale_snapshot'),
    proposedValue: text('proposed_value').notNull(),
    reason: text('reason').notNull(),
    evidenceRef: text('evidence_ref'),
    idempotencyKey: text('idempotency_key'),
    payloadSha256: text('payload_sha256'),
    writebackId: uuid('writeback_id').references(() => writebackRecords.id, {
      onDelete: 'restrict',
    }),
    status: academicCorrectionStatusEnum('status').notNull().default('SUBMITTED'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    reviewReason: text('review_reason'),
    reviewedAt: tzTimestamp('reviewed_at'),
    supersededByUserId: uuid('superseded_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    supersededReason: text('superseded_reason'),
    supersededAt: tzTimestamp('superseded_at'),
    supersededByCorrectionId: uuid('superseded_by_correction_id'),
    registerRevisionAcked: integer('register_revision_acked'),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    foreignKey({
      name: 'fk_academic_corrections_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_academic_corrections_superseded_by',
      columns: [t.supersededByCorrectionId],
      foreignColumns: [t.id],
    }).onDelete('restrict'),
    index('idx_academic_corrections_status').on(t.seasonMembershipId, t.status),
    index('idx_academic_corrections_season_status_created').on(
      t.seasonId,
      t.status,
      t.createdAt,
    ),
    uniqueIndex('uq_academic_correction_idem_key')
      .on(t.seasonMembershipId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    uniqueIndex('uq_academic_correction_active_field')
      .on(t.seasonMembershipId, t.fieldName, sql`COALESCE(${t.semesterNumber}, 0)`)
      .where(sql`${t.status} IN ('SUBMITTED', 'APPROVED_PENDING_REGISTER_SYNC')`),
    check(
      'chk_academic_correction_no_self_review',
      sql`${t.reviewedByUserId} IS NULL OR ${t.reviewedByUserId} <> ${t.requestedByUserId}`,
    ),
    check(
      'chk_academic_correction_no_self_supersede',
      sql`${t.supersededByUserId} IS NULL OR ${t.supersededByUserId} <> ${t.requestedByUserId}`,
    ),
    check(
      'chk_academic_correction_superseded_complete',
      sql`${t.status}::text <> 'SUPERSEDED_STALE' OR (${t.supersededByUserId} IS NOT NULL AND ${t.supersededAt} IS NOT NULL AND char_length(btrim(coalesce(${t.supersededReason}, ''))) > 0)`,
    ),
    check(
      'chk_academic_correction_source_contact_rev_nonneg',
      sql`${t.sourceContactRevision} IS NULL OR ${t.sourceContactRevision} >= 0`,
    ),
    check(
      'chk_academic_correction_decision_complete',
      sql`${t.status} = 'SUBMITTED' OR (${t.reviewedByUserId} IS NOT NULL AND ${t.reviewedAt} IS NOT NULL AND char_length(btrim(coalesce(${t.reviewReason}, ''))) > 0)`,
    ),
    check(
      'chk_academic_correction_sem_bounds',
      sql`${t.semesterNumber} IS NULL OR ${t.semesterNumber} BETWEEN 1 AND 10`,
    ),
    check(
      'chk_academic_correction_source_rev_nonneg',
      sql`${t.sourceRegisterRevision} >= 0`,
    ),
    check(
      'chk_academic_correction_idem_pair',
      sql`(${t.idempotencyKey} IS NULL) = (${t.payloadSha256} IS NULL)`,
    ),
    check(
      'chk_academic_correction_idem_hash_len',
      sql`${t.payloadSha256} IS NULL OR char_length(${t.payloadSha256}) = 64`,
    ),
    check('chk_academic_correction_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Reliable outbound writeback envelope reconciling approved academic corrections
 * and verified offers back to the Authoritative Register / PlaceD (PLACED_HANDOFF.md §16).
 */
export const writebackRecords = appSchema.table(
  'writeback_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    writebackIdempotencyKey: text('writeback_idempotency_key').notNull(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    seasonMembershipId: uuid('season_membership_id')
      .notNull()
      .references(() => seasonMemberships.id, { onDelete: 'restrict' }),
    entityType: writebackEntityTypeEnum('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    payloadDelta: jsonb('payload_delta').$type<Record<string, unknown>>().notNull(),
    evidenceRef: text('evidence_ref'),
    verifiedByUserId: uuid('verified_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verifiedAt: tzTimestamp('verified_at').notNull(),
    expectedRegisterRev: integer('expected_register_rev'),
    status: writebackStatusEnum('status').notNull().default('PENDING_WRITEBACK'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    ackId: text('ack_id'),
    acknowledgedRegisterRev: integer('acknowledged_register_rev'),
    acknowledgedAt: tzTimestamp('acknowledged_at'),
    lastErrorCode: text('last_error_code'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_writeback_idempotency_key').on(t.writebackIdempotencyKey),
    index('idx_writeback_pending_reconcile')
      .on(t.status, t.createdAt)
      .where(sql`${t.status} <> 'RECONCILED_ACKNOWLEDGED'`),
    check(
      'chk_writeback_key_nonempty',
      sql`char_length(btrim(${t.writebackIdempotencyKey})) > 0`,
    ),
    check('chk_writeback_attempts', sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= ${t.maxAttempts}`),
    check(
      'chk_writeback_ack_consistent',
      sql`${t.status} <> 'RECONCILED_ACKNOWLEDGED' OR (${t.ackId} IS NOT NULL AND ${t.acknowledgedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Strictly read-only mirror of PlaceD-owned derived eligibility/policy columns.
 * NEVER mixed into `verified_offers` or `student_profiles`, NEVER exported to recruiters.
 * `legacy_min_eligible_ctc_raw` is stored verbatim as text without monetary conversion
 * (Q03 / Q11 pending confirmation — docs/PLACED_HANDOFF.md §2.4).
 */
export const placedDerivedSnapshots = appSchema.table(
  'placed_derived_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonMembershipId: uuid('season_membership_id')
      .notNull()
      .references(() => seasonMemberships.id, { onDelete: 'restrict' }),
    policyRevision: text('policy_revision').notNull(),
    sourceHandoffRunCode: text('source_handoff_run_code'),
    legacyMinEligibleCtcRaw: text('legacy_min_eligible_ctc_raw'),
    blockingOfferRaw: text('blocking_offer_raw'),
    nonBlockingOfferRaw: text('non_blocking_offer_raw'),
    eligibleForInternshipRaw: text('eligible_for_internship_raw'),
    blockedOfferLimitRaw: text('blocked_offer_limit_raw'),
    asOf: tzTimestamp('as_of').notNull(),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    index('idx_placed_derived_membership_asof').on(t.seasonMembershipId, t.asOf),
  ],
);
