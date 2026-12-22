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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  appSchema,
  programmeTypeEnum,
  registrationStatusEnum,
  roleCodeEnum,
  seasonStatusEnum,
  tzTimestamp,
  userStatusEnum,
} from './common.js';

/**
 * Placement seasons (keeps Q19 rollover/archiving policies open).
 */
export const placementSeasons = appSchema.table(
  'placement_seasons',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: seasonStatusEnum('status').notNull().default('DRAFT'),
    startsAt: tzTimestamp('starts_at').notNull(),
    endsAt: tzTimestamp('ends_at').notNull(),
    academicChangeSeq: integer('academic_change_seq').notNull().default(0),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_placement_seasons_code').on(t.code),
    check('chk_placement_seasons_dates', sql`${t.endsAt} > ${t.startsAt}`),
    check(
      'chk_placement_seasons_code_nonempty',
      sql`char_length(btrim(${t.code})) > 0`,
    ),
    check('chk_placement_seasons_acad_seq_nonneg', sql`${t.academicChangeSeq} >= 0`),
  ],
);

/**
 * Canonical user identity table (one row per human, e.g., USR-S11 serves both
 * Student S11 and Coordinator C01 contexts without duplicating identities).
 */
export const users = appSchema.table(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    canonicalCode: text('canonical_code').notNull(),
    fullName: text('full_name').notNull(),
    institutionalEmail: text('institutional_email').notNull(),
    isSyntheticDemo: boolean('is_synthetic_demo').notNull().default(false),
    status: userStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_users_canonical_code').on(t.canonicalCode),
    unique('uq_users_institutional_email').on(t.institutionalEmail),
    check(
      'chk_users_email_lowercase',
      sql`${t.institutionalEmail} = lower(btrim(${t.institutionalEmail})) AND position('@' in ${t.institutionalEmail}) > 1`,
    ),
    check('chk_users_full_name_len', sql`char_length(btrim(${t.fullName})) BETWEEN 1 AND 150`),
  ],
);

/**
 * External OIDC identity bindings keyed strictly on (idp_issuer, idp_subject)
 * per docs/ARCHITECTURE.md §4.4 (Q09 pending confirmation).
 * Never binds on `sub` alone or email regex matching.
 */
export const externalIdentities = appSchema.table(
  'external_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    idpIssuer: text('idp_issuer').notNull(),
    idpSubject: text('idp_subject').notNull(),
    idpTenantId: text('idp_tenant_id'),
    idpObjectId: text('idp_object_id'),
    hostedDomain: text('hosted_domain'),
    emailVerified: boolean('email_verified').notNull().default(false),
    boundByUserId: uuid('bound_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    boundAt: tzTimestamp('bound_at').notNull().default(sql`clock_timestamp()`),
    revokedAt: tzTimestamp('revoked_at'),
  },
  (t) => [
    unique('uq_external_identities_issuer_subject').on(t.idpIssuer, t.idpSubject),
    uniqueIndex('uq_external_identities_active_user_issuer')
      .on(t.userId, t.idpIssuer)
      .where(sql`${t.revokedAt} IS NULL`),
    check(
      'chk_external_identities_nonempty',
      sql`char_length(btrim(${t.idpIssuer})) > 0 AND char_length(btrim(${t.idpSubject})) > 0`,
    ),
  ],
);

/**
 * Server-side PostgreSQL sessions storing only SHA-256 digests of cookie tokens.
 * `active_role_context` enforces explicit Student vs Coordinator vs Admin separation.
 */
export const sessions = appSchema.table(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenSha256: text('token_sha256').notNull(),
    activeRoleContext: roleCodeEnum('active_role_context').notNull(),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    lastSeenAt: tzTimestamp('last_seen_at').notNull().default(sql`clock_timestamp()`),
    expiresAt: tzTimestamp('expires_at').notNull(),
    revokedAt: tzTimestamp('revoked_at'),
  },
  (t) => [
    unique('uq_sessions_token_sha256').on(t.tokenSha256),
    index('idx_sessions_user_active')
      .on(t.userId, t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL`),
    check('chk_sessions_expiry', sql`${t.expiresAt} > ${t.createdAt}`),
    check('chk_sessions_token_hash_len', sql`char_length(${t.tokenSha256}) = 64`),
  ],
);

/**
 * Explicit RBAC role assignments (global ADMIN has season_id NULL;
 * STUDENT/COORDINATOR are season-scoped). Revocation retains audit history.
 */
export const userRoleAssignments = appSchema.table(
  'user_role_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    seasonId: uuid('season_id').references(() => placementSeasons.id, {
      onDelete: 'restrict',
    }),
    role: roleCodeEnum('role').notNull(),
    canCreateDrives: boolean('can_create_drives').notNull().default(false),
    assignedByUserId: uuid('assigned_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    assignedAt: tzTimestamp('assigned_at').notNull().default(sql`clock_timestamp()`),
    revokedAt: tzTimestamp('revoked_at'),
    revokeReason: text('revoke_reason'),
  },
  (t) => [
    uniqueIndex('uq_user_roles_active_season')
      .on(t.userId, t.seasonId, t.role)
      .where(sql`${t.seasonId} IS NOT NULL AND ${t.revokedAt} IS NULL`),
    uniqueIndex('uq_user_roles_active_global')
      .on(t.userId, t.role)
      .where(sql`${t.seasonId} IS NULL AND ${t.revokedAt} IS NULL`),
    check(
      'chk_user_roles_season_scope',
      sql`(${t.role} = 'ADMIN') OR (${t.seasonId} IS NOT NULL)`,
    ),
    check(
      'chk_user_roles_create_drives_only_staff',
      sql`NOT ${t.canCreateDrives} OR ${t.role} IN ('COORDINATOR', 'ADMIN')`,
    ),
  ],
);

/**
 * One canonical student registration / cohort membership per (season_id, user_id)
 * and per (season_id, roll_number). Roll number is strictly text (leading-zero safe).
 */
export const seasonMemberships = appSchema.table(
  'season_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id')
      .notNull()
      .references(() => placementSeasons.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    rollNumber: text('roll_number').notNull(),
    programmeType: programmeTypeEnum('programme_type').notNull(),
    programmeBranch: text('programme_branch').notNull(),
    registrationStatus: registrationStatusEnum('registration_status')
      .notNull()
      .default('COHORT_PRELOADED'),
    currentResumeUrl: text('current_resume_url'),
    draftSavedAt: tzTimestamp('draft_saved_at'),
    registeredAt: tzTimestamp('registered_at'),
    registrationReceiptCode: text('registration_receipt_code'),
    registrationIdempotencyKey: text('registration_idempotency_key'),
    registrationPayloadSha256: text('registration_payload_sha256'),
    registrationConfirmedAt: tzTimestamp('registration_confirmed_at'),
    registrationReceiptSnapshot: jsonb('registration_receipt_snapshot').$type<Record<string, unknown> | null>(),
    version: integer('version').notNull().default(1),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
    updatedAt: tzTimestamp('updated_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('uq_season_memberships_season_user').on(t.seasonId, t.userId),
    unique('uq_season_memberships_season_roll').on(t.seasonId, t.rollNumber),
    unique('uq_season_memberships_season_id').on(t.seasonId, t.id),
    uniqueIndex('uq_season_memberships_receipt_code')
      .on(t.registrationReceiptCode)
      .where(sql`${t.registrationReceiptCode} IS NOT NULL`),
    uniqueIndex('uq_season_memberships_season_idem_key')
      .on(t.seasonId, t.registrationIdempotencyKey)
      .where(sql`${t.registrationIdempotencyKey} IS NOT NULL`),
    index('idx_season_memberships_status').on(t.seasonId, t.registrationStatus),
    check(
      'chk_season_memberships_roll_text_safe',
      sql`${t.rollNumber} = btrim(upper(${t.rollNumber})) AND char_length(${t.rollNumber}) BETWEEN 1 AND 40 AND ${t.rollNumber} !~ '^[=+\\-@\\t\\r]'`,
    ),
    check(
      'chk_season_memberships_resume_https',
      sql`${t.currentResumeUrl} IS NULL OR (${t.currentResumeUrl} ~ '^https://' AND char_length(${t.currentResumeUrl}) <= 2048)`,
    ),
    check(
      'chk_season_memberships_submitted_complete',
      sql`${t.registrationStatus} NOT IN ('VERIFIED_ACTIVE', 'PENDING_VERIFY') OR ${t.registeredAt} IS NOT NULL`,
    ),
    check(
      'chk_season_memberships_idem_pair',
      sql`(${t.registrationIdempotencyKey} IS NULL) = (${t.registrationPayloadSha256} IS NULL)`,
    ),
    check(
      'chk_season_memberships_idem_hash_len',
      sql`${t.registrationPayloadSha256} IS NULL OR char_length(${t.registrationPayloadSha256}) = 64`,
    ),
    check(
      'chk_season_memberships_receipt_safe',
      sql`${t.registrationReceiptCode} IS NULL OR (char_length(btrim(${t.registrationReceiptCode})) BETWEEN 6 AND 64 AND ${t.registrationReceiptCode} !~ '^[=+\\-@\\t\\r]')`,
    ),
    check(
      'chk_season_memberships_snapshot_object',
      sql`${t.registrationReceiptSnapshot} IS NULL OR jsonb_typeof(${t.registrationReceiptSnapshot}) = 'object'`,
    ),
    check('chk_season_memberships_version_pos', sql`${t.version} >= 1`),
  ],
);

/**
 * Append-only version history for student-managed resume URLs (`Task 4.4`).
 * Separate from immutable `registration_receipt_snapshot` and `application_versions`.
 * Preserves `Q14` pending (URL reference only; NOT immutable external PDF storage).
 * Protected by DB trigger `app.prevent_mutation()`.
 */
export const resumeLinkVersions = appSchema.table(
  'resume_link_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seasonId: uuid('season_id').notNull(),
    seasonMembershipId: uuid('season_membership_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    resumeUrl: text('resume_url'),
    linkType: text('link_type').notNull(),
    displayLabel: text('display_label'),
    changeSource: text('change_source').notNull(),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key'),
    payloadSha256: text('payload_sha256'),
    createdAt: tzTimestamp('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    foreignKey({
      name: 'fk_resume_versions_season_member',
      columns: [t.seasonId, t.seasonMembershipId],
      foreignColumns: [seasonMemberships.seasonId, seasonMemberships.id],
    }).onDelete('restrict'),
    unique('uq_resume_versions_member_ver').on(t.seasonMembershipId, t.versionNumber),
    uniqueIndex('uq_resume_versions_idem_key')
      .on(t.seasonMembershipId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index('idx_resume_versions_season_member_created').on(
      t.seasonId,
      t.seasonMembershipId,
      t.versionNumber,
    ),
    check('chk_resume_versions_ver_pos', sql`${t.versionNumber} >= 1`),
    check(
      'chk_resume_versions_url_https',
      sql`${t.resumeUrl} IS NULL OR (${t.resumeUrl} ~ '^https://' AND char_length(${t.resumeUrl}) <= 2048)`,
    ),
    check(
      'chk_resume_versions_link_type',
      sql`${t.linkType} IN ('GOOGLE_DRIVE_FILE','GOOGLE_DOCS','GOOGLE_DRIVE_FOLDER','DIRECT_PDF_URL','OTHER_HTTPS_LINK','CLEARED')`,
    ),
    check(
      'chk_resume_versions_url_type_consistent',
      sql`(${t.linkType} = 'CLEARED' AND ${t.resumeUrl} IS NULL) OR (${t.linkType} <> 'CLEARED' AND ${t.resumeUrl} IS NOT NULL)`,
    ),
    check(
      'chk_resume_versions_change_source',
      sql`${t.changeSource} IN ('REGISTRATION_DRAFT','REGISTRATION_SUBMIT','PROFILE_UPDATE','PROFILE_CLEARED','SEED_BACKFILL')`,
    ),
    check(
      'chk_resume_versions_label_len',
      sql`${t.displayLabel} IS NULL OR char_length(btrim(${t.displayLabel})) BETWEEN 1 AND 80`,
    ),
    check(
      'chk_resume_versions_idem_pair',
      sql`(${t.idempotencyKey} IS NULL) = (${t.payloadSha256} IS NULL)`,
    ),
    check(
      'chk_resume_versions_idem_hash_len',
      sql`${t.payloadSha256} IS NULL OR char_length(${t.payloadSha256}) = 64`,
    ),
  ],
);
