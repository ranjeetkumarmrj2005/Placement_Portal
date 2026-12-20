-- =============================================================================
-- Task 4.4 — Append-Only Resume Link Version History
-- Forward-only idempotent migration preserving all existing rows.
-- Stores every profile/registration resume URL change immutably without
-- altering registration_receipt_snapshot or application_versions.
-- Preserves Q14 pending (URL reference only; NOT immutable PDF storage).
-- =============================================================================

CREATE TABLE IF NOT EXISTS "app"."resume_link_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "season_id" uuid NOT NULL,
  "season_membership_id" uuid NOT NULL,
  "version_number" integer NOT NULL,
  "resume_url" text,
  "link_type" text NOT NULL,
  "display_label" text,
  "change_source" text NOT NULL,
  "changed_by_user_id" uuid NOT NULL REFERENCES "app"."users"("id") ON DELETE RESTRICT,
  "idempotency_key" text,
  "payload_sha256" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "fk_resume_versions_season_member"
    FOREIGN KEY ("season_id", "season_membership_id")
    REFERENCES "app"."season_memberships" ("season_id", "id")
    ON DELETE RESTRICT,
  CONSTRAINT "uq_resume_versions_member_ver"
    UNIQUE ("season_membership_id", "version_number"),
  CONSTRAINT "chk_resume_versions_ver_pos"
    CHECK ("version_number" >= 1),
  CONSTRAINT "chk_resume_versions_url_https"
    CHECK ("resume_url" IS NULL OR ("resume_url" ~ '^https://' AND char_length("resume_url") <= 2048)),
  CONSTRAINT "chk_resume_versions_link_type"
    CHECK ("link_type" IN (
      'GOOGLE_DRIVE_FILE',
      'GOOGLE_DOCS',
      'GOOGLE_DRIVE_FOLDER',
      'DIRECT_PDF_URL',
      'OTHER_HTTPS_LINK',
      'CLEARED'
    )),
  CONSTRAINT "chk_resume_versions_url_type_consistent"
    CHECK (
      ("link_type" = 'CLEARED' AND "resume_url" IS NULL)
      OR ("link_type" <> 'CLEARED' AND "resume_url" IS NOT NULL)
    ),
  CONSTRAINT "chk_resume_versions_change_source"
    CHECK ("change_source" IN (
      'REGISTRATION_DRAFT',
      'REGISTRATION_SUBMIT',
      'PROFILE_UPDATE',
      'PROFILE_CLEARED',
      'SEED_BACKFILL'
    )),
  CONSTRAINT "chk_resume_versions_label_len"
    CHECK ("display_label" IS NULL OR char_length(btrim("display_label")) BETWEEN 1 AND 80),
  CONSTRAINT "chk_resume_versions_idem_pair"
    CHECK (("idempotency_key" IS NULL) = ("payload_sha256" IS NULL)),
  CONSTRAINT "chk_resume_versions_idem_hash_len"
    CHECK ("payload_sha256" IS NULL OR char_length("payload_sha256") = 64)
);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_resume_versions_idem_key"
  ON "app"."resume_link_versions" ("season_membership_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_resume_versions_season_member_created"
  ON "app"."resume_link_versions" ("season_id", "season_membership_id", "version_number" DESC);
--> statement-breakpoint

-- Enforce strict append-only immutability (UPDATE & DELETE rejected with ERRCODE 55000)
DROP TRIGGER IF EXISTS "trg_resume_link_versions_immutable" ON "app"."resume_link_versions";
CREATE TRIGGER "trg_resume_link_versions_immutable"
  BEFORE UPDATE OR DELETE ON "app"."resume_link_versions"
  FOR EACH ROW EXECUTE FUNCTION "app"."prevent_mutation"();
--> statement-breakpoint

-- Non-destructive backfill for any pre-existing membership that already stored a resume URL
INSERT INTO "app"."resume_link_versions" (
  "season_id",
  "season_membership_id",
  "version_number",
  "resume_url",
  "link_type",
  "display_label",
  "change_source",
  "changed_by_user_id",
  "created_at"
)
SELECT
  sm."season_id",
  sm."id",
  1,
  sm."current_resume_url",
  CASE
    WHEN sm."current_resume_url" ~* '^https://drive\.google\.com/drive/(u/[0-9]+/)?folders/' THEN 'GOOGLE_DRIVE_FOLDER'
    WHEN sm."current_resume_url" ~* '^https://drive\.google\.com/(file/d/|open\?|uc\?)' THEN 'GOOGLE_DRIVE_FILE'
    WHEN sm."current_resume_url" ~* '^https://docs\.google\.com/document/d/' THEN 'GOOGLE_DOCS'
    WHEN sm."current_resume_url" ~* '\.pdf($|\?|#)' THEN 'DIRECT_PDF_URL'
    ELSE 'OTHER_HTTPS_LINK'
  END,
  NULL,
  'SEED_BACKFILL',
  sm."user_id",
  COALESCE(sm."registered_at", sm."updated_at", clock_timestamp())
FROM "app"."season_memberships" sm
WHERE sm."current_resume_url" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "app"."resume_link_versions" rlv
    WHERE rlv."season_membership_id" = sm."id"
  );
