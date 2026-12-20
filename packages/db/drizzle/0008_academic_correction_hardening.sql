-- =============================================================================
-- Task 4.3 — Academic Record Corrections Hardening & Writeback Provenance
-- Forward-compatible migration preserving all existing rows.
-- Enforces:
-- - Exact season alignment via composite FK (season_id, season_membership_id)
-- - Source register revision tracking for stale-revision detection
-- - Duplicate open request prevention (partial unique index on SUBMITTED)
-- - Submission idempotency key + SHA-256 payload hash
-- - Forward-only workflow state machine & immutable provenance columns
-- - Defense-in-depth anti-self-review against season_memberships.user_id
-- =============================================================================

ALTER TABLE "app"."academic_correction_requests"
  ADD COLUMN IF NOT EXISTS "season_id" uuid,
  ADD COLUMN IF NOT EXISTS "semester_number" smallint,
  ADD COLUMN IF NOT EXISTS "score_scale" "app"."score_scale",
  ADD COLUMN IF NOT EXISTS "source_register_revision" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "idempotency_key" text,
  ADD COLUMN IF NOT EXISTS "payload_sha256" text,
  ADD COLUMN IF NOT EXISTS "writeback_id" uuid;
--> statement-breakpoint

-- Backfill season_id for any pre-existing rows
UPDATE "app"."academic_correction_requests" acr
SET "season_id" = sm."season_id"
FROM "app"."season_memberships" sm
WHERE sm."id" = acr."season_membership_id"
  AND acr."season_id" IS NULL;
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  ALTER COLUMN "season_id" SET NOT NULL;
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "fk_academic_corrections_season_member",
  ADD CONSTRAINT "fk_academic_corrections_season_member"
    FOREIGN KEY ("season_id", "season_membership_id")
    REFERENCES "app"."season_memberships" ("season_id", "id")
    ON DELETE RESTRICT;
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "fk_academic_corrections_writeback",
  ADD CONSTRAINT "fk_academic_corrections_writeback"
    FOREIGN KEY ("writeback_id")
    REFERENCES "app"."writeback_records" ("id")
    ON DELETE RESTRICT;
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "chk_academic_correction_sem_bounds",
  ADD CONSTRAINT "chk_academic_correction_sem_bounds"
    CHECK ("semester_number" IS NULL OR "semester_number" BETWEEN 1 AND 10);
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "chk_academic_correction_source_rev_nonneg",
  ADD CONSTRAINT "chk_academic_correction_source_rev_nonneg"
    CHECK ("source_register_revision" >= 0);
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "chk_academic_correction_idem_pair",
  ADD CONSTRAINT "chk_academic_correction_idem_pair"
    CHECK (("idempotency_key" IS NULL) = ("payload_sha256" IS NULL));
--> statement-breakpoint

ALTER TABLE "app"."academic_correction_requests"
  DROP CONSTRAINT IF EXISTS "chk_academic_correction_idem_hash_len",
  ADD CONSTRAINT "chk_academic_correction_idem_hash_len"
    CHECK ("payload_sha256" IS NULL OR char_length("payload_sha256") = 64);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_academic_correction_idem_key"
  ON "app"."academic_correction_requests" ("season_membership_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint

-- Prevent duplicate open correction requests for the same student field/semester
CREATE UNIQUE INDEX IF NOT EXISTS "uq_academic_correction_active_field"
  ON "app"."academic_correction_requests" (
    "season_membership_id",
    "field_name",
    COALESCE("semester_number", 0)
  )
  WHERE "status" = 'SUBMITTED';
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_academic_corrections_season_status_created"
  ON "app"."academic_correction_requests" ("season_id", "status", "created_at");
--> statement-breakpoint

CREATE OR REPLACE FUNCTION "app"."guard_academic_correction_request"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_member_user_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE on app.academic_correction_requests is forbidden'
      USING ERRCODE = '55000';
  END IF;

  -- Provenance / requested fields are strictly immutable after submission
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.season_id IS DISTINCT FROM OLD.season_id
     OR NEW.season_membership_id IS DISTINCT FROM OLD.season_membership_id
     OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id
     OR NEW.field_name IS DISTINCT FROM OLD.field_name
     OR NEW.semester_number IS DISTINCT FROM OLD.semester_number
     OR NEW.score_scale IS DISTINCT FROM OLD.score_scale
     OR NEW.current_value_snapshot IS DISTINCT FROM OLD.current_value_snapshot
     OR NEW.proposed_value IS DISTINCT FROM OLD.proposed_value
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.evidence_ref IS DISTINCT FROM OLD.evidence_ref
     OR NEW.source_register_revision IS DISTINCT FROM OLD.source_register_revision
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.payload_sha256 IS DISTINCT FROM OLD.payload_sha256
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: correction request % provenance columns cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  -- Forward-only state transitions
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'SUBMITTED'
       AND NEW.status IN ('APPROVED_PENDING_REGISTER_SYNC', 'REJECTED') THEN
      NULL;
    ELSIF OLD.status = 'APPROVED_PENDING_REGISTER_SYNC'
       AND NEW.status = 'RECONCILED_WITH_REGISTER' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'IMMUTABLE_RECORD: illegal correction status transition % -> % on %',
        OLD.status, NEW.status, OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  -- Terminal states cannot mutate decision/writeback metadata
  IF OLD.status IN ('RECONCILED_WITH_REGISTER', 'REJECTED') THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: terminal correction request % (%) cannot be modified', OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;

  -- Lock reviewer decision & writeback link once assigned
  IF OLD.reviewed_by_user_id IS NOT NULL
     AND (
       NEW.reviewed_by_user_id IS DISTINCT FROM OLD.reviewed_by_user_id
       OR NEW.review_reason IS DISTINCT FROM OLD.review_reason
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     ) THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: review decision on % cannot be overwritten', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.writeback_id IS NOT NULL
     AND NEW.writeback_id IS DISTINCT FROM OLD.writeback_id THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: writeback link on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.register_revision_acked IS NOT NULL
     AND NEW.register_revision_acked IS DISTINCT FROM OLD.register_revision_acked THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: register_revision_acked on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  -- Anti-self-review defense-in-depth against canonical membership owner
  IF NEW.reviewed_by_user_id IS NOT NULL THEN
    SELECT sm.user_id INTO v_member_user_id
    FROM "app"."season_memberships" sm
    WHERE sm.id = NEW.season_membership_id;

    IF v_member_user_id IS NOT NULL AND NEW.reviewed_by_user_id = v_member_user_id THEN
      RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: reviewer % cannot review own correction request %',
        NEW.reviewed_by_user_id, OLD.id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_academic_corrections_guard" ON "app"."academic_correction_requests";
CREATE TRIGGER "trg_academic_corrections_guard"
  BEFORE UPDATE OR DELETE ON "app"."academic_correction_requests"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_academic_correction_request"();
