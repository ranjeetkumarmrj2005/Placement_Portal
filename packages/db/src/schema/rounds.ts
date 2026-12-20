import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { applications } from './applications.js';
import {
  appSchema,
  completedRoundOutcomeEnum,
  jobTypeEnum,
  offerOriginEnum,
  offerVerificationStatusEnum,
  participationStatusEnum,
  selectionStatusEnum,
  tzTimestamp,
} from './common.js';
import { driveRoles, drives, recruitmentRounds } from './drives.js';
import { placementSeasons, seasonMemberships, users } from './identity.js';

/**
 * Completed round outcome (Round k) — strictly separated from upcoming Round k+1
 * participation decisions (`participation_decisions`). Composite FKs enforce exact
 * consistency across `round_id`, `drive_role_id`, `application_id`, and `season_membership_id`.
 * Published rows are protected by `app.prevent_published_result_tamper()` (supersession only).
 */
export const completedRoundResults = appSchema.table(
  'completed_round_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roundId: uuid('round_id').notNull(),
    driveRoleId: uuid('drive_role_id').notNull(),
    applicationId: uuid('application_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    outcome: completedRoundOutcomeEnum('outcome').notNull(),
    sourceBatchRef: text('source_batch_ref'),
    publishedByUserId: uuid('published_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    publishedAt: tzTimestamp('published_at'),
    isSuperseded: boolean('is_superseded').notNull().default(false),
    supersededById: uuid('superseded_by_id').references(
      (): AnyPgColumn => completedRoundResults.id,
      { onDelete: 'restrict' },
    ),
    correctionReason: text('correction_reason'),
    revisionNo: integer('revision_no').notNull().default(1),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_completed_round_results_role_member_id').on(
      t.driveRoleId,
      t.seasonMembershipId,
      t.id,
    ),
    uniqueIndex('uq_completed_round_results_active')
      .on(t.roundId, t.seasonMembershipId)
      .where(sql`${t.isSuperseded} = false`),
    foreignKey({
      name: 'fk_round_results_role_round',
      columns: [t.driveRoleId, t.roundId],
      foreignColumns: [recruitmentRounds.driveRoleId, recruitmentRounds.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_round_results_role_member_app',
      columns: [t.driveRoleId, t.seasonMembershipId, t.applicationId],
      foreignColumns: [
        applications.driveRoleId,
        applications.seasonMembershipId,
        applications.id,
      ],
    }).onDelete('restrict'),
    index('idx_round_results_round_outcome').on(t.roundId, t.outcome),
    check('chk_round_results_rev_pos', sql`${t.revisionNo} >= 1`),
    check('chk_round_results_version_pos', sql`${t.version} >= 1`),
    check(
      'chk_round_results_published_actor',
      sql`${t.publishedAt} IS NULL OR ${t.publishedByUserId} IS NOT NULL`,
    ),
  ],
);

/**
 * Upcoming round participation decision (Round k+1).
 * `participation_status` (AWAITING_REPLY / CONFIRMED / WITHDRAWN / CANCELLED_BY_DRIVE)
 * is tracked separately from `withdrawal_locked` so students qualified for a final
 * round can still confirm while withdrawal is locked (Q01 demo default).
 */
export const participationDecisions = appSchema.table(
  'participation_decisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id').notNull(),
    roundId: uuid('round_id').notNull(),
    sourceRoundResultId: uuid('source_round_result_id'),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    participationStatus: participationStatusEnum('participation_status')
      .notNull()
      .default('AWAITING_REPLY'),
    withdrawalLocked: boolean('withdrawal_locked').notNull().default(false),
    lockReason: text('lock_reason'),
    cutoffElapsed: boolean('cutoff_elapsed').notNull().default(false),
    respondedAt: tzTimestamp('responded_at'),
    overrideByUserId: uuid('override_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    overrideReason: text('override_reason'),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_participation_round_member').on(t.roundId, t.seasonMembershipId),
    foreignKey({
      name: 'fk_participation_role_round',
      columns: [t.driveRoleId, t.roundId],
      foreignColumns: [recruitmentRounds.driveRoleId, recruitmentRounds.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_participation_source_result',
      columns: [t.driveRoleId, t.seasonMembershipId, t.sourceRoundResultId],
      foreignColumns: [
        completedRoundResults.driveRoleId,
        completedRoundResults.seasonMembershipId,
        completedRoundResults.id,
      ],
    }).onDelete('restrict'),
    index('idx_participation_round_status').on(t.roundId, t.participationStatus),
    check('chk_participation_version_pos', sql`${t.version} >= 1`),
    check(
      'chk_participation_override_reason',
      sql`${t.overrideByUserId} IS NULL OR char_length(btrim(coalesce(${t.overrideReason}, ''))) > 0`,
    ),
  ],
);

/**
 * Recruiter final-round Selection — kept strictly distinct from `verified_offers`
 * so an unverified selection never silently blocks other drives (WORKFLOWS.md §3.7).
 */
export const selections = appSchema.table(
  'selections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id').notNull(),
    applicationId: uuid('application_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    finalRoundResultId: uuid('final_round_result_id').notNull(),
    status: selectionStatusEnum('status').notNull().default('SELECTED_UNVERIFIED'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedAt: tzTimestamp('recorded_at').notNull().default(sql`clock_timestamp()`),
    notes: text('notes'),
  },
  (t) => [
    unique('uq_selections_role_member').on(t.driveRoleId, t.seasonMembershipId),
    unique('uq_selections_role_member_id').on(
      t.driveRoleId,
      t.seasonMembershipId,
      t.id,
    ),
    foreignKey({
      name: 'fk_selections_role_member_app',
      columns: [t.driveRoleId, t.seasonMembershipId, t.applicationId],
      foreignColumns: [
        applications.driveRoleId,
        applications.seasonMembershipId,
        applications.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_selections_role_member_result',
      columns: [t.driveRoleId, t.seasonMembershipId, t.finalRoundResultId],
      foreignColumns: [
        completedRoundResults.driveRoleId,
        completedRoundResults.seasonMembershipId,
        completedRoundResults.id,
      ],
    }).onDelete('restrict'),
  ],
);

/**
 * Authoritative verified offer facts (separate from PlaceD-derived policy fields).
 * Composite FKs enforce exact season/drive/role/student/selection alignment when set.
 * Anti-self-verification enforced via DB trigger `app.prevent_self_member_action()`.
 */
export const verifiedOffers = appSchema.table(
  'verified_offers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    offerCode: text('offer_code').notNull(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    driveId: uuid('drive_id'),
    driveRoleId: uuid('drive_role_id'),
    selectionId: uuid('selection_id'),
    companyName: text('company_name').notNull(),
    jobType: jobTypeEnum('job_type').notNull(),
    isPrefinalPpo: boolean('is_prefinal_ppo').notNull().default(false),
    offerOrigin: offerOriginEnum('offer_origin')
      .notNull()
      .default('ON_CAMPUS_CURRENT_SEASON'),
    annualCtcInr: numeric('annual_ctc_inr', { precision: 14, scale: 2 }),
    monthlyStipendInr: numeric('monthly_stipend_inr', { precision: 12, scale: 2 }),
    verificationStatus: offerVerificationStatusEnum('verification_status')
      .notNull()
      .default('VERIFIED_PENDING_WRITEBACK'),
    driveCancelledReviewFlag: boolean('drive_cancelled_review_flag')
      .notNull()
      .default(false),
    evidenceRef: text('evidence_ref').notNull(),
    verifiedByUserId: uuid('verified_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verifiedAt: tzTimestamp('verified_at').notNull(),
    writebackIdempotencyKey: text('writeback_idempotency_key').notNull(),
    revokeReason: text('revoke_reason'),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    revokedAt: tzTimestamp('revoked_at'),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_verified_offers_code').on(t.offerCode),
    unique('uq_verified_offers_writeback_key').on(t.writebackIdempotencyKey),
    uniqueIndex('uq_verified_offers_active_selection')
      .on(t.selectionId)
      .where(sql`${t.selectionId} IS NOT NULL AND ${t.verificationStatus} <> 'REVOKED_WITH_REASON'`),
    foreignKey({
      name: 'fk_verified_offers_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_verified_offers_season_drive',
      columns: [t.seasonId, t.driveId],
      foreignColumns: [drives.seasonId, drives.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_verified_offers_drive_role',
      columns: [t.driveId, t.driveRoleId],
      foreignColumns: [driveRoles.driveId, driveRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_verified_offers_role_member_selection',
      columns: [t.driveRoleId, t.seasonMembershipId, t.selectionId],
      foreignColumns: [
        selections.driveRoleId,
        selections.seasonMembershipId,
        selections.id,
      ],
    }).onDelete('restrict'),
    index('idx_verified_offers_member').on(t.seasonMembershipId, t.verificationStatus),
    check(
      'chk_verified_offers_ref_chain',
      sql`(${t.driveRoleId} IS NULL OR ${t.driveId} IS NOT NULL) AND (${t.selectionId} IS NULL OR ${t.driveRoleId} IS NOT NULL)`,
    ),
    check(
      'chk_verified_offers_comp_present',
      sql`${t.annualCtcInr} IS NOT NULL OR ${t.monthlyStipendInr} IS NOT NULL`,
    ),
    check(
      'chk_verified_offers_ctc_nonneg',
      sql`${t.annualCtcInr} IS NULL OR (${t.annualCtcInr} >= 0 AND ${t.annualCtcInr} <> 'NaN'::numeric)`,
    ),
    check(
      'chk_verified_offers_stipend_nonneg',
      sql`${t.monthlyStipendInr} IS NULL OR (${t.monthlyStipendInr} >= 0 AND ${t.monthlyStipendInr} <> 'NaN'::numeric)`,
    ),
    check(
      'chk_verified_offers_prefinal_origin',
      sql`${t.isPrefinalPpo} = (${t.offerOrigin} = 'PRE_FINAL_YEAR_PPO')`,
    ),
    check(
      'chk_verified_offers_nonempty_refs',
      sql`char_length(btrim(${t.evidenceRef})) > 0 AND char_length(btrim(${t.writebackIdempotencyKey})) > 0`,
    ),
    check(
      'chk_verified_offers_revoke_reason',
      sql`${t.verificationStatus} <> 'REVOKED_WITH_REASON' OR (${t.revokedAt} IS NOT NULL AND char_length(btrim(coalesce(${t.revokeReason}, ''))) > 0)`,
    ),
    check('chk_verified_offers_version_pos', sql`${t.version} >= 1`),
  ],
);
