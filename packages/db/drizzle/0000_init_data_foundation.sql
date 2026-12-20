CREATE SCHEMA IF NOT EXISTS "app";
--> statement-breakpoint
CREATE TYPE "app"."academic_correction_status" AS ENUM('SUBMITTED', 'APPROVED_PENDING_REGISTER_SYNC', 'RECONCILED_WITH_REGISTER', 'REJECTED');--> statement-breakpoint
CREATE TYPE "app"."acting_role_context" AS ENUM('STUDENT', 'COORDINATOR', 'ADMIN', 'SYSTEM_WORKER');--> statement-breakpoint
CREATE TYPE "app"."application_status" AS ENUM('DRAFT', 'SUBMITTED', 'AMENDED', 'LOCKED_CLOSED', 'CANCELLED_BY_DRIVE');--> statement-breakpoint
CREATE TYPE "app"."bonafide_status" AS ENUM('NOT_SUBMITTED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "app"."completed_round_outcome" AS ENUM('PENDING_UNREPORTED', 'QUALIFIED_FOR_NEXT', 'SELECTED_IN_FINAL', 'UNSUCCESSFUL', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."delivery_attempt_status" AS ENUM('IN_FLIGHT', 'ACCEPTED_BY_PROVIDER', 'TRANSIENT_FAILED', 'FAILED_RETRY_EXHAUSTED', 'UNCERTAIN_NEEDS_RECONCILE', 'BOUNCED_AFTER_ACCEPT', 'DELIVERY_CONFIRMED');--> statement-breakpoint
CREATE TYPE "app"."drive_assignment_scope" AS ENUM('FULL_COORDINATOR', 'VIEW_ONLY');--> statement-breakpoint
CREATE TYPE "app"."drive_assignment_status" AS ENUM('ACTIVE', 'LOCKED_CONFLICT_OF_INTEREST', 'REVOKED');--> statement-breakpoint
CREATE TYPE "app"."drive_role_status" AS ENUM('DRAFT', 'PUBLISHED_OPEN', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."drive_status" AS ENUM('DRAFT', 'PUBLISHED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."eligibility_appeal_status" AS ENUM('SUBMITTED', 'LATE_PENDING_POLICY', 'APPROVED', 'APPROVED_POST_CLOSE_NO_REOPEN', 'REJECTED');--> statement-breakpoint
CREATE TYPE "app"."eligibility_validation_outcome" AS ENUM('MATCHED_ELIGIBLE', 'DUPLICATE_IN_FILE', 'UNKNOWN_ROLL_NUMBER', 'MALFORMED_IDENTIFIER', 'UNREGISTERED_OR_UNVERIFIED', 'AMBIGUOUS_MATCH', 'WRONG_SEASON', 'WRONG_DRIVE', 'WRONG_ROLE', 'OMITTED_FROM_NEW_LIST', 'SELF_CONFLICT_BLOCKED');--> statement-breakpoint
CREATE TYPE "app"."handoff_producer" AS ENUM('MANUAL_EXCEL', 'PLACED');--> statement-breakpoint
CREATE TYPE "app"."handoff_run_status" AS ENUM('STAGED_PREVIEW', 'APPROVED', 'REJECTED_ERRORS', 'SUPERSEDED', 'NO_CHANGES_DETECTED');--> statement-breakpoint
CREATE TYPE "app"."handoff_verdict" AS ENUM('ELIGIBLE', 'NEEDS_REVIEW', 'INELIGIBLE');--> statement-breakpoint
CREATE TYPE "app"."job_type" AS ENUM('INTERNSHIP', 'INTERNSHIP_PLUS_PPO', 'FTE', 'INTERNSHIP_PLUS_FTE');--> statement-breakpoint
CREATE TYPE "app"."logical_notification_status" AS ENUM('IN_APP_PUBLISHED', 'PENDING_DISPATCH', 'IN_FLIGHT', 'ACCEPTED_BY_PROVIDER', 'DELIVERY_CONFIRMED', 'BOUNCED_AFTER_ACCEPT', 'DELIVERY_FAILED', 'UNCERTAIN_NEEDS_RECONCILE', 'CANCELLED_OBSOLETE');--> statement-breakpoint
CREATE TYPE "app"."notification_batch_status" AS ENUM('PREVIEW', 'CONFIRMED_ENQUEUED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."notification_batch_type" AS ENUM('TARGETED_INVITE', 'GENERAL_ANNOUNCEMENT', 'ROUND_OUTCOME', 'PARTICIPATION_REMINDER', 'DRIVE_CANCELLATION', 'CORRECTION_SUPERSEDE');--> statement-breakpoint
CREATE TYPE "app"."notification_channel" AS ENUM('IN_APP', 'EMAIL');--> statement-breakpoint
CREATE TYPE "app"."offer_origin" AS ENUM('ON_CAMPUS_CURRENT_SEASON', 'PRE_FINAL_YEAR_PPO', 'OFF_CAMPUS_VERIFIED');--> statement-breakpoint
CREATE TYPE "app"."offer_verification_status" AS ENUM('VERIFIED_PENDING_WRITEBACK', 'RECONCILED_ACKNOWLEDGED', 'REVOKED_WITH_REASON');--> statement-breakpoint
CREATE TYPE "app"."participation_status" AS ENUM('AWAITING_REPLY', 'CONFIRMED', 'WITHDRAWN', 'CANCELLED_BY_DRIVE');--> statement-breakpoint
CREATE TYPE "app"."programme_type" AS ENUM('B_TECH', 'M_TECH');--> statement-breakpoint
CREATE TYPE "app"."question_field_type" AS ENUM('TEXT', 'URL', 'SELECT', 'MULTI_SELECT', 'BOOLEAN', 'NUMBER');--> statement-breakpoint
CREATE TYPE "app"."register_sync_batch_status" AS ENUM('STAGED_PREVIEW', 'CONFIRMED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."registration_status" AS ENUM('COHORT_PRELOADED', 'DRAFT', 'VERIFIED_ACTIVE', 'PENDING_VERIFY');--> statement-breakpoint
CREATE TYPE "app"."role_code" AS ENUM('STUDENT', 'COORDINATOR', 'ADMIN');--> statement-breakpoint
CREATE TYPE "app"."roster_entry_status" AS ENUM('ELIGIBLE_APPROVED', 'ELIGIBLE_FLAGGED_FOR_REVIEW', 'ELIGIBLE_REMOVED_WITH_REASON', 'NEEDS_REVIEW', 'INELIGIBLE_INTERNAL');--> statement-breakpoint
CREATE TYPE "app"."round_status" AS ENUM('CONFIGURED', 'STAGED', 'PUBLISHED', 'CORRECTED_SUPERSEDED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "app"."round_type" AS ENUM('SCREENING', 'ASSESSMENT', 'INTERMEDIATE', 'FINAL', 'HR');--> statement-breakpoint
CREATE TYPE "app"."score_scale" AS ENUM('PERCENTAGE', 'CGPA_10', 'CGPA_4');--> statement-breakpoint
CREATE TYPE "app"."season_status" AS ENUM('DRAFT', 'OPEN', 'ARCHIVING', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "app"."selection_status" AS ENUM('SELECTED_UNVERIFIED', 'CONVERTED_TO_OFFER', 'RESCINDED_WITH_REASON');--> statement-breakpoint
CREATE TYPE "app"."user_status" AS ENUM('ACTIVE', 'SUSPENDED', 'DEACTIVATED');--> statement-breakpoint
CREATE TYPE "app"."writeback_entity_type" AS ENUM('ACADEMIC_CORRECTION', 'VERIFIED_OFFER', 'OFFER_REVOCATION');--> statement-breakpoint
CREATE TYPE "app"."writeback_status" AS ENUM('PENDING_WRITEBACK', 'DISPATCHED_UNACKNOWLEDGED', 'RECONCILED_ACKNOWLEDGED', 'CONFLICT_REJECTED', 'RECONCILE_REQUIRED');--> statement-breakpoint
CREATE TABLE "app"."external_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"idp_issuer" text NOT NULL,
	"idp_subject" text NOT NULL,
	"idp_tenant_id" text,
	"idp_object_id" text,
	"hosted_domain" text,
	"email_verified" boolean DEFAULT false NOT NULL,
	"bound_by_user_id" uuid,
	"bound_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "uq_external_identities_issuer_subject" UNIQUE("idp_issuer","idp_subject"),
	CONSTRAINT "chk_external_identities_nonempty" CHECK (char_length(btrim("app"."external_identities"."idp_issuer")) > 0 AND char_length(btrim("app"."external_identities"."idp_subject")) > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."placement_seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"status" "app"."season_status" DEFAULT 'DRAFT' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_placement_seasons_code" UNIQUE("code"),
	CONSTRAINT "chk_placement_seasons_dates" CHECK ("app"."placement_seasons"."ends_at" > "app"."placement_seasons"."starts_at"),
	CONSTRAINT "chk_placement_seasons_code_nonempty" CHECK (char_length(btrim("app"."placement_seasons"."code")) > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."season_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"roll_number" text NOT NULL,
	"programme_type" "app"."programme_type" NOT NULL,
	"programme_branch" text NOT NULL,
	"registration_status" "app"."registration_status" DEFAULT 'COHORT_PRELOADED' NOT NULL,
	"current_resume_url" text,
	"registered_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_season_memberships_season_user" UNIQUE("season_id","user_id"),
	CONSTRAINT "uq_season_memberships_season_roll" UNIQUE("season_id","roll_number"),
	CONSTRAINT "uq_season_memberships_season_id" UNIQUE("season_id","id"),
	CONSTRAINT "chk_season_memberships_roll_text_safe" CHECK ("app"."season_memberships"."roll_number" = btrim(upper("app"."season_memberships"."roll_number")) AND char_length("app"."season_memberships"."roll_number") BETWEEN 1 AND 40 AND "app"."season_memberships"."roll_number" !~ '^[=+\-@\t\r]'),
	CONSTRAINT "chk_season_memberships_resume_https" CHECK ("app"."season_memberships"."current_resume_url" IS NULL OR ("app"."season_memberships"."current_resume_url" ~ '^https://' AND char_length("app"."season_memberships"."current_resume_url") <= 2048)),
	CONSTRAINT "chk_season_memberships_version_pos" CHECK ("app"."season_memberships"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_sha256" text NOT NULL,
	"active_role_context" "app"."role_code" NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "uq_sessions_token_sha256" UNIQUE("token_sha256"),
	CONSTRAINT "chk_sessions_expiry" CHECK ("app"."sessions"."expires_at" > "app"."sessions"."created_at"),
	CONSTRAINT "chk_sessions_token_hash_len" CHECK (char_length("app"."sessions"."token_sha256") = 64)
);
--> statement-breakpoint
CREATE TABLE "app"."user_role_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"season_id" uuid,
	"role" "app"."role_code" NOT NULL,
	"can_create_drives" boolean DEFAULT false NOT NULL,
	"assigned_by_user_id" uuid,
	"assigned_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoke_reason" text,
	CONSTRAINT "chk_user_roles_season_scope" CHECK (("app"."user_role_assignments"."role" = 'ADMIN') OR ("app"."user_role_assignments"."season_id" IS NOT NULL)),
	CONSTRAINT "chk_user_roles_create_drives_only_staff" CHECK (NOT "app"."user_role_assignments"."can_create_drives" OR "app"."user_role_assignments"."role" IN ('COORDINATOR', 'ADMIN'))
);
--> statement-breakpoint
CREATE TABLE "app"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_code" text NOT NULL,
	"full_name" text NOT NULL,
	"institutional_email" text NOT NULL,
	"is_synthetic_demo" boolean DEFAULT false NOT NULL,
	"status" "app"."user_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_users_canonical_code" UNIQUE("canonical_code"),
	CONSTRAINT "uq_users_institutional_email" UNIQUE("institutional_email"),
	CONSTRAINT "chk_users_email_lowercase" CHECK ("app"."users"."institutional_email" = lower(btrim("app"."users"."institutional_email")) AND position('@' in "app"."users"."institutional_email") > 1),
	CONSTRAINT "chk_users_full_name_len" CHECK (char_length(btrim("app"."users"."full_name")) BETWEEN 1 AND 150)
);
--> statement-breakpoint
CREATE TABLE "app"."academic_correction_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"field_name" text NOT NULL,
	"current_value_snapshot" text,
	"proposed_value" text NOT NULL,
	"reason" text NOT NULL,
	"evidence_ref" text,
	"status" "app"."academic_correction_status" DEFAULT 'SUBMITTED' NOT NULL,
	"reviewed_by_user_id" uuid,
	"review_reason" text,
	"reviewed_at" timestamp with time zone,
	"register_revision_acked" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chk_academic_correction_no_self_review" CHECK ("app"."academic_correction_requests"."reviewed_by_user_id" IS NULL OR "app"."academic_correction_requests"."reviewed_by_user_id" <> "app"."academic_correction_requests"."requested_by_user_id"),
	CONSTRAINT "chk_academic_correction_version_pos" CHECK ("app"."academic_correction_requests"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."academic_semester_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"programme_type" "app"."programme_type" NOT NULL,
	"semester_number" smallint NOT NULL,
	"cgpa_value" numeric(4, 2) NOT NULL,
	"register_revision" integer NOT NULL,
	"is_latest" boolean DEFAULT true NOT NULL,
	"verified_by_user_id" uuid,
	"verified_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_academic_sem_revision" UNIQUE("season_membership_id","programme_type","semester_number","register_revision"),
	CONSTRAINT "chk_academic_sem_number" CHECK ("app"."academic_semester_records"."semester_number" BETWEEN 1 AND 10),
	CONSTRAINT "chk_academic_sem_cgpa_bounds" CHECK ("app"."academic_semester_records"."cgpa_value" BETWEEN 0.00 AND 10.00),
	CONSTRAINT "chk_academic_sem_rev_pos" CHECK ("app"."academic_semester_records"."register_revision" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."placed_derived_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"policy_revision" text NOT NULL,
	"source_handoff_run_code" text,
	"legacy_min_eligible_ctc_raw" text,
	"blocking_offer_raw" text,
	"non_blocking_offer_raw" text,
	"eligible_for_internship_raw" text,
	"blocked_offer_limit_raw" text,
	"as_of" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."register_sync_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"source_revision" text NOT NULL,
	"file_sha256" text NOT NULL,
	"status" "app"."register_sync_batch_status" DEFAULT 'STAGED_PREVIEW' NOT NULL,
	"expected_base_revision" integer DEFAULT 0 NOT NULL,
	"preview_token_sha256" text,
	"staged_by_user_id" uuid NOT NULL,
	"confirmed_by_user_id" uuid,
	"summary_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"confirmed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "app"."student_profiles" (
	"season_membership_id" uuid PRIMARY KEY NOT NULL,
	"personal_email" text,
	"date_of_birth" date,
	"gender" text,
	"contact_number" text,
	"nationality" text,
	"permanent_address" text,
	"is_pwd" boolean,
	"has_active_backlog" boolean,
	"tenth_passing_year" smallint,
	"tenth_score" numeric(6, 2),
	"tenth_score_scale" "app"."score_scale",
	"tenth_board" text,
	"twelfth_passing_year" smallint,
	"twelfth_score" numeric(6, 2),
	"twelfth_score_scale" "app"."score_scale",
	"twelfth_board" text,
	"ug_branch" text,
	"ug_passing_year" smallint,
	"ug_institution_name" text,
	"ug_cgpa" numeric(5, 2),
	"ug_score_scale" "app"."score_scale",
	"post_ug_work_experience" text,
	"academic_gaps" smallint,
	"bonafide_status" "app"."bonafide_status" DEFAULT 'NOT_SUBMITTED' NOT NULL,
	"bonafide_evidence_ref" text,
	"bonafide_verified_by_user_id" uuid,
	"bonafide_verified_at" timestamp with time zone,
	"register_revision" integer DEFAULT 0 NOT NULL,
	"last_synced_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chk_student_profiles_tenth_year" CHECK ("app"."student_profiles"."tenth_passing_year" IS NULL OR "app"."student_profiles"."tenth_passing_year" BETWEEN 1995 AND 2100),
	CONSTRAINT "chk_student_profiles_twelfth_year" CHECK ("app"."student_profiles"."twelfth_passing_year" IS NULL OR ("app"."student_profiles"."twelfth_passing_year" BETWEEN 1997 AND 2102 AND ("app"."student_profiles"."tenth_passing_year" IS NULL OR "app"."student_profiles"."twelfth_passing_year" > "app"."student_profiles"."tenth_passing_year"))),
	CONSTRAINT "chk_student_profiles_tenth_score" CHECK ("app"."student_profiles"."tenth_score" IS NULL OR "app"."student_profiles"."tenth_score" >= 0),
	CONSTRAINT "chk_student_profiles_twelfth_score" CHECK ("app"."student_profiles"."twelfth_score" IS NULL OR "app"."student_profiles"."twelfth_score" >= 0),
	CONSTRAINT "chk_student_profiles_academic_gaps" CHECK ("app"."student_profiles"."academic_gaps" IS NULL OR "app"."student_profiles"."academic_gaps" >= 0),
	CONSTRAINT "chk_student_profiles_register_rev_nonneg" CHECK ("app"."student_profiles"."register_revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE "app"."writeback_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"writeback_idempotency_key" text NOT NULL,
	"season_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"entity_type" "app"."writeback_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"payload_delta" jsonb NOT NULL,
	"evidence_ref" text,
	"verified_by_user_id" uuid NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"expected_register_rev" integer,
	"status" "app"."writeback_status" DEFAULT 'PENDING_WRITEBACK' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"ack_id" text,
	"acknowledged_register_rev" integer,
	"acknowledged_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_writeback_idempotency_key" UNIQUE("writeback_idempotency_key"),
	CONSTRAINT "chk_writeback_attempts" CHECK ("app"."writeback_records"."attempt_count" >= 0 AND "app"."writeback_records"."attempt_count" <= "app"."writeback_records"."max_attempts"),
	CONSTRAINT "chk_writeback_ack_consistent" CHECK ("app"."writeback_records"."status" <> 'RECONCILED_ACKNOWLEDGED' OR ("app"."writeback_records"."ack_id" IS NOT NULL AND "app"."writeback_records"."acknowledged_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "app"."drive_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"scope" "app"."drive_assignment_scope" DEFAULT 'FULL_COORDINATOR' NOT NULL,
	"status" "app"."drive_assignment_status" DEFAULT 'ACTIVE' NOT NULL,
	"lock_reason" text,
	"assigned_by_user_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "chk_drive_assignments_lock_reason" CHECK ("app"."drive_assignments"."status" <> 'LOCKED_CONFLICT_OF_INTEREST' OR char_length(btrim(coalesce("app"."drive_assignments"."lock_reason", ''))) > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."drive_role_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"question_key" text NOT NULL,
	"version_number" integer DEFAULT 1 NOT NULL,
	"label" text NOT NULL,
	"field_type" "app"."question_field_type" NOT NULL,
	"options_json" jsonb,
	"is_required" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_role_questions_key_ver" UNIQUE("drive_role_id","question_key","version_number"),
	CONSTRAINT "chk_drive_role_questions_ver_pos" CHECK ("app"."drive_role_questions"."version_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."drive_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role_code" text NOT NULL,
	"drive_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"locations" text[] DEFAULT '{}'::text[] NOT NULL,
	"job_type" "app"."job_type" NOT NULL,
	"annual_ctc_inr" numeric(14, 2),
	"monthly_stipend_inr" numeric(12, 2),
	"eligibility_summary_text" text DEFAULT '' NOT NULL,
	"cutoff_at" timestamp with time zone,
	"status" "app"."drive_role_status" DEFAULT 'DRAFT' NOT NULL,
	"export_field_allowlist" text[] DEFAULT ARRAY['roll_number','full_name','institutional_email','programme_branch','cgpa_latest','has_active_backlog','submitted_resume_url']::text[] NOT NULL,
	"active_roster_revision_no" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"cancelled_by_user_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_roles_code" UNIQUE("role_code"),
	CONSTRAINT "uq_drive_roles_season_id" UNIQUE("season_id","id"),
	CONSTRAINT "uq_drive_roles_drive_id" UNIQUE("drive_id","id"),
	CONSTRAINT "chk_drive_roles_ctc_nonneg" CHECK ("app"."drive_roles"."annual_ctc_inr" IS NULL OR "app"."drive_roles"."annual_ctc_inr" >= 0),
	CONSTRAINT "chk_drive_roles_stipend_nonneg" CHECK ("app"."drive_roles"."monthly_stipend_inr" IS NULL OR "app"."drive_roles"."monthly_stipend_inr" >= 0),
	CONSTRAINT "chk_drive_roles_publish_complete" CHECK ("app"."drive_roles"."status" <> 'PUBLISHED_OPEN' OR ("app"."drive_roles"."cutoff_at" IS NOT NULL AND ("app"."drive_roles"."annual_ctc_inr" IS NOT NULL OR "app"."drive_roles"."monthly_stipend_inr" IS NOT NULL))),
	CONSTRAINT "chk_drive_roles_cancel_reason" CHECK ("app"."drive_roles"."status" <> 'CANCELLED' OR ("app"."drive_roles"."cancelled_at" IS NOT NULL AND char_length(btrim(coalesce("app"."drive_roles"."cancellation_reason", ''))) > 0)),
	CONSTRAINT "chk_drive_roles_roster_rev_nonneg" CHECK ("app"."drive_roles"."active_roster_revision_no" >= 0),
	CONSTRAINT "chk_drive_roles_version_pos" CHECK ("app"."drive_roles"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."drives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_code" text NOT NULL,
	"season_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"recruiter_contact_name" text,
	"recruiter_contact_email" text,
	"recruiter_contact_phone" text,
	"allow_multiple_roles" boolean DEFAULT true NOT NULL,
	"status" "app"."drive_status" DEFAULT 'DRAFT' NOT NULL,
	"cancellation_reason" text,
	"cancelled_by_user_id" uuid,
	"cancelled_at" timestamp with time zone,
	"created_by_user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drives_code" UNIQUE("drive_code"),
	CONSTRAINT "uq_drives_season_id" UNIQUE("season_id","id"),
	CONSTRAINT "chk_drives_cancel_reason" CHECK ("app"."drives"."status" <> 'CANCELLED' OR ("app"."drives"."cancelled_at" IS NOT NULL AND char_length(btrim(coalesce("app"."drives"."cancellation_reason", ''))) > 0)),
	CONSTRAINT "chk_drives_version_pos" CHECK ("app"."drives"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."recruitment_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"round_code" text NOT NULL,
	"order_index" integer NOT NULL,
	"title" text NOT NULL,
	"round_type" "app"."round_type" NOT NULL,
	"is_final" boolean DEFAULT false NOT NULL,
	"venue" text,
	"scheduled_at" timestamp with time zone,
	"response_cutoff_at" timestamp with time zone,
	"status" "app"."round_status" DEFAULT 'CONFIGURED' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_recruitment_rounds_role_order" UNIQUE("drive_role_id","order_index"),
	CONSTRAINT "uq_recruitment_rounds_role_code" UNIQUE("drive_role_id","round_code"),
	CONSTRAINT "chk_recruitment_rounds_order_pos" CHECK ("app"."recruitment_rounds"."order_index" >= 1),
	CONSTRAINT "chk_recruitment_rounds_version_pos" CHECK ("app"."recruitment_rounds"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."eligibility_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"submitted_by_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"evidence_ref" text,
	"submitted_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"is_post_cutoff" boolean DEFAULT false NOT NULL,
	"status" "app"."eligibility_appeal_status" DEFAULT 'SUBMITTED' NOT NULL,
	"decided_by_user_id" uuid,
	"decision_reason" text,
	"decided_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_eligibility_appeals_no_self_decide" CHECK ("app"."eligibility_appeals"."decided_by_user_id" IS NULL OR "app"."eligibility_appeals"."decided_by_user_id" <> "app"."eligibility_appeals"."submitted_by_user_id"),
	CONSTRAINT "chk_eligibility_appeals_version_pos" CHECK ("app"."eligibility_appeals"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."eligibility_handoff_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handoff_run_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"raw_roll_number" text NOT NULL,
	"normalized_roll_number" text NOT NULL,
	"season_membership_id" uuid,
	"verdict" "app"."handoff_verdict" NOT NULL,
	"validation_outcome" "app"."eligibility_validation_outcome" NOT NULL,
	"reason_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chk_handoff_entries_row_pos" CHECK ("app"."eligibility_handoff_entries"."row_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."eligibility_handoff_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handoff_run_code" text NOT NULL,
	"schema_version" text DEFAULT '1.0' NOT NULL,
	"producer" "app"."handoff_producer" NOT NULL,
	"season_id" uuid NOT NULL,
	"drive_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"source_revision" text NOT NULL,
	"academic_register_rev" integer,
	"policy_revision" text,
	"as_of" timestamp with time zone NOT NULL,
	"file_sha256" text,
	"payload_sha256" text NOT NULL,
	"status" "app"."handoff_run_status" DEFAULT 'STAGED_PREVIEW' NOT NULL,
	"preview_token_sha256" text,
	"blocking_error_count" integer DEFAULT 0 NOT NULL,
	"warning_count" integer DEFAULT 0 NOT NULL,
	"stale_warning" boolean DEFAULT false NOT NULL,
	"staged_by_user_id" uuid NOT NULL,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_eligibility_handoff_run_code" UNIQUE("handoff_run_code"),
	CONSTRAINT "chk_handoff_runs_placed_policy_rev" CHECK ("app"."eligibility_handoff_runs"."producer" <> 'PLACED' OR char_length(btrim(coalesce("app"."eligibility_handoff_runs"."policy_revision", ''))) > 0),
	CONSTRAINT "chk_handoff_runs_counts_nonneg" CHECK ("app"."eligibility_handoff_runs"."blocking_error_count" >= 0 AND "app"."eligibility_handoff_runs"."warning_count" >= 0),
	CONSTRAINT "chk_handoff_runs_payload_hash_len" CHECK (char_length("app"."eligibility_handoff_runs"."payload_sha256") = 64)
);
--> statement-breakpoint
CREATE TABLE "app"."eligibility_review_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"roster_entry_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"previous_status" "app"."roster_entry_status",
	"new_status" "app"."roster_entry_status" NOT NULL,
	"action" text NOT NULL,
	"actor_user_id" uuid,
	"acting_role_context" "app"."acting_role_context" NOT NULL,
	"reason" text NOT NULL,
	"source_revision" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."roster_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"status" "app"."roster_entry_status" NOT NULL,
	"latest_roster_revision_id" uuid,
	"source_register_rev" integer,
	"flag_reason" text,
	"stale_sync_pending" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_roster_entries_role_member" UNIQUE("drive_role_id","season_membership_id"),
	CONSTRAINT "chk_roster_entries_version_pos" CHECK ("app"."roster_entries"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."roster_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"source_handoff_run_id" uuid,
	"source_revision" text NOT NULL,
	"source_prepared_at" timestamp with time zone NOT NULL,
	"academic_register_rev_at_approval" integer,
	"normalized_set_hash" text NOT NULL,
	"approved_count" integer NOT NULL,
	"added_count" integer NOT NULL,
	"omitted_flagged_count" integer DEFAULT 0 NOT NULL,
	"approved_by_user_id" uuid NOT NULL,
	"approved_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_roster_revisions_role_rev" UNIQUE("drive_role_id","revision_no"),
	CONSTRAINT "chk_roster_revisions_no_pos" CHECK ("app"."roster_revisions"."revision_no" >= 1),
	CONSTRAINT "chk_roster_revisions_counts_nonneg" CHECK ("app"."roster_revisions"."approved_count" >= 0 AND "app"."roster_revisions"."added_count" >= 0 AND "app"."roster_revisions"."omitted_flagged_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "app"."application_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"roster_revision_id" uuid NOT NULL,
	"submitted_resume_url" text NOT NULL,
	"snapshot_roll_number" text NOT NULL,
	"snapshot_full_name" text NOT NULL,
	"snapshot_institutional_email" text NOT NULL,
	"snapshot_branch" text NOT NULL,
	"snapshot_cgpa_latest" numeric(4, 2),
	"snapshot_has_active_backlog" boolean,
	"answers_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_application_versions_app_ver" UNIQUE("application_id","version_number"),
	CONSTRAINT "chk_application_versions_ver_pos" CHECK ("app"."application_versions"."version_number" >= 1),
	CONSTRAINT "chk_application_versions_resume_https" CHECK ("app"."application_versions"."submitted_resume_url" ~ '^https://' AND char_length("app"."application_versions"."submitted_resume_url") <= 2048),
	CONSTRAINT "chk_application_versions_cgpa_bounds" CHECK ("app"."application_versions"."snapshot_cgpa_latest" IS NULL OR "app"."application_versions"."snapshot_cgpa_latest" BETWEEN 0.00 AND 10.00)
);
--> statement-breakpoint
CREATE TABLE "app"."applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"drive_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"receipt_code" text NOT NULL,
	"status" "app"."application_status" DEFAULT 'DRAFT' NOT NULL,
	"active_version_no" integer DEFAULT 0 NOT NULL,
	"post_apply_eligibility_flag" text,
	"idempotency_key" text,
	"idempotency_payload_sha256" text,
	"submitted_at" timestamp with time zone,
	"locked_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_applications_role_member" UNIQUE("drive_role_id","season_membership_id"),
	CONSTRAINT "uq_applications_receipt_code" UNIQUE("receipt_code"),
	CONSTRAINT "uq_applications_idempotency_key" UNIQUE("idempotency_key"),
	CONSTRAINT "chk_applications_active_ver_nonneg" CHECK ("app"."applications"."active_version_no" >= 0),
	CONSTRAINT "chk_applications_version_pos" CHECK ("app"."applications"."version" >= 1),
	CONSTRAINT "chk_applications_submitted_has_ver" CHECK ("app"."applications"."status" = 'DRAFT' OR "app"."applications"."active_version_no" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."completed_round_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"outcome" "app"."completed_round_outcome" NOT NULL,
	"source_batch_ref" text,
	"published_by_user_id" uuid,
	"published_at" timestamp with time zone,
	"is_superseded" boolean DEFAULT false NOT NULL,
	"superseded_by_id" uuid,
	"correction_reason" text,
	"revision_no" integer DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chk_round_results_rev_pos" CHECK ("app"."completed_round_results"."revision_no" >= 1),
	CONSTRAINT "chk_round_results_version_pos" CHECK ("app"."completed_round_results"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."participation_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"source_round_result_id" uuid,
	"season_membership_id" uuid NOT NULL,
	"participation_status" "app"."participation_status" DEFAULT 'AWAITING_REPLY' NOT NULL,
	"withdrawal_locked" boolean DEFAULT false NOT NULL,
	"lock_reason" text,
	"cutoff_elapsed" boolean DEFAULT false NOT NULL,
	"responded_at" timestamp with time zone,
	"override_by_user_id" uuid,
	"override_reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_participation_round_member" UNIQUE("round_id","season_membership_id"),
	CONSTRAINT "chk_participation_version_pos" CHECK ("app"."participation_decisions"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."selections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"final_round_result_id" uuid NOT NULL,
	"status" "app"."selection_status" DEFAULT 'SELECTED_UNVERIFIED' NOT NULL,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"notes" text,
	CONSTRAINT "uq_selections_role_member" UNIQUE("drive_role_id","season_membership_id")
);
--> statement-breakpoint
CREATE TABLE "app"."verified_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_code" text NOT NULL,
	"season_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"drive_id" uuid,
	"drive_role_id" uuid,
	"selection_id" uuid,
	"company_name" text NOT NULL,
	"job_type" "app"."job_type" NOT NULL,
	"is_prefinal_ppo" boolean DEFAULT false NOT NULL,
	"offer_origin" "app"."offer_origin" DEFAULT 'ON_CAMPUS_CURRENT_SEASON' NOT NULL,
	"annual_ctc_inr" numeric(14, 2),
	"monthly_stipend_inr" numeric(12, 2),
	"verification_status" "app"."offer_verification_status" DEFAULT 'VERIFIED_PENDING_WRITEBACK' NOT NULL,
	"drive_cancelled_review_flag" boolean DEFAULT false NOT NULL,
	"evidence_ref" text NOT NULL,
	"verified_by_user_id" uuid NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"writeback_idempotency_key" text NOT NULL,
	"revoke_reason" text,
	"revoked_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_verified_offers_code" UNIQUE("offer_code"),
	CONSTRAINT "uq_verified_offers_writeback_key" UNIQUE("writeback_idempotency_key"),
	CONSTRAINT "chk_verified_offers_comp_present" CHECK ("app"."verified_offers"."annual_ctc_inr" IS NOT NULL OR "app"."verified_offers"."monthly_stipend_inr" IS NOT NULL),
	CONSTRAINT "chk_verified_offers_ctc_nonneg" CHECK ("app"."verified_offers"."annual_ctc_inr" IS NULL OR "app"."verified_offers"."annual_ctc_inr" >= 0),
	CONSTRAINT "chk_verified_offers_stipend_nonneg" CHECK ("app"."verified_offers"."monthly_stipend_inr" IS NULL OR "app"."verified_offers"."monthly_stipend_inr" >= 0),
	CONSTRAINT "chk_verified_offers_prefinal_origin" CHECK (NOT "app"."verified_offers"."is_prefinal_ppo" OR "app"."verified_offers"."offer_origin" = 'PRE_FINAL_YEAR_PPO'),
	CONSTRAINT "chk_verified_offers_revoke_reason" CHECK ("app"."verified_offers"."verification_status" <> 'REVOKED_WITH_REASON' OR ("app"."verified_offers"."revoked_at" IS NOT NULL AND char_length(btrim(coalesce("app"."verified_offers"."revoke_reason", ''))) > 0)),
	CONSTRAINT "chk_verified_offers_version_pos" CHECK ("app"."verified_offers"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid,
	"actor_user_id" uuid,
	"acting_role_context" "app"."acting_role_context" NOT NULL,
	"effective_drive_id" uuid,
	"target_student_user_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"action" text NOT NULL,
	"reason" text,
	"metadata_redacted" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."delivery_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"logical_notification_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"outbound_message_id" text NOT NULL,
	"status" "app"."delivery_attempt_status" DEFAULT 'IN_FLIGHT' NOT NULL,
	"provider_response_code" text,
	"provider_message_id" text,
	"error_summary_redacted" text,
	"started_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "uq_delivery_attempts_notif_no" UNIQUE("logical_notification_id","attempt_no"),
	CONSTRAINT "uq_delivery_attempts_outbound_msg_id" UNIQUE("outbound_message_id"),
	CONSTRAINT "chk_delivery_attempts_no_pos" CHECK ("app"."delivery_attempts"."attempt_no" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."logical_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid,
	"business_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"event_revision" integer DEFAULT 1 NOT NULL,
	"recipient_user_id" uuid NOT NULL,
	"channel" "app"."notification_channel" NOT NULL,
	"idempotency_key" text NOT NULL,
	"payload_sha256" text NOT NULL,
	"is_general_announcement" boolean DEFAULT false NOT NULL,
	"subject_template_key" text NOT NULL,
	"safe_body_preview" text NOT NULL,
	"status" "app"."logical_notification_status" NOT NULL,
	"claimed_by_worker_id" text,
	"lease_expires_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_retries" integer DEFAULT 5 NOT NULL,
	"provider_message_id" text,
	"superseded_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_logical_notifications_idempotency" UNIQUE("idempotency_key"),
	CONSTRAINT "chk_logical_notifications_rev_pos" CHECK ("app"."logical_notifications"."event_revision" >= 1),
	CONSTRAINT "chk_logical_notifications_retries" CHECK ("app"."logical_notifications"."attempt_count" >= 0 AND "app"."logical_notifications"."attempt_count" <= "app"."logical_notifications"."max_retries"),
	CONSTRAINT "chk_logical_notifications_payload_hash_len" CHECK (char_length("app"."logical_notifications"."payload_sha256") = 64)
);
--> statement-breakpoint
CREATE TABLE "app"."notification_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid,
	"batch_type" "app"."notification_batch_type" NOT NULL,
	"audience_roster_revision_no" integer,
	"recipient_count" integer NOT NULL,
	"in_app_count" integer DEFAULT 0 NOT NULL,
	"email_count" integer DEFAULT 0 NOT NULL,
	"preview_token_sha256" text NOT NULL,
	"confirmed_by_user_id" uuid,
	"confirmed_at" timestamp with time zone,
	"status" "app"."notification_batch_status" DEFAULT 'PREVIEW' NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chk_notification_batches_counts_nonneg" CHECK ("app"."notification_batches"."recipient_count" >= 0 AND "app"."notification_batches"."in_app_count" >= 0 AND "app"."notification_batches"."email_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."external_identities" ADD CONSTRAINT "external_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."external_identities" ADD CONSTRAINT "external_identities_bound_by_user_id_users_id_fk" FOREIGN KEY ("bound_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."season_memberships" ADD CONSTRAINT "season_memberships_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."season_memberships" ADD CONSTRAINT "season_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_role_assignments" ADD CONSTRAINT "user_role_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_role_assignments" ADD CONSTRAINT "user_role_assignments_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_role_assignments" ADD CONSTRAINT "user_role_assignments_assigned_by_user_id_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."academic_correction_requests" ADD CONSTRAINT "academic_correction_requests_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."academic_correction_requests" ADD CONSTRAINT "academic_correction_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."academic_correction_requests" ADD CONSTRAINT "academic_correction_requests_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."academic_semester_records" ADD CONSTRAINT "academic_semester_records_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."academic_semester_records" ADD CONSTRAINT "academic_semester_records_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."placed_derived_snapshots" ADD CONSTRAINT "placed_derived_snapshots_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "register_sync_batches_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "register_sync_batches_staged_by_user_id_users_id_fk" FOREIGN KEY ("staged_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "register_sync_batches_confirmed_by_user_id_users_id_fk" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "student_profiles_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "student_profiles_bonafide_verified_by_user_id_users_id_fk" FOREIGN KEY ("bonafide_verified_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."writeback_records" ADD CONSTRAINT "writeback_records_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."writeback_records" ADD CONSTRAINT "writeback_records_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."writeback_records" ADD CONSTRAINT "writeback_records_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD CONSTRAINT "drive_assignments_drive_id_drives_id_fk" FOREIGN KEY ("drive_id") REFERENCES "app"."drives"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD CONSTRAINT "drive_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD CONSTRAINT "drive_assignments_assigned_by_user_id_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_role_questions" ADD CONSTRAINT "drive_role_questions_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "drive_roles_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "fk_drive_roles_season_drive" FOREIGN KEY ("season_id","drive_id") REFERENCES "app"."drives"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "drives_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "drives_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "drives_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."recruitment_rounds" ADD CONSTRAINT "recruitment_rounds_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "eligibility_appeals_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "eligibility_appeals_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "eligibility_appeals_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "eligibility_appeals_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD CONSTRAINT "eligibility_handoff_entries_handoff_run_id_eligibility_handoff_runs_id_fk" FOREIGN KEY ("handoff_run_id") REFERENCES "app"."eligibility_handoff_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD CONSTRAINT "eligibility_handoff_entries_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "eligibility_handoff_runs_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "eligibility_handoff_runs_staged_by_user_id_users_id_fk" FOREIGN KEY ("staged_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "eligibility_handoff_runs_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "fk_handoff_runs_season_drive" FOREIGN KEY ("season_id","drive_id") REFERENCES "app"."drives"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "fk_handoff_runs_drive_role" FOREIGN KEY ("drive_id","drive_role_id") REFERENCES "app"."drive_roles"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" ADD CONSTRAINT "eligibility_review_events_roster_entry_id_roster_entries_id_fk" FOREIGN KEY ("roster_entry_id") REFERENCES "app"."roster_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" ADD CONSTRAINT "eligibility_review_events_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" ADD CONSTRAINT "eligibility_review_events_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" ADD CONSTRAINT "eligibility_review_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "roster_entries_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "roster_entries_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "roster_entries_latest_roster_revision_id_roster_revisions_id_fk" FOREIGN KEY ("latest_roster_revision_id") REFERENCES "app"."roster_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "roster_revisions_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "roster_revisions_source_handoff_run_id_eligibility_handoff_runs_id_fk" FOREIGN KEY ("source_handoff_run_id") REFERENCES "app"."eligibility_handoff_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "roster_revisions_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "application_versions_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "application_versions_roster_revision_id_roster_revisions_id_fk" FOREIGN KEY ("roster_revision_id") REFERENCES "app"."roster_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "applications_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "fk_applications_season_drive" FOREIGN KEY ("season_id","drive_id") REFERENCES "app"."drives"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "fk_applications_drive_role" FOREIGN KEY ("drive_id","drive_role_id") REFERENCES "app"."drive_roles"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "fk_applications_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_round_id_recruitment_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "app"."recruitment_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "completed_round_results_superseded_by_id_completed_round_results_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "app"."completed_round_results"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "participation_decisions_round_id_recruitment_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "app"."recruitment_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "participation_decisions_source_round_result_id_completed_round_results_id_fk" FOREIGN KEY ("source_round_result_id") REFERENCES "app"."completed_round_results"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "participation_decisions_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "participation_decisions_override_by_user_id_users_id_fk" FOREIGN KEY ("override_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "selections_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "selections_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "app"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "selections_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "selections_final_round_result_id_completed_round_results_id_fk" FOREIGN KEY ("final_round_result_id") REFERENCES "app"."completed_round_results"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "selections_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_drive_id_drives_id_fk" FOREIGN KEY ("drive_id") REFERENCES "app"."drives"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_selection_id_selections_id_fk" FOREIGN KEY ("selection_id") REFERENCES "app"."selections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "verified_offers_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."audit_events" ADD CONSTRAINT "audit_events_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."audit_events" ADD CONSTRAINT "audit_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."audit_events" ADD CONSTRAINT "audit_events_effective_drive_id_drives_id_fk" FOREIGN KEY ("effective_drive_id") REFERENCES "app"."drives"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."audit_events" ADD CONSTRAINT "audit_events_target_student_user_id_users_id_fk" FOREIGN KEY ("target_student_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."delivery_attempts" ADD CONSTRAINT "delivery_attempts_logical_notification_id_logical_notifications_id_fk" FOREIGN KEY ("logical_notification_id") REFERENCES "app"."logical_notifications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."logical_notifications" ADD CONSTRAINT "logical_notifications_batch_id_notification_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "app"."notification_batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."logical_notifications" ADD CONSTRAINT "logical_notifications_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."notification_batches" ADD CONSTRAINT "notification_batches_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."notification_batches" ADD CONSTRAINT "notification_batches_confirmed_by_user_id_users_id_fk" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_external_identities_active_user_issuer" ON "app"."external_identities" USING btree ("user_id","idp_issuer") WHERE "app"."external_identities"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_season_memberships_status" ON "app"."season_memberships" USING btree ("season_id","registration_status");--> statement-breakpoint
CREATE INDEX "idx_sessions_user_active" ON "app"."sessions" USING btree ("user_id","expires_at") WHERE "app"."sessions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_roles_active_season" ON "app"."user_role_assignments" USING btree ("user_id","season_id","role") WHERE "app"."user_role_assignments"."season_id" IS NOT NULL AND "app"."user_role_assignments"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_roles_active_global" ON "app"."user_role_assignments" USING btree ("user_id","role") WHERE "app"."user_role_assignments"."season_id" IS NULL AND "app"."user_role_assignments"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_academic_corrections_status" ON "app"."academic_correction_requests" USING btree ("season_membership_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_academic_sem_single_latest" ON "app"."academic_semester_records" USING btree ("season_membership_id") WHERE "app"."academic_semester_records"."is_latest" = true;--> statement-breakpoint
CREATE INDEX "idx_placed_derived_membership_asof" ON "app"."placed_derived_snapshots" USING btree ("season_membership_id","as_of");--> statement-breakpoint
CREATE INDEX "idx_register_sync_batches_season_status" ON "app"."register_sync_batches" USING btree ("season_id","status");--> statement-breakpoint
CREATE INDEX "idx_writeback_pending_reconcile" ON "app"."writeback_records" USING btree ("status","created_at") WHERE "app"."writeback_records"."status" <> 'RECONCILED_ACKNOWLEDGED';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_drive_assignments_active" ON "app"."drive_assignments" USING btree ("drive_id","user_id") WHERE "app"."drive_assignments"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_drive_assignments_user" ON "app"."drive_assignments" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "idx_drive_roles_status_cutoff" ON "app"."drive_roles" USING btree ("status","cutoff_at");--> statement-breakpoint
CREATE INDEX "idx_drives_season_status" ON "app"."drives" USING btree ("season_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_recruitment_rounds_single_active_final" ON "app"."recruitment_rounds" USING btree ("drive_role_id") WHERE "app"."recruitment_rounds"."is_final" = true AND "app"."recruitment_rounds"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE INDEX "idx_eligibility_appeals_role_status" ON "app"."eligibility_appeals" USING btree ("drive_role_id","status");--> statement-breakpoint
CREATE INDEX "idx_handoff_entries_run_outcome" ON "app"."eligibility_handoff_entries" USING btree ("handoff_run_id","validation_outcome");--> statement-breakpoint
CREATE INDEX "idx_handoff_runs_role_status" ON "app"."eligibility_handoff_runs" USING btree ("drive_role_id","status");--> statement-breakpoint
CREATE INDEX "idx_elig_review_events_entry_time" ON "app"."eligibility_review_events" USING btree ("roster_entry_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_roster_entries_role_status" ON "app"."roster_entries" USING btree ("drive_role_id","status");--> statement-breakpoint
CREATE INDEX "idx_applications_role_status" ON "app"."applications" USING btree ("drive_role_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_completed_round_results_active" ON "app"."completed_round_results" USING btree ("round_id","season_membership_id") WHERE "app"."completed_round_results"."is_superseded" = false;--> statement-breakpoint
CREATE INDEX "idx_round_results_round_outcome" ON "app"."completed_round_results" USING btree ("round_id","outcome");--> statement-breakpoint
CREATE INDEX "idx_participation_round_status" ON "app"."participation_decisions" USING btree ("round_id","participation_status");--> statement-breakpoint
CREATE INDEX "idx_verified_offers_member" ON "app"."verified_offers" USING btree ("season_membership_id","verification_status");--> statement-breakpoint
CREATE INDEX "idx_audit_events_occurred" ON "app"."audit_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "idx_audit_events_entity" ON "app"."audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_audit_events_target" ON "app"."audit_events" USING btree ("target_student_user_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_logical_notifications_inbox" ON "app"."logical_notifications" USING btree ("recipient_user_id","channel","created_at");--> statement-breakpoint
CREATE INDEX "idx_logical_notifications_worker_sweep" ON "app"."logical_notifications" USING btree ("status","lease_expires_at") WHERE "app"."logical_notifications"."channel" = 'EMAIL' AND "app"."logical_notifications"."status" IN ('PENDING_DISPATCH', 'IN_FLIGHT', 'UNCERTAIN_NEEDS_RECONCILE');