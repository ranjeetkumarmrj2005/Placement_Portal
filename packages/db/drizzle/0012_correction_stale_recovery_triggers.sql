-- =============================================================================
-- Batch 1 (PM-08, PM-09, PM-10) — Trigger Update for Stale Correction Recovery,
-- Historical Scale Snapshot Immutability, and Anti-Self-Supersede Enforcement
-- =============================================================================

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
     OR NEW.current_value_scale_snapshot IS DISTINCT FROM OLD.current_value_scale_snapshot
     OR NEW.proposed_value IS DISTINCT FROM OLD.proposed_value
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.evidence_ref IS DISTINCT FROM OLD.evidence_ref
     OR NEW.source_register_revision IS DISTINCT FROM OLD.source_register_revision
     OR NEW.source_contact_revision IS DISTINCT FROM OLD.source_contact_revision
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.payload_sha256 IS DISTINCT FROM OLD.payload_sha256
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: correction request % provenance columns cannot be altered', OLD.id
      USING ERRCODE = '55000';
  END IF;

  -- Forward-only state transitions (uses ::text to stay safe in single-tx fresh migrations after ADD VALUE)
  IF NEW.status::text IS DISTINCT FROM OLD.status::text THEN
    IF OLD.status::text = 'SUBMITTED'
       AND NEW.status::text IN ('APPROVED_PENDING_REGISTER_SYNC', 'REJECTED') THEN
      NULL;
    ELSIF OLD.status::text = 'APPROVED_PENDING_REGISTER_SYNC'
       AND NEW.status::text IN ('RECONCILED_WITH_REGISTER', 'SUPERSEDED_STALE') THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'IMMUTABLE_RECORD: illegal correction status transition % -> % on %',
        OLD.status, NEW.status, OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  -- Terminal states cannot mutate decision, writeback, or supersede metadata
  IF OLD.status::text IN ('RECONCILED_WITH_REGISTER', 'REJECTED', 'SUPERSEDED_STALE') THEN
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

  IF OLD.superseded_by_user_id IS NOT NULL
     AND (
       NEW.superseded_by_user_id IS DISTINCT FROM OLD.superseded_by_user_id
       OR NEW.superseded_reason IS DISTINCT FROM OLD.superseded_reason
       OR NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
       OR NEW.superseded_by_correction_id IS DISTINCT FROM OLD.superseded_by_correction_id
     ) THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: supersede metadata on % cannot be overwritten', OLD.id
      USING ERRCODE = '55000';
  END IF;

  -- Anti-self-review & anti-self-supersede defense-in-depth against canonical membership owner
  IF NEW.reviewed_by_user_id IS NOT NULL OR NEW.superseded_by_user_id IS NOT NULL THEN
    SELECT sm.user_id INTO v_member_user_id
    FROM "app"."season_memberships" sm
    WHERE sm.id = NEW.season_membership_id;

    IF v_member_user_id IS NOT NULL AND NEW.reviewed_by_user_id = v_member_user_id THEN
      RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: reviewer % cannot review own correction request %',
        NEW.reviewed_by_user_id, OLD.id
        USING ERRCODE = '42501';
    END IF;

    IF v_member_user_id IS NOT NULL AND NEW.superseded_by_user_id = v_member_user_id THEN
      RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: reviewer % cannot supersede own correction request %',
        NEW.superseded_by_user_id, OLD.id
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
