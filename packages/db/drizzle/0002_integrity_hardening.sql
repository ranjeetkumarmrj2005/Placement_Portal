CREATE TABLE "app"."roster_revision_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"roster_revision_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"season_membership_id" uuid NOT NULL,
	"roll_number_snapshot" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_roster_rev_members_rev_member" UNIQUE("roster_revision_id","season_membership_id"),
	CONSTRAINT "uq_roster_rev_members_rev_roll" UNIQUE("roster_revision_id","roll_number_snapshot"),
	CONSTRAINT "chk_roster_rev_members_roll_safe" CHECK ("app"."roster_revision_members"."roll_number_snapshot" = btrim(upper("app"."roster_revision_members"."roll_number_snapshot")) AND char_length("app"."roster_revision_members"."roll_number_snapshot") BETWEEN 1 AND 40 AND "app"."roster_revision_members"."roll_number_snapshot" !~ '^[=+\-@\t\r]')
);
--> statement-breakpoint
ALTER TABLE "app"."academic_semester_records" DROP CONSTRAINT "chk_academic_sem_cgpa_bounds";--> statement-breakpoint
ALTER TABLE "app"."student_profiles" DROP CONSTRAINT "chk_student_profiles_tenth_score";--> statement-breakpoint
ALTER TABLE "app"."student_profiles" DROP CONSTRAINT "chk_student_profiles_twelfth_score";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" DROP CONSTRAINT "chk_drive_roles_ctc_nonneg";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" DROP CONSTRAINT "chk_drive_roles_stipend_nonneg";--> statement-breakpoint
ALTER TABLE "app"."drive_roles" DROP CONSTRAINT "chk_drive_roles_publish_complete";--> statement-breakpoint
ALTER TABLE "app"."application_versions" DROP CONSTRAINT "chk_application_versions_cgpa_bounds";--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "chk_verified_offers_ctc_nonneg";--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "chk_verified_offers_stipend_nonneg";--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "chk_verified_offers_prefinal_origin";--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" DROP CONSTRAINT "eligibility_appeals_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" DROP CONSTRAINT "eligibility_appeals_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" DROP CONSTRAINT "eligibility_review_events_roster_entry_id_roster_entries_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" DROP CONSTRAINT "eligibility_review_events_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" DROP CONSTRAINT "eligibility_review_events_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."roster_entries" DROP CONSTRAINT "roster_entries_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."roster_entries" DROP CONSTRAINT "roster_entries_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."roster_entries" DROP CONSTRAINT "roster_entries_latest_roster_revision_id_roster_revisions_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" DROP CONSTRAINT "roster_revisions_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."application_versions" DROP CONSTRAINT "application_versions_application_id_applications_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."application_versions" DROP CONSTRAINT "application_versions_roster_revision_id_roster_revisions_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" DROP CONSTRAINT "completed_round_results_round_id_recruitment_rounds_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" DROP CONSTRAINT "completed_round_results_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" DROP CONSTRAINT "completed_round_results_application_id_applications_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" DROP CONSTRAINT "completed_round_results_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" DROP CONSTRAINT "participation_decisions_round_id_recruitment_rounds_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" DROP CONSTRAINT "participation_decisions_source_round_result_id_completed_round_results_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" DROP CONSTRAINT "participation_decisions_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."selections" DROP CONSTRAINT "selections_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."selections" DROP CONSTRAINT "selections_application_id_applications_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."selections" DROP CONSTRAINT "selections_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."selections" DROP CONSTRAINT "selections_final_round_result_id_completed_round_results_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "verified_offers_season_membership_id_season_memberships_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "verified_offers_drive_id_drives_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "verified_offers_drive_role_id_drive_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."verified_offers" DROP CONSTRAINT "verified_offers_selection_id_selections_id_fk";
--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD COLUMN "season_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD COLUMN "season_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD COLUMN "season_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD COLUMN "drive_role_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD COLUMN "drive_role_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."recruitment_rounds" ADD CONSTRAINT "uq_recruitment_rounds_role_id" UNIQUE("drive_role_id","id");--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "uq_roster_entries_role_member_id" UNIQUE("drive_role_id","season_membership_id","id");--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "uq_roster_revisions_role_id" UNIQUE("drive_role_id","id");--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "uq_roster_revisions_season_role_id" UNIQUE("season_id","drive_role_id","id");--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "uq_applications_role_id" UNIQUE("drive_role_id","id");--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "uq_applications_role_member_id" UNIQUE("drive_role_id","season_membership_id","id");--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "uq_completed_round_results_role_member_id" UNIQUE("drive_role_id","season_membership_id","id");--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "uq_selections_role_member_id" UNIQUE("drive_role_id","season_membership_id","id");--> statement-breakpoint
ALTER TABLE "app"."roster_revision_members" ADD CONSTRAINT "fk_roster_rev_members_revision" FOREIGN KEY ("season_id","drive_role_id","roster_revision_id") REFERENCES "app"."roster_revisions"("season_id","drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revision_members" ADD CONSTRAINT "fk_roster_rev_members_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_roster_rev_members_role_member" ON "app"."roster_revision_members" USING btree ("drive_role_id","season_membership_id");--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "fk_eligibility_appeals_season_role" FOREIGN KEY ("season_id","drive_role_id") REFERENCES "app"."drive_roles"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "fk_eligibility_appeals_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_review_events" ADD CONSTRAINT "fk_elig_review_events_roster_entry" FOREIGN KEY ("drive_role_id","season_membership_id","roster_entry_id") REFERENCES "app"."roster_entries"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "fk_roster_entries_season_role" FOREIGN KEY ("season_id","drive_role_id") REFERENCES "app"."drive_roles"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "fk_roster_entries_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_entries" ADD CONSTRAINT "fk_roster_entries_role_revision" FOREIGN KEY ("drive_role_id","latest_roster_revision_id") REFERENCES "app"."roster_revisions"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "roster_revisions_season_id_placement_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "app"."placement_seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "fk_roster_revisions_season_role" FOREIGN KEY ("season_id","drive_role_id") REFERENCES "app"."drive_roles"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "fk_app_versions_role_app" FOREIGN KEY ("drive_role_id","application_id") REFERENCES "app"."applications"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "fk_app_versions_role_roster" FOREIGN KEY ("drive_role_id","roster_revision_id") REFERENCES "app"."roster_revisions"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "fk_round_results_role_round" FOREIGN KEY ("drive_role_id","round_id") REFERENCES "app"."recruitment_rounds"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "fk_round_results_role_member_app" FOREIGN KEY ("drive_role_id","season_membership_id","application_id") REFERENCES "app"."applications"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "fk_participation_role_round" FOREIGN KEY ("drive_role_id","round_id") REFERENCES "app"."recruitment_rounds"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "fk_participation_source_result" FOREIGN KEY ("drive_role_id","season_membership_id","source_round_result_id") REFERENCES "app"."completed_round_results"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "fk_selections_role_member_app" FOREIGN KEY ("drive_role_id","season_membership_id","application_id") REFERENCES "app"."applications"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."selections" ADD CONSTRAINT "fk_selections_role_member_result" FOREIGN KEY ("drive_role_id","season_membership_id","final_round_result_id") REFERENCES "app"."completed_round_results"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "fk_verified_offers_season_member" FOREIGN KEY ("season_id","season_membership_id") REFERENCES "app"."season_memberships"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "fk_verified_offers_season_drive" FOREIGN KEY ("season_id","drive_id") REFERENCES "app"."drives"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "fk_verified_offers_drive_role" FOREIGN KEY ("drive_id","drive_role_id") REFERENCES "app"."drive_roles"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "fk_verified_offers_role_member_selection" FOREIGN KEY ("drive_role_id","season_membership_id","selection_id") REFERENCES "app"."selections"("drive_role_id","season_membership_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_verified_offers_active_selection" ON "app"."verified_offers" USING btree ("selection_id") WHERE "app"."verified_offers"."selection_id" IS NOT NULL AND "app"."verified_offers"."verification_status" <> 'REVOKED_WITH_REASON';--> statement-breakpoint
ALTER TABLE "app"."academic_correction_requests" ADD CONSTRAINT "chk_academic_correction_decision_complete" CHECK ("app"."academic_correction_requests"."status" = 'SUBMITTED' OR ("app"."academic_correction_requests"."reviewed_by_user_id" IS NOT NULL AND "app"."academic_correction_requests"."reviewed_at" IS NOT NULL AND char_length(btrim(coalesce("app"."academic_correction_requests"."review_reason", ''))) > 0));--> statement-breakpoint
ALTER TABLE "app"."academic_semester_records" ADD CONSTRAINT "chk_academic_sem_cgpa_bounds" CHECK ("app"."academic_semester_records"."cgpa_value" <> 'NaN'::numeric AND "app"."academic_semester_records"."cgpa_value" BETWEEN 0.00 AND 10.00);--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "chk_student_profiles_ug_score" CHECK ("app"."student_profiles"."ug_cgpa" IS NULL OR ("app"."student_profiles"."ug_score_scale" IS NOT NULL AND "app"."student_profiles"."ug_cgpa" <> 'NaN'::numeric AND (("app"."student_profiles"."ug_score_scale" = 'PERCENTAGE' AND "app"."student_profiles"."ug_cgpa" BETWEEN 0 AND 100) OR ("app"."student_profiles"."ug_score_scale" = 'CGPA_10' AND "app"."student_profiles"."ug_cgpa" BETWEEN 0 AND 10) OR ("app"."student_profiles"."ug_score_scale" = 'CGPA_4' AND "app"."student_profiles"."ug_cgpa" BETWEEN 0 AND 4))));--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "chk_student_profiles_bonafide_verified" CHECK ("app"."student_profiles"."bonafide_status" <> 'VERIFIED' OR ("app"."student_profiles"."bonafide_verified_by_user_id" IS NOT NULL AND "app"."student_profiles"."bonafide_verified_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "chk_student_profiles_tenth_score" CHECK ("app"."student_profiles"."tenth_score" IS NULL OR ("app"."student_profiles"."tenth_score_scale" IS NOT NULL AND "app"."student_profiles"."tenth_score" <> 'NaN'::numeric AND (("app"."student_profiles"."tenth_score_scale" = 'PERCENTAGE' AND "app"."student_profiles"."tenth_score" BETWEEN 0 AND 100) OR ("app"."student_profiles"."tenth_score_scale" = 'CGPA_10' AND "app"."student_profiles"."tenth_score" BETWEEN 0 AND 10) OR ("app"."student_profiles"."tenth_score_scale" = 'CGPA_4' AND "app"."student_profiles"."tenth_score" BETWEEN 0 AND 4))));--> statement-breakpoint
ALTER TABLE "app"."student_profiles" ADD CONSTRAINT "chk_student_profiles_twelfth_score" CHECK ("app"."student_profiles"."twelfth_score" IS NULL OR ("app"."student_profiles"."twelfth_score_scale" IS NOT NULL AND "app"."student_profiles"."twelfth_score" <> 'NaN'::numeric AND (("app"."student_profiles"."twelfth_score_scale" = 'PERCENTAGE' AND "app"."student_profiles"."twelfth_score" BETWEEN 0 AND 100) OR ("app"."student_profiles"."twelfth_score_scale" = 'CGPA_10' AND "app"."student_profiles"."twelfth_score" BETWEEN 0 AND 10) OR ("app"."student_profiles"."twelfth_score_scale" = 'CGPA_4' AND "app"."student_profiles"."twelfth_score" BETWEEN 0 AND 4))));--> statement-breakpoint
ALTER TABLE "app"."writeback_records" ADD CONSTRAINT "chk_writeback_key_nonempty" CHECK (char_length(btrim("app"."writeback_records"."writeback_idempotency_key")) > 0);--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_closed_timestamp" CHECK ("app"."drive_roles"."status" <> 'CLOSED' OR "app"."drive_roles"."closed_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_ctc_nonneg" CHECK ("app"."drive_roles"."annual_ctc_inr" IS NULL OR ("app"."drive_roles"."annual_ctc_inr" >= 0 AND "app"."drive_roles"."annual_ctc_inr" <> 'NaN'::numeric));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_stipend_nonneg" CHECK ("app"."drive_roles"."monthly_stipend_inr" IS NULL OR ("app"."drive_roles"."monthly_stipend_inr" >= 0 AND "app"."drive_roles"."monthly_stipend_inr" <> 'NaN'::numeric));--> statement-breakpoint
ALTER TABLE "app"."drive_roles" ADD CONSTRAINT "chk_drive_roles_publish_complete" CHECK ("app"."drive_roles"."status" <> 'PUBLISHED_OPEN' OR ("app"."drive_roles"."cutoff_at" IS NOT NULL AND "app"."drive_roles"."published_at" IS NOT NULL AND ("app"."drive_roles"."annual_ctc_inr" IS NOT NULL OR "app"."drive_roles"."monthly_stipend_inr" IS NOT NULL)));--> statement-breakpoint
ALTER TABLE "app"."eligibility_appeals" ADD CONSTRAINT "chk_eligibility_appeals_decision_complete" CHECK ("app"."eligibility_appeals"."status" IN ('SUBMITTED', 'LATE_PENDING_POLICY') OR ("app"."eligibility_appeals"."decided_by_user_id" IS NOT NULL AND "app"."eligibility_appeals"."decided_at" IS NOT NULL AND char_length(btrim(coalesce("app"."eligibility_appeals"."decision_reason", ''))) > 0));--> statement-breakpoint
ALTER TABLE "app"."roster_revisions" ADD CONSTRAINT "chk_roster_revisions_hash_len" CHECK (char_length("app"."roster_revisions"."normalized_set_hash") = 64);--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "chk_application_versions_cgpa_bounds" CHECK ("app"."application_versions"."snapshot_cgpa_latest" IS NULL OR ("app"."application_versions"."snapshot_cgpa_latest" <> 'NaN'::numeric AND "app"."application_versions"."snapshot_cgpa_latest" BETWEEN 0.00 AND 10.00));--> statement-breakpoint
ALTER TABLE "app"."applications" ADD CONSTRAINT "chk_applications_idem_pair" CHECK (("app"."applications"."idempotency_key" IS NULL) = ("app"."applications"."idempotency_payload_sha256" IS NULL));--> statement-breakpoint
ALTER TABLE "app"."completed_round_results" ADD CONSTRAINT "chk_round_results_published_actor" CHECK ("app"."completed_round_results"."published_at" IS NULL OR "app"."completed_round_results"."published_by_user_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."participation_decisions" ADD CONSTRAINT "chk_participation_override_reason" CHECK ("app"."participation_decisions"."override_by_user_id" IS NULL OR char_length(btrim(coalesce("app"."participation_decisions"."override_reason", ''))) > 0);--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "chk_verified_offers_ref_chain" CHECK (("app"."verified_offers"."drive_role_id" IS NULL OR "app"."verified_offers"."drive_id" IS NOT NULL) AND ("app"."verified_offers"."selection_id" IS NULL OR "app"."verified_offers"."drive_role_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "chk_verified_offers_nonempty_refs" CHECK (char_length(btrim("app"."verified_offers"."evidence_ref")) > 0 AND char_length(btrim("app"."verified_offers"."writeback_idempotency_key")) > 0);--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "chk_verified_offers_ctc_nonneg" CHECK ("app"."verified_offers"."annual_ctc_inr" IS NULL OR ("app"."verified_offers"."annual_ctc_inr" >= 0 AND "app"."verified_offers"."annual_ctc_inr" <> 'NaN'::numeric));--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "chk_verified_offers_stipend_nonneg" CHECK ("app"."verified_offers"."monthly_stipend_inr" IS NULL OR ("app"."verified_offers"."monthly_stipend_inr" >= 0 AND "app"."verified_offers"."monthly_stipend_inr" <> 'NaN'::numeric));--> statement-breakpoint
ALTER TABLE "app"."verified_offers" ADD CONSTRAINT "chk_verified_offers_prefinal_origin" CHECK ("app"."verified_offers"."is_prefinal_ppo" = ("app"."verified_offers"."offer_origin" = 'PRE_FINAL_YEAR_PPO'));--> statement-breakpoint
ALTER TABLE "app"."delivery_attempts" ADD CONSTRAINT "chk_delivery_attempts_accept_msg_id" CHECK ("app"."delivery_attempts"."status" <> 'ACCEPTED_BY_PROVIDER' OR char_length(btrim(coalesce("app"."delivery_attempts"."provider_message_id", ''))) > 0);--> statement-breakpoint
ALTER TABLE "app"."delivery_attempts" ADD CONSTRAINT "chk_delivery_attempts_finished_ts" CHECK ("app"."delivery_attempts"."status" NOT IN ('ACCEPTED_BY_PROVIDER', 'TRANSIENT_FAILED', 'FAILED_RETRY_EXHAUSTED', 'BOUNCED_AFTER_ACCEPT', 'DELIVERY_CONFIRMED') OR "app"."delivery_attempts"."finished_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "app"."logical_notifications" ADD CONSTRAINT "chk_logical_notifications_channel_status" CHECK (("app"."logical_notifications"."channel" = 'IN_APP' AND "app"."logical_notifications"."status" IN ('IN_APP_PUBLISHED', 'CANCELLED_OBSOLETE')) OR ("app"."logical_notifications"."channel" = 'EMAIL' AND "app"."logical_notifications"."status" <> 'IN_APP_PUBLISHED'));--> statement-breakpoint
ALTER TABLE "app"."notification_batches" ADD CONSTRAINT "chk_notification_batches_confirm_complete" CHECK ("app"."notification_batches"."status" <> 'CONFIRMED_ENQUEUED' OR ("app"."notification_batches"."confirmed_by_user_id" IS NOT NULL AND "app"."notification_batches"."confirmed_at" IS NOT NULL));