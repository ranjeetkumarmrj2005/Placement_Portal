-- =============================================================================
-- Security Triggers, Immutability Guards & Operational Reconciliation Views
-- Task 3.3 — Defense-in-depth alongside server-side RBAC/COI authorization.
-- =============================================================================

-- 1. Unconditional immutability trigger for append-only audit & snapshot tables
CREATE OR REPLACE FUNCTION "app"."prevent_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: % on %.% is forbidden', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_audit_events_immutable" ON "app"."audit_events";
CREATE TRIGGER "trg_audit_events_immutable"
  BEFORE UPDATE OR DELETE ON "app"."audit_events"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_application_versions_immutable" ON "app"."application_versions";
CREATE TRIGGER "trg_application_versions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."application_versions"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_eligibility_review_events_immutable" ON "app"."eligibility_review_events";
CREATE TRIGGER "trg_eligibility_review_events_immutable"
  BEFORE UPDATE OR DELETE ON "app"."eligibility_review_events"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_roster_revisions_immutable" ON "app"."roster_revisions";
CREATE TRIGGER "trg_roster_revisions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."roster_revisions"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

-- 2. Defense-in-depth anti-self-approval / anti-self-modification trigger
--    Blocks actors from approving/verifying their own Bonafide, Selection, or Offer
--    even across dual-role identities (e.g., canonical USR-S11 = Student S11 / Coord C01).
CREATE OR REPLACE FUNCTION "app"."prevent_self_member_action"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  actor_id uuid;
  member_user_id uuid;
BEGIN
  actor_id := NULLIF(to_jsonb(NEW) ->> TG_ARGV[0], '')::uuid;
  IF actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sm.user_id INTO member_user_id
  FROM "app"."season_memberships" sm
  WHERE sm.id = NEW.season_membership_id;

  IF member_user_id IS NOT NULL AND actor_id = member_user_id THEN
    RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: actor % cannot modify own record on %.%', actor_id, TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_verified_offers_no_self" ON "app"."verified_offers";
CREATE TRIGGER "trg_verified_offers_no_self"
  BEFORE INSERT OR UPDATE OF "verified_by_user_id" ON "app"."verified_offers"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_self_member_action"('verified_by_user_id');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_selections_no_self" ON "app"."selections";
CREATE TRIGGER "trg_selections_no_self"
  BEFORE INSERT OR UPDATE OF "recorded_by_user_id" ON "app"."selections"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_self_member_action"('recorded_by_user_id');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_student_profiles_no_self_bonafide" ON "app"."student_profiles";
CREATE TRIGGER "trg_student_profiles_no_self_bonafide"
  BEFORE INSERT OR UPDATE OF "bonafide_verified_by_user_id" ON "app"."student_profiles"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_self_member_action"('bonafide_verified_by_user_id');
--> statement-breakpoint

-- 3. Operational read-only reconciliation & audit views (safe for portal_readonly_audit)
CREATE OR REPLACE VIEW "app"."v_unacknowledged_writebacks" AS
SELECT
  w."id",
  w."writeback_idempotency_key",
  s."code" AS "season_code",
  sm."roll_number",
  w."entity_type",
  w."entity_id",
  w."status",
  w."attempt_count",
  w."max_attempts",
  w."expected_register_rev",
  w."ack_id",
  w."acknowledged_register_rev",
  w."last_error_code",
  w."verified_at",
  w."created_at",
  w."updated_at"
FROM "app"."writeback_records" w
JOIN "app"."placement_seasons" s ON s."id" = w."season_id"
JOIN "app"."season_memberships" sm ON sm."id" = w."season_membership_id"
WHERE w."status" <> 'RECONCILED_ACKNOWLEDGED';
--> statement-breakpoint
CREATE OR REPLACE VIEW "app"."v_delivery_reconciliation_queue" AS
SELECT
  ln."id" AS "logical_notification_id",
  ln."business_event_id",
  ln."event_type",
  ln."event_revision",
  ln."channel",
  ln."status",
  ln."attempt_count",
  ln."max_retries",
  ln."claimed_by_worker_id",
  ln."lease_expires_at",
  ln."provider_message_id",
  ln."superseded_at",
  ln."created_at",
  ln."updated_at"
FROM "app"."logical_notifications" ln
WHERE ln."channel" = 'EMAIL'
  AND ln."status" IN ('UNCERTAIN_NEEDS_RECONCILE', 'DELIVERY_FAILED', 'BOUNCED_AFTER_ACCEPT');
--> statement-breakpoint
CREATE OR REPLACE VIEW "app"."v_roster_revision_summary" AS
SELECT
  rr."id" AS "roster_revision_id",
  dr."role_code",
  d."drive_code",
  rr."revision_no",
  rr."source_revision",
  rr."source_prepared_at",
  rr."academic_register_rev_at_approval",
  rr."approved_count",
  rr."added_count",
  rr."omitted_flagged_count",
  rr."approved_at"
FROM "app"."roster_revisions" rr
JOIN "app"."drive_roles" dr ON dr."id" = rr."drive_role_id"
JOIN "app"."drives" d ON d."id" = dr."drive_id";
