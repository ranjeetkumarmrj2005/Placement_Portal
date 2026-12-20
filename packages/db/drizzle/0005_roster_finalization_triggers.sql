-- =============================================================================
-- Finalized Eligibility Roster Revision Insert Guard (Task 3.3 Final Check)
-- Prevents inserting additional members into an already finalized roster
-- revision, tampering with finalized metadata, or committing an unfinalized or
-- count-mismatched revision (safe across flat transactions AND savepoints).
-- =============================================================================

-- 1. Replace unconditional trigger on roster_revisions with one-way finalization guard
DROP TRIGGER IF EXISTS "trg_roster_revisions_immutable" ON "app"."roster_revisions";

CREATE OR REPLACE FUNCTION "app"."guard_roster_revision_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_member_count integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE on app.roster_revisions is forbidden'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.is_finalized = true THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: finalized roster revision % cannot be modified or un-finalized', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.season_id IS DISTINCT FROM OLD.season_id
     OR NEW.drive_role_id IS DISTINCT FROM OLD.drive_role_id
     OR NEW.revision_no IS DISTINCT FROM OLD.revision_no
     OR NEW.source_handoff_run_id IS DISTINCT FROM OLD.source_handoff_run_id
     OR NEW.source_revision IS DISTINCT FROM OLD.source_revision
     OR NEW.source_prepared_at IS DISTINCT FROM OLD.source_prepared_at
     OR NEW.academic_register_rev_at_approval IS DISTINCT FROM OLD.academic_register_rev_at_approval
     OR NEW.normalized_set_hash IS DISTINCT FROM OLD.normalized_set_hash
     OR NEW.approved_count IS DISTINCT FROM OLD.approved_count
     OR NEW.added_count IS DISTINCT FROM OLD.added_count
     OR NEW.omitted_flagged_count IS DISTINCT FROM OLD.omitted_flagged_count
     OR NEW.approved_by_user_id IS DISTINCT FROM OLD.approved_by_user_id
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: roster revision % metadata columns cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF NEW.is_finalized = true THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id::text, 0));
    SELECT count(*)::integer INTO v_member_count
    FROM "app"."roster_revision_members"
    WHERE roster_revision_id = NEW.id;

    IF v_member_count <> NEW.approved_count THEN
      RAISE EXCEPTION 'IMMUTABLE_RECORD: roster revision % member count (%) does not match approved_count (%)',
        NEW.id, v_member_count, NEW.approved_count
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "trg_roster_revisions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."roster_revisions"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_roster_revision_update"();
--> statement-breakpoint

-- 2. Block INSERT into roster_revision_members when parent revision is already
--    finalized or has already reached approved_count (serialized via advisory lock).
CREATE OR REPLACE FUNCTION "app"."guard_roster_revision_member_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_is_finalized boolean;
  v_approved_count integer;
  v_member_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.roster_revision_id::text, 0));

  SELECT rr.is_finalized, rr.approved_count
    INTO v_is_finalized, v_approved_count
  FROM "app"."roster_revisions" rr
  WHERE rr.id = NEW.roster_revision_id;

  IF NOT FOUND THEN
    RETURN NEW; -- Let FK constraint raise 23503 cleanly
  END IF;

  IF v_is_finalized THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: cannot insert member into finalized roster revision %', NEW.roster_revision_id
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM "app"."roster_revision_members"
  WHERE roster_revision_id = NEW.roster_revision_id;

  IF v_member_count >= v_approved_count THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: roster revision % already reached approved_count (%)',
      NEW.roster_revision_id, v_approved_count
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_roster_revision_members_guard_insert" ON "app"."roster_revision_members";
CREATE TRIGGER "trg_roster_revision_members_guard_insert"
  BEFORE INSERT ON "app"."roster_revision_members"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_roster_revision_member_insert"();
--> statement-breakpoint

-- 3. Deferred COMMIT-time constraint trigger preventing committing unfinalized
--    or count-mismatched roster revisions (safe with nested savepoints).
CREATE OR REPLACE FUNCTION "app"."assert_roster_revision_finalized"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_is_finalized boolean;
  v_approved_count integer;
  v_member_count integer;
BEGIN
  SELECT rr.is_finalized, rr.approved_count
    INTO v_is_finalized, v_approved_count
  FROM "app"."roster_revisions" rr
  WHERE rr.id = NEW.id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_is_finalized IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: roster revision % cannot commit unfinalized (is_finalized must be true)', NEW.id
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM "app"."roster_revision_members"
  WHERE roster_revision_id = NEW.id;

  IF v_member_count <> v_approved_count THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: roster revision % committed member count (%) <> approved_count (%)',
      NEW.id, v_member_count, v_approved_count
      USING ERRCODE = '55000';
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_roster_revisions_assert_finalized" ON "app"."roster_revisions";
CREATE CONSTRAINT TRIGGER "trg_roster_revisions_assert_finalized"
  AFTER INSERT OR UPDATE ON "app"."roster_revisions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "app"."assert_roster_revision_finalized"();
