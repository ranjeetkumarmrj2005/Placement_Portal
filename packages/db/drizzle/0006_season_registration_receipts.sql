-- =============================================================================
-- Task 4.2 — Season Registration Draft, Receipt, Idempotency & Integrity Guard
-- Forward-compatible with existing Task 3.3 seeded rows (receipt/idempotency
-- columns remain nullable for legacy pre-receipt seeds; new submissions populate
-- all receipt/idempotency columns atomically).
-- =============================================================================

ALTER TABLE "app"."season_memberships"
  ADD COLUMN IF NOT EXISTS "draft_saved_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "registration_receipt_code" text,
  ADD COLUMN IF NOT EXISTS "registration_idempotency_key" text,
  ADD COLUMN IF NOT EXISTS "registration_payload_sha256" text,
  ADD COLUMN IF NOT EXISTS "registration_confirmed_at" timestamp with time zone;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_season_memberships_receipt_code"
  ON "app"."season_memberships" ("registration_receipt_code")
  WHERE "registration_receipt_code" IS NOT NULL;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_season_memberships_season_idem_key"
  ON "app"."season_memberships" ("season_id", "registration_idempotency_key")
  WHERE "registration_idempotency_key" IS NOT NULL;
--> statement-breakpoint

ALTER TABLE "app"."season_memberships"
  DROP CONSTRAINT IF EXISTS "chk_season_memberships_submitted_complete",
  ADD CONSTRAINT "chk_season_memberships_submitted_complete"
    CHECK ("registration_status" NOT IN ('VERIFIED_ACTIVE', 'PENDING_VERIFY') OR "registered_at" IS NOT NULL);
--> statement-breakpoint

ALTER TABLE "app"."season_memberships"
  DROP CONSTRAINT IF EXISTS "chk_season_memberships_idem_pair",
  ADD CONSTRAINT "chk_season_memberships_idem_pair"
    CHECK (("registration_idempotency_key" IS NULL) = ("registration_payload_sha256" IS NULL));
--> statement-breakpoint

ALTER TABLE "app"."season_memberships"
  DROP CONSTRAINT IF EXISTS "chk_season_memberships_idem_hash_len",
  ADD CONSTRAINT "chk_season_memberships_idem_hash_len"
    CHECK ("registration_payload_sha256" IS NULL OR char_length("registration_payload_sha256") = 64);
--> statement-breakpoint

ALTER TABLE "app"."season_memberships"
  DROP CONSTRAINT IF EXISTS "chk_season_memberships_receipt_safe",
  ADD CONSTRAINT "chk_season_memberships_receipt_safe"
    CHECK (
      "registration_receipt_code" IS NULL
      OR (
        char_length(btrim("registration_receipt_code")) BETWEEN 6 AND 64
        AND "registration_receipt_code" !~ '^[=+\-@\t\r]'
      )
    );
--> statement-breakpoint

-- Defense-in-depth immutability guard for season registrations:
-- - Prevents reassigning a membership across seasons or users.
-- - Prevents reverting a submitted registration back to COHORT_PRELOADED or DRAFT.
-- - Prevents overwriting receipt code, idempotency pair, registered_at, or confirmed_at once recorded.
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

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_season_memberships_registration_guard" ON "app"."season_memberships";
CREATE TRIGGER "trg_season_memberships_registration_guard"
  BEFORE UPDATE ON "app"."season_memberships"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_season_membership_registration"();
