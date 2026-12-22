-- =============================================================================
-- Task 5.1 Review Corrections — Immutable Drive PDF Versions Trigger,
-- Least-Privilege ACLs, and Controlled Deadline-Extension Reopen Trigger
-- =============================================================================

-- 1. Append-only immutability on drive_document_versions
DROP TRIGGER IF EXISTS "trg_drive_document_versions_immutable" ON "app"."drive_document_versions";
CREATE TRIGGER "trg_drive_document_versions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."drive_document_versions"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

REVOKE ALL ON TABLE "app"."drive_document_versions" FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "app"."drive_document_versions" FROM "portal_app", "portal_worker", "portal_readonly_audit";
GRANT SELECT, INSERT ON TABLE "app"."drive_document_versions" TO "portal_app";
GRANT SELECT, INSERT, UPDATE ON TABLE "app"."drive_documents" TO "portal_app";
GRANT SELECT, INSERT, UPDATE ON TABLE "app"."drive_document_roles" TO "portal_app";
GRANT SELECT, INSERT, UPDATE ON TABLE "app"."application_reconfirmations" TO "portal_app";
--> statement-breakpoint

-- 2. Controlled reopen guard on app.drive_roles:
--    - DELETE remains unconditionally forbidden.
--    - CANCELLED remains strictly terminal (cannot reopen or modify status).
--    - PUBLISHED_OPEN -> DRAFT and CLOSED -> DRAFT remain forbidden.
--    - CLOSED -> PUBLISHED_OPEN is permitted ONLY when extending deadline strictly
--      into the future (NEW.cutoff_at > clock_timestamp() AND NEW.deadline_revision_no > OLD.deadline_revision_no
--      AND drive is NOT CANCELLED AND role has valid recruiter contact).
CREATE OR REPLACE FUNCTION "app"."guard_drive_role_lifecycle"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_drive_status text;
  v_contact_email text;
  v_contact_phone text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE on app.drive_roles is forbidden'
      USING ERRCODE = '55000';
  END IF;

  SELECT d.status::text, d.recruiter_contact_email, d.recruiter_contact_phone
    INTO v_drive_status, v_contact_email, v_contact_phone
  FROM "app"."drives" d
  WHERE d.id = NEW.drive_id;

  IF TG_OP = 'INSERT' THEN
    IF v_drive_status = 'CANCELLED' THEN
      RAISE EXCEPTION 'DRIVE_CANCELLED: cannot add role to cancelled drive %', NEW.drive_id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status::text = 'CANCELLED' AND NEW.status::text <> 'CANCELLED' THEN
      RAISE EXCEPTION 'ILLEGAL_TRANSITION: cancelled role % cannot be reopened', OLD.id
        USING ERRCODE = '55000';
    END IF;
    IF OLD.status::text IN ('PUBLISHED_OPEN', 'CLOSED') AND NEW.status::text = 'DRAFT' THEN
      RAISE EXCEPTION 'ILLEGAL_TRANSITION: role % cannot revert from % to DRAFT', OLD.id, OLD.status
        USING ERRCODE = '55000';
    END IF;
    IF OLD.status::text = 'CLOSED' AND NEW.status::text = 'PUBLISHED_OPEN' THEN
      IF NEW.cutoff_at IS NULL
         OR NEW.cutoff_at <= clock_timestamp()
         OR NEW.deadline_revision_no <= OLD.deadline_revision_no
         OR (OLD.cutoff_at IS NOT NULL AND NEW.cutoff_at <= OLD.cutoff_at) THEN
        RAISE EXCEPTION 'ILLEGAL_TRANSITION: closed role % can reopen only by extending deadline into the future with incremented deadline_revision_no', OLD.id
          USING ERRCODE = '55000';
      END IF;
    END IF;
  END IF;

  IF NEW.status::text = 'PUBLISHED_OPEN' THEN
    IF v_drive_status = 'CANCELLED' THEN
      RAISE EXCEPTION 'DRIVE_CANCELLED: cannot publish or reopen role under cancelled drive %', NEW.drive_id
        USING ERRCODE = '55000';
    END IF;
    IF char_length(btrim(coalesce(v_contact_email, ''))) = 0
       AND char_length(btrim(coalesce(v_contact_phone, ''))) = 0 THEN
      RAISE EXCEPTION 'RECRUITER_CONTACT_REQUIRED: role % cannot publish or reopen without recruiter email or phone on drive %', NEW.id, NEW.drive_id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION "app"."guard_drive_role_lifecycle"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."guard_drive_role_lifecycle"() TO "portal_app";
