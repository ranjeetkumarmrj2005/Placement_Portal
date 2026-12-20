-- =============================================================================
-- Task 4.3 Review Hardening — Prevent Overlapping In-Flight Correction Requests
-- Forward-only idempotent migration preserving all existing rows.
-- Expands `uq_academic_correction_active_field` from `SUBMITTED` only to BOTH
-- `SUBMITTED` and `APPROVED_PENDING_REGISTER_SYNC` so a second request for the
-- same student, field, and semester cannot conflict while an approved update
-- awaits official register confirmation.
-- =============================================================================

DROP INDEX IF EXISTS "app"."uq_academic_correction_active_field";
--> statement-breakpoint

CREATE UNIQUE INDEX "uq_academic_correction_active_field"
  ON "app"."academic_correction_requests" (
    "season_membership_id",
    "field_name",
    COALESCE("semester_number", 0)
  )
  WHERE "status" IN ('SUBMITTED', 'APPROVED_PENDING_REGISTER_SYNC');
