import { pgSchema, timestamp } from 'drizzle-orm/pg-core';

/**
 * Dedicated `app` schema owned exclusively by `portal_migrator`.
 * Runtime roles (`portal_app`, `portal_worker`, `portal_readonly_audit`)
 * have USAGE only on `app` and zero DDL privileges anywhere.
 * `pgboss` lives in its own separate schema managed solely by `portal_migrator`.
 */
export const appSchema = pgSchema('app');

/**
 * Standard PostgreSQL timestamptz column helper defaulting to authoritative
 * `clock_timestamp()` (never `now()`/`transaction_timestamp()`) so absolute
 * UTC instants are always captured without timezone stripping.
 */
export function tzTimestamp(name: string) {
  return timestamp(name, { withTimezone: true, mode: 'date' });
}

/* -------------------------------------------------------------------------- */
/* Identity, Season & RBAC Enums                                              */
/* -------------------------------------------------------------------------- */

export const seasonStatusEnum = appSchema.enum('season_status', [
  'DRAFT',
  'OPEN',
  'ARCHIVING',
  'ARCHIVED',
]);

export const userStatusEnum = appSchema.enum('user_status', [
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
]);

export const roleCodeEnum = appSchema.enum('role_code', [
  'STUDENT',
  'COORDINATOR',
  'ADMIN',
]);

export const actingRoleContextEnum = appSchema.enum('acting_role_context', [
  'STUDENT',
  'COORDINATOR',
  'ADMIN',
  'SYSTEM_WORKER',
]);

export const programmeTypeEnum = appSchema.enum('programme_type', [
  'B_TECH',
  'M_TECH',
]);

export const registrationStatusEnum = appSchema.enum('registration_status', [
  'COHORT_PRELOADED',
  'DRAFT',
  'VERIFIED_ACTIVE',
  'PENDING_VERIFY',
]);

/* -------------------------------------------------------------------------- */
/* Academic Records, Bonafide & Writeback Enums                               */
/* -------------------------------------------------------------------------- */

export const scoreScaleEnum = appSchema.enum('score_scale', [
  'PERCENTAGE',
  'CGPA_10',
  'CGPA_4',
]);

export const bonafideStatusEnum = appSchema.enum('bonafide_status', [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED',
]);

export const academicCorrectionStatusEnum = appSchema.enum(
  'academic_correction_status',
  [
    'SUBMITTED',
    'APPROVED_PENDING_REGISTER_SYNC',
    'RECONCILED_WITH_REGISTER',
    'REJECTED',
    'SUPERSEDED_STALE',
  ],
);

export const registerSyncBatchStatusEnum = appSchema.enum(
  'register_sync_batch_status',
  ['STAGED_PREVIEW', 'CONFIRMED', 'REJECTED', 'CANCELLED'],
);

export const writebackEntityTypeEnum = appSchema.enum('writeback_entity_type', [
  'ACADEMIC_CORRECTION',
  'VERIFIED_OFFER',
  'OFFER_REVOCATION',
]);

export const writebackStatusEnum = appSchema.enum('writeback_status', [
  'PENDING_WRITEBACK',
  'DISPATCHED_UNACKNOWLEDGED',
  'RECONCILED_ACKNOWLEDGED',
  'CONFLICT_REJECTED',
  'RECONCILE_REQUIRED',
]);

/* -------------------------------------------------------------------------- */
/* Drive, Role & Round Enums                                                  */
/* -------------------------------------------------------------------------- */

export const driveStatusEnum = appSchema.enum('drive_status', [
  'DRAFT',
  'PUBLISHED',
  'CANCELLED',
]);

export const driveAssignmentScopeEnum = appSchema.enum(
  'drive_assignment_scope',
  ['FULL_COORDINATOR', 'VIEW_ONLY'],
);

export const driveAssignmentStatusEnum = appSchema.enum(
  'drive_assignment_status',
  ['ACTIVE', 'LOCKED_CONFLICT_OF_INTEREST', 'REVOKED'],
);

export const driveRoleStatusEnum = appSchema.enum('drive_role_status', [
  'DRAFT',
  'PUBLISHED_OPEN',
  'CLOSED',
  'CANCELLED',
]);

/**
 * All four confirmed job types (docs/PLACED_HANDOFF.md §2.3).
 * Pre-final-year PPO origin is tracked separately via `is_prefinal_ppo` / `offer_origin`.
 */
export const jobTypeEnum = appSchema.enum('job_type', [
  'INTERNSHIP',
  'INTERNSHIP_PLUS_PPO',
  'FTE',
  'INTERNSHIP_PLUS_FTE',
]);

export const workModeEnum = appSchema.enum('work_mode', [
  'ONSITE',
  'HYBRID',
  'REMOTE',
]);

export const compensationDisclosureStatusEnum = appSchema.enum(
  'compensation_disclosure_status',
  ['NOT_SET', 'DISCLOSED', 'UNDISCLOSED'],
);

export const driveDocumentCategoryEnum = appSchema.enum(
  'drive_document_category',
  ['JD', 'COMPENSATION_SHEET', 'PROCESS_NOTES', 'SUPPORTING', 'OTHER'],
);

export const driveDocumentVisibilityEnum = appSchema.enum(
  'drive_document_visibility',
  ['STUDENT_VISIBLE', 'INTERNAL_ONLY'],
);

export const driveDocumentStatusEnum = appSchema.enum(
  'drive_document_status',
  ['ACTIVE', 'ARCHIVED'],
);

export const reconfirmationStatusEnum = appSchema.enum(
  'reconfirmation_status',
  ['NOT_REQUIRED', 'PENDING', 'CONFIRMED', 'EXPIRED'],
);

export const offerOriginEnum = appSchema.enum('offer_origin', [
  'ON_CAMPUS_CURRENT_SEASON',
  'PRE_FINAL_YEAR_PPO',
  'OFF_CAMPUS_VERIFIED',
]);

export const questionFieldTypeEnum = appSchema.enum('question_field_type', [
  'TEXT',
  'URL',
  'SELECT',
  'MULTI_SELECT',
  'BOOLEAN',
  'NUMBER',
]);

export const roundTypeEnum = appSchema.enum('round_type', [
  'SCREENING',
  'ASSESSMENT',
  'INTERMEDIATE',
  'FINAL',
  'HR',
]);

export const roundStatusEnum = appSchema.enum('round_status', [
  'CONFIGURED',
  'STAGED',
  'PUBLISHED',
  'CORRECTED_SUPERSEDED',
  'CANCELLED',
]);

/* -------------------------------------------------------------------------- */
/* Eligibility & PlaceD Handoff Enums                                         */
/* -------------------------------------------------------------------------- */

export const handoffProducerEnum = appSchema.enum('handoff_producer', [
  'MANUAL_EXCEL',
  'PLACED',
]);

export const handoffRunStatusEnum = appSchema.enum('handoff_run_status', [
  'STAGED_PREVIEW',
  'APPROVED',
  'REJECTED_ERRORS',
  'SUPERSEDED',
  'NO_CHANGES_DETECTED',
]);

export const handoffVerdictEnum = appSchema.enum('handoff_verdict', [
  'ELIGIBLE',
  'NEEDS_REVIEW',
  'INELIGIBLE',
]);

export const eligibilityValidationOutcomeEnum = appSchema.enum(
  'eligibility_validation_outcome',
  [
    'MATCHED_ELIGIBLE',
    'DUPLICATE_IN_FILE',
    'UNKNOWN_ROLL_NUMBER',
    'MALFORMED_IDENTIFIER',
    'UNREGISTERED_OR_UNVERIFIED',
    'AMBIGUOUS_MATCH',
    'WRONG_SEASON',
    'WRONG_DRIVE',
    'WRONG_ROLE',
    'OMITTED_FROM_NEW_LIST',
    'SELF_CONFLICT_BLOCKED',
  ],
);

export const rosterEntryStatusEnum = appSchema.enum('roster_entry_status', [
  'ELIGIBLE_APPROVED',
  'ELIGIBLE_FLAGGED_FOR_REVIEW',
  'ELIGIBLE_REMOVED_WITH_REASON',
  'NEEDS_REVIEW',
  'INELIGIBLE_INTERNAL',
]);

export const eligibilityAppealStatusEnum = appSchema.enum(
  'eligibility_appeal_status',
  [
    'SUBMITTED',
    'LATE_PENDING_POLICY',
    'APPROVED',
    'APPROVED_POST_CLOSE_NO_REOPEN',
    'REJECTED',
  ],
);

/* -------------------------------------------------------------------------- */
/* Application, Round Result, Participation & Offer Enums                     */
/* -------------------------------------------------------------------------- */

export const applicationStatusEnum = appSchema.enum('application_status', [
  'DRAFT',
  'SUBMITTED',
  'AMENDED',
  'LOCKED_CLOSED',
  'CANCELLED_BY_DRIVE',
]);

export const completedRoundOutcomeEnum = appSchema.enum(
  'completed_round_outcome',
  [
    'PENDING_UNREPORTED',
    'QUALIFIED_FOR_NEXT',
    'SELECTED_IN_FINAL',
    'UNSUCCESSFUL',
    'CANCELLED',
  ],
);

export const participationStatusEnum = appSchema.enum('participation_status', [
  'AWAITING_REPLY',
  'CONFIRMED',
  'WITHDRAWN',
  'CANCELLED_BY_DRIVE',
]);

export const selectionStatusEnum = appSchema.enum('selection_status', [
  'SELECTED_UNVERIFIED',
  'CONVERTED_TO_OFFER',
  'RESCINDED_WITH_REASON',
]);

export const offerVerificationStatusEnum = appSchema.enum(
  'offer_verification_status',
  ['VERIFIED_PENDING_WRITEBACK', 'RECONCILED_ACKNOWLEDGED', 'REVOKED_WITH_REASON'],
);

/* -------------------------------------------------------------------------- */
/* Notification & Delivery Attempt Enums                                      */
/* -------------------------------------------------------------------------- */

export const notificationBatchTypeEnum = appSchema.enum(
  'notification_batch_type',
  [
    'TARGETED_INVITE',
    'GENERAL_ANNOUNCEMENT',
    'ROUND_OUTCOME',
    'PARTICIPATION_REMINDER',
    'DRIVE_CANCELLATION',
    'CORRECTION_SUPERSEDE',
  ],
);

export const notificationBatchStatusEnum = appSchema.enum(
  'notification_batch_status',
  ['PREVIEW', 'CONFIRMED_ENQUEUED', 'CANCELLED'],
);

export const notificationChannelEnum = appSchema.enum('notification_channel', [
  'IN_APP',
  'EMAIL',
]);

export const logicalNotificationStatusEnum = appSchema.enum(
  'logical_notification_status',
  [
    'IN_APP_PUBLISHED',
    'PENDING_DISPATCH',
    'IN_FLIGHT',
    'ACCEPTED_BY_PROVIDER',
    'DELIVERY_CONFIRMED',
    'BOUNCED_AFTER_ACCEPT',
    'DELIVERY_FAILED',
    'UNCERTAIN_NEEDS_RECONCILE',
    'CANCELLED_OBSOLETE',
  ],
);

export const deliveryAttemptStatusEnum = appSchema.enum(
  'delivery_attempt_status',
  [
    'IN_FLIGHT',
    'ACCEPTED_BY_PROVIDER',
    'TRANSIENT_FAILED',
    'FAILED_RETRY_EXHAUSTED',
    'UNCERTAIN_NEEDS_RECONCILE',
    'BOUNCED_AFTER_ACCEPT',
    'DELIVERY_CONFIRMED',
  ],
);
