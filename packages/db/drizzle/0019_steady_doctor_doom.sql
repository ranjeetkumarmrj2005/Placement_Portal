CREATE TABLE "app"."register_sync_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"raw_roll_number" text NOT NULL,
	"normalized_roll_number" text NOT NULL,
	"season_membership_id" uuid,
	"expected_student_register_rev" integer,
	"uploaded_full_name" text,
	"validation_outcome" text NOT NULL,
	"severity" text DEFAULT 'OK' NOT NULL,
	"is_blocking" boolean DEFAULT false NOT NULL,
	"has_changes" boolean DEFAULT false NOT NULL,
	"has_correction_conflict" boolean DEFAULT false NOT NULL,
	"proposed_values_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"field_diffs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"conflict_correction_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"affected_drive_role_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"reason_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_register_sync_entries_batch_row" UNIQUE("batch_id","row_number"),
	CONSTRAINT "chk_register_sync_entries_row_pos" CHECK ("app"."register_sync_entries"."row_number" >= 1),
	CONSTRAINT "chk_register_sync_entries_severity" CHECK ("app"."register_sync_entries"."severity" IN ('OK', 'WARNING', 'BLOCKING_ERROR')),
	CONSTRAINT "chk_register_sync_entries_outcome" CHECK ("app"."register_sync_entries"."validation_outcome" IN ('MATCHED_CHANGED', 'MATCHED_UNCHANGED', 'DUPLICATE_IN_FILE', 'UNKNOWN_ROLL_NUMBER', 'WRONG_SEASON', 'MALFORMED_IDENTIFIER', 'AMBIGUOUS_MATCH', 'INVALID_VALUE', 'MISSING_SCORE_SCALE', 'PROGRAMME_FIELD_NOT_APPLICABLE', 'CORRECTION_CONFLICT', 'SELF_CONFLICT_BLOCKED'))
);
--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "batch_code" text NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "source_filename" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "academic_register_rev" integer;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "as_of" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_warning" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_reasons" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "error_summary" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "affected_drive_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "affected_drive_role_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "rejected_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "rejected_reason" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "uq_register_sync_batches_code" UNIQUE("batch_code");--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "uq_register_sync_batches_season_id" UNIQUE("season_id","id");--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD CONSTRAINT "register_sync_entries_season_membership_id_season_memberships_id_fk" FOREIGN KEY ("season_membership_id") REFERENCES "app"."season_memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD CONSTRAINT "fk_register_sync_entries_batch" FOREIGN KEY ("season_id","batch_id") REFERENCES "app"."register_sync_batches"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_register_sync_entries_batch_outcome" ON "app"."register_sync_entries" USING btree ("batch_id","validation_outcome");--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "register_sync_batches_rejected_by_user_id_users_id_fk" FOREIGN KEY ("rejected_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_register_sync_batches_idem_key" ON "app"."register_sync_batches" USING btree ("season_id","idempotency_key") WHERE "app"."register_sync_batches"."idempotency_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "chk_register_sync_batches_hash_len" CHECK (char_length("app"."register_sync_batches"."file_sha256") = 64);--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "chk_register_sync_batches_base_rev_nonneg" CHECK ("app"."register_sync_batches"."expected_base_revision" >= 0);--> statement-breakpoint
CREATE TRIGGER "trg_register_sync_entries_immutable"
  BEFORE UPDATE OR DELETE ON "app"."register_sync_entries"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();