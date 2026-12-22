CREATE TYPE "app"."compensation_disclosure_status" AS ENUM('NOT_SET', 'DISCLOSED', 'UNDISCLOSED');--> statement-breakpoint
CREATE TYPE "app"."work_mode" AS ENUM('ONSITE', 'HYBRID', 'REMOTE');--> statement-breakpoint
CREATE TABLE "app"."drive_role_deadline_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"previous_cutoff_at" timestamp with time zone,
	"new_cutoff_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"changed_by_user_id" uuid NOT NULL,
	"acting_role_context" "app"."acting_role_context" NOT NULL,
	"changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_role_deadline_history_rev" UNIQUE("drive_role_id","revision_no"),
	CONSTRAINT "chk_drive_role_deadline_history_rev_pos" CHECK ("app"."drive_role_deadline_history"."revision_no" >= 1),
	CONSTRAINT "chk_drive_role_deadline_history_reason" CHECK (char_length(btrim("app"."drive_role_deadline_history"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."drive_role_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"change_type" text NOT NULL,
	"change_reason" text,
	"snapshot_json" jsonb NOT NULL,
	"changed_by_user_id" uuid NOT NULL,
	"acting_role_context" "app"."acting_role_context" NOT NULL,
	"changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_role_revisions_no" UNIQUE("drive_role_id","revision_no"),
	CONSTRAINT "chk_drive_role_revisions_no_pos" CHECK ("app"."drive_role_revisions"."revision_no" >= 1),
	CONSTRAINT "chk_drive_role_revisions_change_type" CHECK ("app"."drive_role_revisions"."change_type" IN ('CREATED', 'UPDATED', 'PUBLISHED', 'DEADLINE_CHANGED', 'CLOSED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "app"."drive_roles" DROP CONSTRAINT "chk_drive_roles_publish_complete";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" DROP CONSTRAINT "chk_drive_roles_closed_timestamp";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "work_mode" "app"."work_mode";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "ctc_disclosure_status" "app"."compensation_disclosure_status" DEFAULT 'NOT_SET' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "stipend_disclosure_status" "app"."compensation_disclosure_status" DEFAULT 'NOT_SET' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "fixed_ctc_inr" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "variable_ctc_inr" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "bonus_notes" text;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "internship_duration_months" integer;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "ppo_details" text;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "display_criteria_json" jsonb;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "application_instructions" text;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "tentative_process_steps_json" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "deadline_revision_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "close_reason" text;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD COLUMN "closed_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "drive_title" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "company_website" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "company_description" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "supporting_ref_url" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "timeline_notes" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "joining_details" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "additional_instructions" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD COLUMN "idempotency_payload_sha256" text;--> statement-breakpoint
ALTER TABLE "app"."drive_role_deadline_history" ADD CONSTRAINT "drive_role_deadline_history_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_role_deadline_history" ADD CONSTRAINT "drive_role_deadline_history_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD CONSTRAINT "drive_role_revisions_drive_role_id_drive_roles_id_fk" FOREIGN KEY ("drive_role_id") REFERENCES "app"."drive_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD CONSTRAINT "drive_role_revisions_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_drive_role_deadline_history_role_time" ON "app"."drive_role_deadline_history" USING btree ("drive_role_id","changed_at");--> statement-breakpoint
CREATE INDEX "idx_drive_role_revisions_role_time" ON "app"."drive_role_revisions" USING btree ("drive_role_id","changed_at");--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "drive_roles_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "uq_drives_idempotency_key" UNIQUE("idempotency_key");--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_fixed_var_nonneg" CHECK (("app"."drive_roles"."fixed_ctc_inr" IS NULL OR ("app"."drive_roles"."fixed_ctc_inr" >= 0 AND "app"."drive_roles"."fixed_ctc_inr" <> 'NaN'::numeric)) AND ("app"."drive_roles"."variable_ctc_inr" IS NULL OR ("app"."drive_roles"."variable_ctc_inr" >= 0 AND "app"."drive_roles"."variable_ctc_inr" <> 'NaN'::numeric)));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_intern_months" CHECK ("app"."drive_roles"."internship_duration_months" IS NULL OR ("app"."drive_roles"."internship_duration_months" BETWEEN 1 AND 24));--> statement-breakpoint
UPDATE "app"."drive_roles"
SET
  "ctc_disclosure_status" = CASE WHEN "annual_ctc_inr" IS NOT NULL THEN 'DISCLOSED'::"app"."compensation_disclosure_status" ELSE 'NOT_SET'::"app"."compensation_disclosure_status" END,
  "stipend_disclosure_status" = CASE WHEN "monthly_stipend_inr" IS NOT NULL THEN 'DISCLOSED'::"app"."compensation_disclosure_status" ELSE 'NOT_SET'::"app"."compensation_disclosure_status" END;--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_ctc_disclosure_pair" CHECK (("app"."drive_roles"."ctc_disclosure_status" = 'DISCLOSED') = ("app"."drive_roles"."annual_ctc_inr" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_stipend_disclosure_pair" CHECK (("app"."drive_roles"."stipend_disclosure_status" = 'DISCLOSED') = ("app"."drive_roles"."monthly_stipend_inr" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_deadline_rev_pos" CHECK ("app"."drive_roles"."deadline_revision_no" >= 1);--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_publish_complete" CHECK ("app"."drive_roles"."status" <> 'PUBLISHED_OPEN' OR (
        "app"."drive_roles"."cutoff_at" IS NOT NULL
        AND "app"."drive_roles"."published_at" IS NOT NULL
        AND char_length(btrim("app"."drive_roles"."description")) > 0
        AND cardinality("app"."drive_roles"."locations") >= 1
        AND (
          ("app"."drive_roles"."job_type" = 'INTERNSHIP' AND "app"."drive_roles"."stipend_disclosure_status" = 'DISCLOSED' AND "app"."drive_roles"."monthly_stipend_inr" IS NOT NULL)
          OR ("app"."drive_roles"."job_type" = 'INTERNSHIP_PLUS_PPO' AND "app"."drive_roles"."stipend_disclosure_status" = 'DISCLOSED' AND "app"."drive_roles"."monthly_stipend_inr" IS NOT NULL)
          OR ("app"."drive_roles"."job_type" = 'INTERNSHIP_PLUS_FTE' AND "app"."drive_roles"."ctc_disclosure_status" = 'DISCLOSED' AND "app"."drive_roles"."annual_ctc_inr" IS NOT NULL)
          OR ("app"."drive_roles"."job_type" = 'FTE' AND (
            ("app"."drive_roles"."ctc_disclosure_status" = 'DISCLOSED' AND "app"."drive_roles"."annual_ctc_inr" IS NOT NULL)
            OR ("app"."drive_roles"."ctc_disclosure_status" = 'UNDISCLOSED' AND "app"."drive_roles"."annual_ctc_inr" IS NULL)
          ))
        )
      ));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_closed_timestamp" CHECK ("app"."drive_roles"."status" <> 'CLOSED' OR ("app"."drive_roles"."closed_at" IS NOT NULL AND ("app"."drive_roles"."closed_by_user_id" IS NULL OR char_length(btrim(coalesce("app"."drive_roles"."close_reason", ''))) > 0)));--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "chk_drives_website_https" CHECK ("app"."drives"."company_website" IS NULL OR ("app"."drives"."company_website" ~ '^https://' AND char_length("app"."drives"."company_website") <= 2048));--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "chk_drives_supporting_ref_https" CHECK ("app"."drives"."supporting_ref_url" IS NULL OR ("app"."drives"."supporting_ref_url" ~ '^https://' AND char_length("app"."drives"."supporting_ref_url") <= 2048));--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "chk_drives_idem_pair" CHECK (("app"."drives"."idempotency_key" IS NULL) = ("app"."drives"."idempotency_payload_sha256" IS NULL));--> statement-breakpoint
ALTER TABLE "app"."drives" ADD CONSTRAINT "chk_drives_idem_hash_len" CHECK ("app"."drives"."idempotency_payload_sha256" IS NULL OR char_length("app"."drives"."idempotency_payload_sha256") = 64);