ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "severity" text DEFAULT 'OK' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "is_blocking" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "uploaded_full_name" text;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "uploaded_branch" text;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "message" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "import_mode" text DEFAULT 'FULL_REPLACEMENT' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "source_filename" text;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "normalized_set_hash" text;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "expected_base_roster_rev" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "total_rows" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "valid_eligible_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "added_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "retained_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "omitted_flagged_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "explicit_needs_review_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "explicit_ineligible_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "stale_reasons" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "error_summary" text;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD CONSTRAINT "uq_handoff_entries_run_row" UNIQUE("handoff_run_id","row_number");--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD CONSTRAINT "chk_handoff_entries_severity" CHECK ("app"."eligibility_handoff_entries"."severity" IN ('OK', 'WARNING', 'BLOCKING_ERROR'));--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "chk_handoff_runs_import_mode" CHECK ("app"."eligibility_handoff_runs"."import_mode" IN ('FULL_REPLACEMENT', 'INCREMENTAL'));