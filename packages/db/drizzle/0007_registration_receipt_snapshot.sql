-- =============================================================================
-- Task 4.2 Review Hardening — Immutable Registration Receipt Snapshot
-- Stores the minimal point-in-time submission snapshot separately from mutable
-- profile, resume, and academic records so later updates never silently alter
-- historical registration receipts. Does NOT duplicate raw permanentAddress.
-- =============================================================================

ALTER TABLE "app"."season_memberships"
  ADD COLUMN IF NOT EXISTS "registration_receipt_snapshot" jsonb;
--> statement-breakpoint

ALTER TABLE "app"."season_memberships"
  DROP CONSTRAINT IF EXISTS "chk_season_memberships_snapshot_object",
  ADD CONSTRAINT "chk_season_memberships_snapshot_object"
    CHECK (
      "registration_receipt_snapshot" IS NULL
      OR jsonb_typeof("registration_receipt_snapshot") = 'object'
    );
--> statement-breakpoint

CREATE OR REPLACE FUNCTION "app"."guard_season_membership_registration"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.season_id IS DISTINCT FROM OLD.season_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: season_membership % cannot be reassigned across seasons or users', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registration_status IN ('VERIFIED_ACTIVE', 'PENDING_VERIFY')
     AND NEW.registration_status IN ('COHORT_PRELOADED', 'DRAFT') THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: submitted registration % cannot revert to %', OLD.id, NEW.registration_status
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registration_receipt_code IS NOT NULL
     AND NEW.registration_receipt_code IS DISTINCT FROM OLD.registration_receipt_code THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: registration receipt code on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registration_idempotency_key IS NOT NULL
     AND (
       NEW.registration_idempotency_key IS DISTINCT FROM OLD.registration_idempotency_key
       OR NEW.registration_payload_sha256 IS DISTINCT FROM OLD.registration_payload_sha256
     ) THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: registration idempotency record on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registered_at IS NOT NULL
     AND NEW.registered_at IS DISTINCT FROM OLD.registered_at THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: registered_at timestamp on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registration_confirmed_at IS NOT NULL
     AND NEW.registration_confirmed_at IS DISTINCT FROM OLD.registration_confirmed_at THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: registration_confirmed_at timestamp on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.registration_receipt_snapshot IS NOT NULL
     AND NEW.registration_receipt_snapshot IS DISTINCT FROM OLD.registration_receipt_snapshot THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: registration_receipt_snapshot on % cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;
