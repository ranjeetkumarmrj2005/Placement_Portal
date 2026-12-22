ALTER TABLE "app"."placement_seasons" ADD COLUMN "academic_change_seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "external_source_regressed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_override_applied" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_override_reason" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_override_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "stale_override_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "affected_roles_hash" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "applied_affected_drive_ids" uuid[];--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "applied_affected_drive_role_ids" uuid[];--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD COLUMN "applied_summary_counts" jsonb;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD COLUMN "expected_has_profile" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD COLUMN "expected_programme_branch" text;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD COLUMN "has_populated_inputs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_entries" ADD COLUMN "source_snapshot_json" jsonb;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "baseline_eligible_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "retained_unlisted_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "excluded_from_approved_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "projected_approved_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD COLUMN "import_mode_source" text DEFAULT 'REQUEST' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD COLUMN "stale_reason_types" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_batches" ADD CONSTRAINT "register_sync_batches_stale_override_by_user_id_users_id_fk" FOREIGN KEY ("stale_override_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ADD CONSTRAINT "fk_register_sync_entries_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."placement_seasons" ADD CONSTRAINT "chk_placement_seasons_acad_seq_nonneg" CHECK ("app"."placement_seasons"."academic_change_seq" >= 0);--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "chk_handoff_runs_import_mode_source" CHECK ("app"."eligibility_handoff_runs"."import_mode_source" IN ('REQUEST', 'WORKBOOK_META', 'DEFAULT', 'REQUEST_OVERRIDE'));--> statement-breakpoint
UPDATE "app"."roster_entries"
SET "stale_reason_types" = CASE
  WHEN "stale_sync_pending" = true AND "flag_reason" ILIKE '%Academic record updated%' THEN ARRAY['ACADEMIC_SYNC']::text[]
  WHEN "stale_sync_pending" = true AND "flag_reason" ILIKE '%Omitted from%' THEN ARRAY['OMITTED_FROM_IMPORT']::text[]
  ELSE '{}'::text[]
END
WHERE "stale_sync_pending" = true AND cardinality("stale_reason_types") = 0;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" DISABLE TRIGGER "trg_register_sync_entries_immutable";--> statement-breakpoint
UPDATE "app"."register_sync_entries" rse
SET
  "expected_has_profile" = EXISTS (
    SELECT 1 FROM "app"."student_profiles" sp
    WHERE sp."season_membership_id" = rse."season_membership_id"
  ),
  "has_populated_inputs" = (rse."has_changes" OR jsonb_array_length(rse."field_diffs_json") > 0)
WHERE rse."season_membership_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."register_sync_entries" ENABLE TRIGGER "trg_register_sync_entries_immutable";--> statement-breakpoint
UPDATE "app"."eligibility_handoff_runs" r
SET
  "baseline_eligible_count" = CASE
    WHEN r."import_mode" = 'FULL_REPLACEMENT' THEN r."retained_count" + r."omitted_flagged_count"
    ELSE (
      SELECT COALESCE(prev."approved_count", 0)
      FROM "app"."roster_revisions" prev
      WHERE prev."drive_role_id" = r."drive_role_id"
        AND prev."revision_no" = r."expected_base_roster_rev"
        AND prev."is_finalized" = true
      LIMIT 1
    )
  END,
  "projected_approved_count" = COALESCE(
    (
      SELECT rev."approved_count"
      FROM "app"."roster_revisions" rev
      WHERE rev."source_handoff_run_id" = r."id"
      LIMIT 1
    ),
    r."valid_eligible_count"
  )
WHERE r."baseline_eligible_count" = 0 AND r."projected_approved_count" = 0;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app"."guard_academic_semester_record_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'academic_semester_records rows are append-only and cannot be deleted'
      USING ERRCODE = '42501';
  END IF;
  IF (
    NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."season_membership_id" IS DISTINCT FROM OLD."season_membership_id"
    OR NEW."programme_type" IS DISTINCT FROM OLD."programme_type"
    OR NEW."semester_number" IS DISTINCT FROM OLD."semester_number"
    OR NEW."cgpa_value" IS DISTINCT FROM OLD."cgpa_value"
    OR NEW."register_revision" IS DISTINCT FROM OLD."register_revision"
    OR NEW."verified_by_user_id" IS DISTINCT FROM OLD."verified_by_user_id"
    OR NEW."verified_at" IS DISTINCT FROM OLD."verified_at"
  ) THEN
    RAISE EXCEPTION 'Only is_latest demotion (true -> false) is permitted on academic_semester_records'
      USING ERRCODE = '42501';
  END IF;
  IF OLD."is_latest" = false AND NEW."is_latest" = true THEN
    RAISE EXCEPTION 'Cannot re-promote a historical academic_semester_records row to is_latest = true'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "trg_academic_semester_records_guard"
  BEFORE UPDATE OR DELETE ON "app"."academic_semester_records"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_academic_semester_record_update"();--> statement-breakpoint
CREATE TRIGGER "trg_eligibility_handoff_entries_immutable"
  BEFORE UPDATE OR DELETE ON "app"."eligibility_handoff_entries"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();