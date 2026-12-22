-- =============================================================================
-- Task 5.1 — Drive & Role Lifecycle Triggers, Append-Only History Guards,
-- Least-Privilege Grants, and Non-Destructive Initial Revision Backfill
-- =============================================================================

-- 1. Append-only immutability on deadline history and role revisions
DROP TRIGGER IF EXISTS "trg_drive_role_deadline_history_immutable" ON "app"."drive_role_deadline_history";
CREATE TRIGGER "trg_drive_role_deadline_history_immutable"
  BEFORE UPDATE OR DELETE ON "app"."drive_role_deadline_history"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_drive_role_revisions_immutable" ON "app"."drive_role_revisions";
CREATE TRIGGER "trg_drive_role_revisions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."drive_role_revisions"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

-- Explicit least-privilege ACLs (SELECT + INSERT only for portal_app; SELECT only for audit)
REVOKE ALL ON TABLE "app"."drive_role_deadline_history" FROM PUBLIC;
REVOKE ALL ON TABLE "app"."drive_role_revisions" FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "app"."drive_role_deadline_history" FROM "portal_app", "portal_worker", "portal_readonly_audit";
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "app"."drive_role_revisions" FROM "portal_app", "portal_worker", "portal_readonly_audit";
GRANT SELECT, INSERT ON TABLE "app"."drive_role_deadline_history" TO "portal_app";
GRANT SELECT, INSERT ON TABLE "app"."drive_role_revisions" TO "portal_app";
GRANT SELECT ON TABLE "app"."drive_role_deadline_history" TO "portal_readonly_audit";
GRANT SELECT ON TABLE "app"."drive_role_revisions" TO "portal_readonly_audit";
--> statement-breakpoint

-- 2. Drive lifecycle & active-contact guard (A3: >=1 recruiter email/phone while any role is PUBLISHED_OPEN)
CREATE OR REPLACE FUNCTION "app"."guard_drive_lifecycle"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE on app.drives is forbidden'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status::text = 'CANCELLED' AND NEW.status::text <> 'CANCELLED' THEN
    RAISE EXCEPTION 'ILLEGAL_TRANSITION: cancelled drive % cannot be reopened', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status::text = 'PUBLISHED' AND NEW.status::text = 'DRAFT' THEN
    RAISE EXCEPTION 'ILLEGAL_TRANSITION: published drive % cannot revert to DRAFT', OLD.id
      USING ERRCODE = '55000';
  END IF;

  IF char_length(btrim(coalesce(NEW.recruiter_contact_email, ''))) = 0
     AND char_length(btrim(coalesce(NEW.recruiter_contact_phone, ''))) = 0
     AND EXISTS (
       SELECT 1 FROM "app"."drive_roles" dr
       WHERE dr.drive_id = NEW.id AND dr.status::text = 'PUBLISHED_OPEN'
     ) THEN
    RAISE EXCEPTION 'RECRUITER_CONTACT_REQUIRED: drive % has open published roles and must retain at least one recruiter email or phone', NEW.id
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_drives_lifecycle_guard" ON "app"."drives";
CREATE TRIGGER "trg_drives_lifecycle_guard"
  BEFORE UPDATE OR DELETE ON "app"."drives"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_drive_lifecycle"();
--> statement-breakpoint

-- 3. DriveRole lifecycle & parent-drive consistency guard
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
      RAISE EXCEPTION 'ILLEGAL_TRANSITION: closed role % cannot reopen to PUBLISHED_OPEN', OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF NEW.status::text = 'PUBLISHED_OPEN' THEN
    IF v_drive_status = 'CANCELLED' THEN
      RAISE EXCEPTION 'DRIVE_CANCELLED: cannot publish role under cancelled drive %', NEW.drive_id
        USING ERRCODE = '55000';
    END IF;
    IF char_length(btrim(coalesce(v_contact_email, ''))) = 0
       AND char_length(btrim(coalesce(v_contact_phone, ''))) = 0 THEN
      RAISE EXCEPTION 'RECRUITER_CONTACT_REQUIRED: role % cannot publish without recruiter email or phone on drive %', NEW.id, NEW.drive_id
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_drive_roles_lifecycle_guard" ON "app"."drive_roles";
CREATE TRIGGER "trg_drive_roles_lifecycle_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "app"."drive_roles"
  FOR EACH ROW EXECUTE FUNCTION "app"."guard_drive_role_lifecycle"();
--> statement-breakpoint

-- Lock down trigger function execution privileges from PUBLIC
REVOKE EXECUTE ON FUNCTION "app"."guard_drive_lifecycle"() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "app"."guard_drive_role_lifecycle"() FROM PUBLIC;
--> statement-breakpoint

-- 4. Non-destructive initial revision snapshot backfill for pre-existing roles
INSERT INTO "app"."drive_role_revisions" (
  "drive_role_id",
  "revision_no",
  "change_type",
  "change_reason",
  "snapshot_json",
  "changed_by_user_id",
  "acting_role_context",
  "changed_at"
)
SELECT
  dr."id",
  1,
  CASE WHEN dr."status"::text = 'PUBLISHED_OPEN' THEN 'PUBLISHED' ELSE 'CREATED' END,
  'Initial baseline record snapshot captured during Task 5.1 migration.',
  jsonb_build_object(
    'title', dr."title",
    'description', dr."description",
    'locations', dr."locations",
    'workMode', dr."work_mode",
    'jobType', dr."job_type",
    'ctcDisclosureStatus', dr."ctc_disclosure_status",
    'annualCtcInr', dr."annual_ctc_inr",
    'stipendDisclosureStatus', dr."stipend_disclosure_status",
    'monthlyStipendInr', dr."monthly_stipend_inr",
    'eligibilitySummaryText', dr."eligibility_summary_text",
    'cutoffAt', dr."cutoff_at",
    'status', dr."status",
    'backfill', true
  ),
  d."created_by_user_id",
  'ADMIN'::"app"."acting_role_context",
  dr."created_at"
FROM "app"."drive_roles" dr
JOIN "app"."drives" d ON d."id" = dr."drive_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "app"."drive_role_revisions" rev
  WHERE rev."drive_role_id" = dr."id"
);
