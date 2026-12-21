ALTER TABLE "app"."roster_revisions" DROP CONSTRAINT "roster_revisions_source_handoff_run_id_eligibility_handoff_runs_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_handoff_runs" ADD CONSTRAINT "uq_handoff_runs_season_role_id" UNIQUE("season_id","drive_role_id","id");
--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "fk_roster_revisions_source_handoff_role" FOREIGN KEY ("season_id","drive_role_id","source_handoff_run_id") REFERENCES "app"."eligibility_handoff_runs"("season_id","drive_role_id","id") ON DELETE restrict ON UPDATE no action;
