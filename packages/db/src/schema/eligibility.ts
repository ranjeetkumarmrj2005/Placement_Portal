import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  actingRoleContextEnum,
  appSchema,
  eligibilityAppealStatusEnum,
  eligibilityValidationOutcomeEnum,
  handoffProducerEnum,
  handoffRunStatusEnum,
  handoffVerdictEnum,
  rosterEntryStatusEnum,
  tzTimestamp,
} from './common.js';
import { driveRoles, drives } from './drives.js';
import { placementSeasons, seasonMemberships, users } from './identity.js';

/**
 * Common transport-neutral EligibilityHandoffRun (v1 manual Excel & v2 PlaceD).
 * Stores ZERO placement-policy rules logic — only provenance and staged counts.
 */
export const eligibilityHandoffRuns = appSchema.table(
  'eligibility_handoff_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    handoffRunCode: text('handoff_run_code').notNull(),
    schemaVersion: text('schema_version').notNull().default('1.0'),
    producer: handoffProducerEnum('producer').notNull(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    driveId: uuid('drive_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    sourceRevision: text('source_revision').notNull(),
    academicRegisterRev: integer('academic_register_rev'),
    policyRevision: text('policy_revision'),
    asOf: tzTimestamp('as_of').notNull(),
    hasExplicitPreparedAt: boolean('has_explicit_prepared_at').notNull().default(false),
    fileSha256: text('file_sha256'),
    payloadSha256: text('payload_sha256').notNull(),
    status: handoffRunStatusEnum('status').notNull().default('STAGED_PREVIEW'),
    previewTokenSha256: text('preview_token_sha256'),
    importMode: text('import_mode').notNull().default('FULL_REPLACEMENT'),
    sourceFilename: text('source_filename'),
    normalizedSetHash: text('normalized_set_hash'),
    expectedBaseRosterRev: integer('expected_base_roster_rev').notNull().default(0),
    totalRows: integer('total_rows').notNull().default(0),
    validEligibleCount: integer('valid_eligible_count').notNull().default(0),
    addedCount: integer('added_count').notNull().default(0),
    retainedCount: integer('retained_count').notNull().default(0),
    omittedFlaggedCount: integer('omitted_flagged_count').notNull().default(0),
    explicitNeedsReviewCount: integer('explicit_needs_review_count').notNull().default(0),
    explicitIneligibleCount: integer('explicit_ineligible_count').notNull().default(0),
    baselineEligibleCount: integer('baseline_eligible_count').notNull().default(0),
    retainedUnlistedCount: integer('retained_unlisted_count').notNull().default(0),
    excludedFromApprovedCount: integer('excluded_from_approved_count').notNull().default(0),
    projectedApprovedCount: integer('projected_approved_count').notNull().default(0),
    importModeSource: text('import_mode_source').notNull().default('REQUEST'),
    staleReasons: text('stale_reasons').array().notNull().default(sql`'{}'::text[]`),
    errorSummary: text('error_summary'),
    blockingErrorCount: integer('blocking_error_count').notNull().default(0),
    warningCount: integer('warning_count').notNull().default(0),
    staleWarning: boolean('stale_warning').notNull().default(false),
    stagedByUserId: uuid('staged_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    approvedAt: tzTimestamp('approved_at'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_eligibility_handoff_run_code').on(t.handoffRunCode),
    unique('uq_handoff_runs_season_role_id').on(t.seasonId, t.driveRoleId, t.id),
    foreignKey({
      name: 'fk_handoff_runs_season_drive',
      columns: [t.seasonId, t.driveId],
      foreignColumns: [drives.seasonId, drives.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_handoff_runs_drive_role',
      columns: [t.driveId, t.driveRoleId],
      foreignColumns: [driveRoles.driveId, driveRoles.id],
    }).onDelete('restrict'),
    index('idx_handoff_runs_role_status').on(t.driveRoleId, t.status),
    check(
      'chk_handoff_runs_placed_policy_rev',
      sql`${t.producer} <> 'PLACED' OR char_length(btrim(coalesce(${t.policyRevision}, ''))) > 0`,
    ),
    check(
      'chk_handoff_runs_counts_nonneg',
      sql`${t.blockingErrorCount} >= 0 AND ${t.warningCount} >= 0`,
    ),
    check(
      'chk_handoff_runs_payload_hash_len',
      sql`char_length(${t.payloadSha256}) = 64`,
    ),
    check(
      'chk_handoff_runs_import_mode',
      sql`${t.importMode} IN ('FULL_REPLACEMENT', 'INCREMENTAL')`,
    ),
    check(
      'chk_handoff_runs_import_mode_source',
      sql`${t.importModeSource} IN ('REQUEST', 'WORKBOOK_META', 'DEFAULT', 'REQUEST_OVERRIDE')`,
    ),
  ],
);

/**
 * Row-level staged entries from manual Excel or PlaceD handoff runs.
 */
export const eligibilityHandoffEntries = appSchema.table(
  'eligibility_handoff_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    handoffRunId: uuid('handoff_run_id')
      .notNull()
      .references(() => eligibilityHandoffRuns.id, { onDelete: 'restrict' }),
    rowNumber: integer('row_number').notNull(),
    rawRollNumber: text('raw_roll_number').notNull(),
    normalizedRollNumber: text('normalized_roll_number').notNull(),
    seasonMembershipId: uuid('season_membership_id').references(
      () => seasonMemberships.id,
      { onDelete: 'restrict' },
    ),
    verdict: handoffVerdictEnum('verdict').notNull(),
    validationOutcome: eligibilityValidationOutcomeEnum(
      'validation_outcome',
    ).notNull(),
    severity: text('severity').notNull().default('OK'),
    isBlocking: boolean('is_blocking').notNull().default(false),
    uploadedFullName: text('uploaded_full_name'),
    uploadedBranch: text('uploaded_branch'),
    message: text('message').notNull().default(''),
    reasonCodes: text('reason_codes').array().notNull().default(sql`'{}'::text[]`),
    sourceSnapshotJson: jsonb('source_snapshot_json').$type<Record<string, unknown> | null>(),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_handoff_entries_run_row').on(t.handoffRunId, t.rowNumber),
    index('idx_handoff_entries_run_outcome').on(t.handoffRunId, t.validationOutcome),
    check('chk_handoff_entries_row_pos', sql`${t.rowNumber} >= 1`),
    check(
      'chk_handoff_entries_severity',
      sql`${t.severity} IN ('OK', 'WARNING', 'BLOCKING_ERROR')`,
    ),
  ],
);

/**
 * Immutable approved roster revision header snapshots (protected by DB mutation trigger).
 * Exact approved member sets are preserved separately in `roster_revision_members`.
 */
export const rosterRevisions = appSchema.table(
  'roster_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    driveRoleId: uuid('drive_role_id').notNull(),
    revisionNo: integer('revision_no').notNull(),
    sourceHandoffRunId: uuid('source_handoff_run_id'),
    sourceRevision: text('source_revision').notNull(),
    sourcePreparedAt: tzTimestamp('source_prepared_at').notNull(),
    academicRegisterRevAtApproval: integer('academic_register_rev_at_approval'),
    normalizedSetHash: text('normalized_set_hash').notNull(),
    approvedCount: integer('approved_count').notNull(),
    addedCount: integer('added_count').notNull(),
    omittedFlaggedCount: integer('omitted_flagged_count').notNull().default(0),
    isFinalized: boolean('is_finalized').notNull().default(false),
    approvedByUserId: uuid('approved_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: tzTimestamp('approved_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_roster_revisions_role_rev').on(t.driveRoleId, t.revisionNo),
    unique('uq_roster_revisions_role_id').on(t.driveRoleId, t.id),
    unique('uq_roster_revisions_season_role_id').on(
      t.seasonId,
      t.driveRoleId,
      t.id,
    ),
    foreignKey({
      name: 'fk_roster_revisions_season_role',
      columns: [t.seasonId, t.driveRoleId],
      foreignColumns: [driveRoles.seasonId, driveRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_roster_revisions_source_handoff_role',
      columns: [t.seasonId, t.driveRoleId, t.sourceHandoffRunId],
      foreignColumns: [
        eligibilityHandoffRuns.seasonId,
        eligibilityHandoffRuns.driveRoleId,
        eligibilityHandoffRuns.id,
      ],
    }).onDelete('restrict'),
    check('chk_roster_revisions_no_pos', sql`${t.revisionNo} >= 1`),
    check(
      'chk_roster_revisions_counts_nonneg',
      sql`${t.approvedCount} >= 0 AND ${t.addedCount} >= 0 AND ${t.omittedFlaggedCount} >= 0`,
    ),
    check(
      'chk_roster_revisions_hash_len',
      sql`char_length(${t.normalizedSetHash}) = 64`,
    ),
  ],
);

/**
 * Immutable membership snapshot per approved `roster_revision`.
 * Guarantees approved roster contents can never be silently altered through
 * subsequent updates to mutable `roster_entries`. Protected by DB mutation trigger
 * and SELECT/INSERT-only runtime grants.
 */
export const rosterRevisionMembers = appSchema.table(
  'roster_revision_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rosterRevisionId: uuid('roster_revision_id').notNull(),
    seasonId: uuid('season_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    rollNumberSnapshot: text('roll_number_snapshot').notNull(),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_roster_rev_members_rev_member').on(
      t.rosterRevisionId,
      t.seasonMembershipId,
    ),
    unique('uq_roster_rev_members_rev_roll').on(
      t.rosterRevisionId,
      t.rollNumberSnapshot,
    ),
    foreignKey({
      name: 'fk_roster_rev_members_revision',
      columns: [t.seasonId, t.driveRoleId, t.rosterRevisionId],
      foreignColumns: [
        rosterRevisions.seasonId,
        rosterRevisions.driveRoleId,
        rosterRevisions.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_roster_rev_members_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    index('idx_roster_rev_members_role_member').on(
      t.driveRoleId,
      t.seasonMembershipId,
    ),
    check(
      'chk_roster_rev_members_roll_safe',
      sql`${t.rollNumberSnapshot} = btrim(upper(${t.rollNumberSnapshot})) AND char_length(${t.rollNumberSnapshot}) BETWEEN 1 AND 40 AND ${t.rollNumberSnapshot} !~ '^[=+\\-@\\t\\r]'`,
    ),
  ],
);

/**
 * Mutable per-student, per-role current eligibility lifecycle state.
 * Omitted rows are NEVER silently deleted or auto-rejected — they move to
 * `ELIGIBLE_FLAGGED_FOR_REVIEW` pending explicit staff review (Q04/Q15 open).
 * Historical approved roster sets remain immutable in `roster_revision_members`.
 */
export const rosterEntries = appSchema.table(
  'roster_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    status: rosterEntryStatusEnum('status').notNull(),
    latestRosterRevisionId: uuid('latest_roster_revision_id'),
    sourceRegisterRev: integer('source_register_rev'),
    flagReason: text('flag_reason'),
    staleSyncPending: boolean('stale_sync_pending').notNull().default(false),
    staleReasonTypes: text('stale_reason_types').array().notNull().default(sql`'{}'::text[]`),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_roster_entries_role_member').on(t.driveRoleId, t.seasonMembershipId),
    unique('uq_roster_entries_role_member_id').on(
      t.driveRoleId,
      t.seasonMembershipId,
      t.id,
    ),
    foreignKey({
      name: 'fk_roster_entries_season_role',
      columns: [t.seasonId, t.driveRoleId],
      foreignColumns: [driveRoles.seasonId, driveRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_roster_entries_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_roster_entries_role_revision',
      columns: [t.driveRoleId, t.latestRosterRevisionId],
      foreignColumns: [rosterRevisions.driveRoleId, rosterRevisions.id],
    }).onDelete('restrict'),
    index('idx_roster_entries_role_status').on(t.driveRoleId, t.status),
    check('chk_roster_entries_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Private student eligibility review/appeal requests (never visible to peers).
 * Anti-self-decision enforced via CHECK constraint.
 */
export const eligibilityAppeals = appSchema.table(
  'eligibility_appeals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    submittedByUserId: uuid('submitted_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    evidenceRef: text('evidence_ref'),
    submittedAt: tzTimestamp('submitted_at').notNull().default(sql`clock_timestamp()`),
    isPostCutoff: boolean('is_post_cutoff').notNull().default(false),
    status: eligibilityAppealStatusEnum('status').notNull().default('SUBMITTED'),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    decisionReason: text('decision_reason'),
    decidedAt: tzTimestamp('decided_at'),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    foreignKey({
      name: 'fk_eligibility_appeals_season_role',
      columns: [t.seasonId, t.driveRoleId],
      foreignColumns: [driveRoles.seasonId, driveRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_eligibility_appeals_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    index('idx_eligibility_appeals_role_status').on(t.driveRoleId, t.status),
    check(
      'chk_eligibility_appeals_no_self_decide',
      sql`${t.decidedByUserId} IS NULL OR ${t.decidedByUserId} <> ${t.submittedByUserId}`,
    ),
    check(
      'chk_eligibility_appeals_decision_complete',
      sql`${t.status} IN ('SUBMITTED', 'LATE_PENDING_POLICY') OR (${t.decidedByUserId} IS NOT NULL AND ${t.decidedAt} IS NOT NULL AND char_length(btrim(coalesce(${t.decisionReason}, ''))) > 0)`,
    ),
    check('chk_eligibility_appeals_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Append-only audit history of every eligibility flag, reinstatement, approval,
 * or removal decision (protected by DB mutation trigger).
 */
export const eligibilityReviewEvents = appSchema.table(
  'eligibility_review_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rosterEntryId: uuid('roster_entry_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    previousStatus: rosterEntryStatusEnum('previous_status'),
    newStatus: rosterEntryStatusEnum('new_status').notNull(),
    action: text('action').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    actingRoleContext: actingRoleContextEnum('acting_role_context').notNull(),
    reason: text('reason').notNull(),
    sourceRevision: text('source_revision'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    foreignKey({
      name: 'fk_elig_review_events_roster_entry',
      columns: [t.driveRoleId, t.seasonMembershipId, t.rosterEntryId],
      foreignColumns: [
        rosterEntries.driveRoleId,
        rosterEntries.seasonMembershipId,
        rosterEntries.id,
      ],
    }).onDelete('restrict'),
    index('idx_elig_review_events_entry_time').on(t.rosterEntryId, t.createdAt),
  ],
);
