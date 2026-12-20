import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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
  deliveryAttemptStatusEnum,
  logicalNotificationStatusEnum,
  notificationBatchStatusEnum,
  notificationBatchTypeEnum,
  notificationChannelEnum,
  tzTimestamp,
} from './common.js';
import { driveRoles, drives } from './drives.js';
import { placementSeasons, users } from './identity.js';

/**
 * Audience preview & confirmed send batch header — explicitly records recipient
 * count separately from channel-specific `in_app_count` and `email_count`.
 */
export const notificationBatches = appSchema.table(
  'notification_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driveRoleId: uuid('drive_role_id').references(() => driveRoles.id, {
      onDelete: 'restrict',
    }),
    batchType: notificationBatchTypeEnum('batch_type').notNull(),
    audienceRosterRevisionNo: integer('audience_roster_revision_no'),
    recipientCount: integer('recipient_count').notNull(),
    inAppCount: integer('in_app_count').notNull().default(0),
    emailCount: integer('email_count').notNull().default(0),
    previewTokenSha256: text('preview_token_sha256').notNull(),
    confirmedByUserId: uuid('confirmed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    confirmedAt: tzTimestamp('confirmed_at'),
    status: notificationBatchStatusEnum('status').notNull().default('PREVIEW'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check(
      'chk_notification_batches_counts_nonneg',
      sql`${t.recipientCount} >= 0 AND ${t.inAppCount} >= 0 AND ${t.emailCount} >= 0`,
    ),
    check(
      'chk_notification_batches_confirm_complete',
      sql`${t.status} <> 'CONFIRMED_ENQUEUED' OR (${t.confirmedByUserId} IS NOT NULL AND ${t.confirmedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Stable logical notification identity across retries, separately scoped by channel.
 * Enforces `idempotency_key` uniqueness + `payload_sha256` validation
 * (WORKFLOWS.md §3.8, ARCHITECTURE.md §4.3 — use ON CONFLICT DO NOTHING / savepoints).
 */
export const logicalNotifications = appSchema.table(
  'logical_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id').references(() => notificationBatches.id, {
      onDelete: 'restrict',
    }),
    businessEventId: text('business_event_id').notNull(),
    eventType: text('event_type').notNull(),
    eventRevision: integer('event_revision').notNull().default(1),
    recipientUserId: uuid('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    channel: notificationChannelEnum('channel').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    payloadSha256: text('payload_sha256').notNull(),
    isGeneralAnnouncement: boolean('is_general_announcement')
      .notNull()
      .default(false),
    subjectTemplateKey: text('subject_template_key').notNull(),
    safeBodyPreview: text('safe_body_preview').notNull(),
    status: logicalNotificationStatusEnum('status').notNull(),
    claimedByWorkerId: text('claimed_by_worker_id'),
    leaseExpiresAt: tzTimestamp('lease_expires_at'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxRetries: integer('max_retries').notNull().default(5),
    providerMessageId: text('provider_message_id'),
    supersededAt: tzTimestamp('superseded_at'),
    readAt: tzTimestamp('read_at'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_logical_notifications_idempotency').on(t.idempotencyKey),
    index('idx_logical_notifications_inbox').on(
      t.recipientUserId,
      t.channel,
      t.createdAt,
    ),
    index('idx_logical_notifications_worker_sweep')
      .on(t.status, t.leaseExpiresAt)
      .where(
        sql`${t.channel} = 'EMAIL' AND ${t.status} IN ('PENDING_DISPATCH', 'IN_FLIGHT', 'UNCERTAIN_NEEDS_RECONCILE')`,
      ),
    check('chk_logical_notifications_rev_pos', sql`${t.eventRevision} >= 1`),
    check(
      'chk_logical_notifications_retries',
      sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= ${t.maxRetries}`,
    ),
    check(
      'chk_logical_notifications_payload_hash_len',
      sql`char_length(${t.payloadSha256}) = 64`,
    ),
    check(
      'chk_logical_notifications_channel_status',
      sql`(${t.channel} = 'IN_APP' AND ${t.status} IN ('IN_APP_PUBLISHED', 'CANCELLED_OBSOLETE')) OR (${t.channel} = 'EMAIL' AND ${t.status} <> 'IN_APP_PUBLISHED')`,
    ),
  ],
);

/**
 * Per-attempt delivery audit row (distinguishes provider acceptance from confirmed
 * delivery, tracks transient failures and uncertain crash states without blind retries).
 */
export const deliveryAttempts = appSchema.table(
  'delivery_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    logicalNotificationId: uuid('logical_notification_id')
      .notNull()
      .references(() => logicalNotifications.id, { onDelete: 'restrict' }),
    attemptNo: integer('attempt_no').notNull(),
    outboundMessageId: text('outbound_message_id').notNull(),
    status: deliveryAttemptStatusEnum('status').notNull().default('IN_FLIGHT'),
    providerResponseCode: text('provider_response_code'),
    providerMessageId: text('provider_message_id'),
    errorSummaryRedacted: text('error_summary_redacted'),
    startedAt: tzTimestamp('started_at').notNull().default(sql`clock_timestamp()`),
    finishedAt: tzTimestamp('finished_at'),
  },
  (t) => [
    unique('uq_delivery_attempts_notif_no').on(
      t.logicalNotificationId,
      t.attemptNo,
    ),
    unique('uq_delivery_attempts_outbound_msg_id').on(t.outboundMessageId),
    check('chk_delivery_attempts_no_pos', sql`${t.attemptNo} >= 1`),
    check(
      'chk_delivery_attempts_accept_msg_id',
      sql`${t.status} <> 'ACCEPTED_BY_PROVIDER' OR char_length(btrim(coalesce(${t.providerMessageId}, ''))) > 0`,
    ),
    check(
      'chk_delivery_attempts_finished_ts',
      sql`${t.status} NOT IN ('ACCEPTED_BY_PROVIDER', 'TRANSIENT_FAILED', 'FAILED_RETRY_EXHAUSTED', 'BOUNCED_AFTER_ACCEPT', 'DELIVERY_CONFIRMED') OR ${t.finishedAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Append-only, redacted audit event log.
 * Protected at BOTH the role layer (no UPDATE/DELETE grant for runtime roles)
 * AND trigger layer (`app.prevent_mutation()` rejects UPDATE/DELETE unconditionally).
 */
export const auditEvents = appSchema.table(
  'audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id').references(() => placementSeasons.id, {
      onDelete: 'restrict',
    }),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    actingRoleContext: actingRoleContextEnum('acting_role_context').notNull(),
    effectiveDriveId: uuid('effective_drive_id').references(() => drives.id, {
      onDelete: 'restrict',
    }),
    targetStudentUserId: uuid('target_student_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    reason: text('reason'),
    metadataRedacted: jsonb('metadata_redacted')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    requestId: text('request_id'),
    occurredAt: tzTimestamp('occurred_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    index('idx_audit_events_occurred').on(t.occurredAt),
    index('idx_audit_events_entity').on(t.entityType, t.entityId),
    index('idx_audit_events_target').on(t.targetStudentUserId, t.occurredAt),
  ],
);
