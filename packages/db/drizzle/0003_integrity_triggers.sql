-- =============================================================================
-- Additional Immutability Triggers (Task 3.3 Integrity & Security Verification)
-- =============================================================================

-- 1. Immutable approved roster member snapshot (protects approved roster contents
--    independently of mutable `app.roster_entries`).
DROP TRIGGER IF EXISTS "trg_roster_revision_members_immutable" ON "app"."roster_revision_members";
CREATE TRIGGER "trg_roster_revision_members_immutable"
  BEFORE UPDATE OR DELETE ON "app"."roster_revision_members"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

-- 2. Published round outcome tamper guard:
--    Once a round result row has `published_at IS NOT NULL`, DELETE is forbidden
--    and historical columns cannot be altered. Only supersession fields
--    (`is_superseded`, `superseded_by_id`, `correction_reason`, `version`, `updated_at`)
--    may transition forward (`false -> true` once).
CREATE OR REPLACE FUNCTION "app"."prevent_published_result_tamper"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE of published round result % is forbidden', OLD.id
        USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.published_at IS NOT NULL THEN
    IF NEW.round_id IS DISTINCT FROM OLD.round_id
       OR NEW.drive_role_id IS DISTINCT FROM OLD.drive_role_id
       OR NEW.application_id IS DISTINCT FROM OLD.application_id
       OR NEW.season_membership_id IS DISTINCT FROM OLD.season_membership_id
       OR NEW.outcome IS DISTINCT FROM OLD.outcome
       OR NEW.source_batch_ref IS DISTINCT FROM OLD.source_batch_ref
       OR NEW.published_by_user_id IS DISTINCT FROM OLD.published_by_user_id
       OR NEW.published_at IS DISTINCT FROM OLD.published_at
       OR NEW.revision_no IS DISTINCT FROM OLD.revision_no THEN
      RAISE EXCEPTION 'IMMUTABLE_RECORD: published round result % historical columns cannot be modified; insert a superseding row instead', OLD.id
        USING ERRCODE = '55000';
    END IF;

    IF OLD.is_superseded = true AND NEW.is_superseded = false THEN
      RAISE EXCEPTION 'IMMUTABLE_RECORD: superseded round result % cannot be un-superseded', OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_completed_round_results_immutable" ON "app"."completed_round_results";
CREATE TRIGGER "trg_completed_round_results_immutable"
  BEFORE UPDATE OR DELETE ON "app"."completed_round_results"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_published_result_tamper"();
