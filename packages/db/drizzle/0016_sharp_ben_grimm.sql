CREATE TYPE "app"."drive_document_category" AS ENUM('JD', 'COMPENSATION_SHEET', 'PROCESS_NOTES', 'SUPPORTING', 'OTHER');--> statement-breakpoint
CREATE TYPE "app"."drive_document_status" AS ENUM('ACTIVE', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "app"."drive_document_visibility" AS ENUM('STUDENT_VISIBLE', 'INTERNAL_ONLY');--> statement-breakpoint
CREATE TYPE "app"."reconfirmation_status" AS ENUM('NOT_REQUIRED', 'PENDING', 'CONFIRMED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "app"."drive_document_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"linked_by_user_id" uuid NOT NULL,
	"linked_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"unlinked_by_user_id" uuid,
	"unlinked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "app"."drive_document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"drive_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text DEFAULT 'application/pdf' NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256_hex" text NOT NULL,
	"storage_key" text NOT NULL,
	"change_reason" text,
	"uploaded_by_user_id" uuid NOT NULL,
	"acting_role_context" "app"."acting_role_context" NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_document_versions_doc_ver" UNIQUE("document_id","version_no"),
	CONSTRAINT "uq_drive_document_versions_storage_key" UNIQUE("storage_key"),
	CONSTRAINT "chk_drive_document_versions_ver_pos" CHECK ("app"."drive_document_versions"."version_no" >= 1),
	CONSTRAINT "chk_drive_document_versions_mime_pdf" CHECK ("app"."drive_document_versions"."mime_type" = 'application/pdf'),
	CONSTRAINT "chk_drive_document_versions_size_bounds" CHECK ("app"."drive_document_versions"."byte_size" >= 64 AND "app"."drive_document_versions"."byte_size" <= 10485760),
	CONSTRAINT "chk_drive_document_versions_sha256_len" CHECK (char_length("app"."drive_document_versions"."sha256_hex") = 64),
	CONSTRAINT "chk_drive_document_versions_filename_nonempty" CHECK (char_length(btrim("app"."drive_document_versions"."original_filename")) > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."drive_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drive_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"category" "app"."drive_document_category" DEFAULT 'JD' NOT NULL,
	"visibility" "app"."drive_document_visibility" DEFAULT 'STUDENT_VISIBLE' NOT NULL,
	"is_drive_common" boolean DEFAULT false NOT NULL,
	"status" "app"."drive_document_status" DEFAULT 'ACTIVE' NOT NULL,
	"active_version_no" integer DEFAULT 1 NOT NULL,
	"archive_reason" text,
	"archived_by_user_id" uuid,
	"archived_at" timestamp with time zone,
	"created_by_user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_drive_documents_drive_id" UNIQUE("drive_id","id"),
	CONSTRAINT "chk_drive_documents_title_nonempty" CHECK (char_length(btrim("app"."drive_documents"."title")) > 0),
	CONSTRAINT "chk_drive_documents_active_ver_pos" CHECK ("app"."drive_documents"."active_version_no" >= 1),
	CONSTRAINT "chk_drive_documents_version_pos" CHECK ("app"."drive_documents"."version" >= 1),
	CONSTRAINT "chk_drive_documents_archive_complete" CHECK ("app"."drive_documents"."status" <> 'ARCHIVED' OR ("app"."drive_documents"."archived_at" IS NOT NULL AND char_length(btrim(coalesce("app"."drive_documents"."archive_reason", ''))) > 0))
);
--> statement-breakpoint
CREATE TABLE "app"."application_reconfirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"drive_role_id" uuid NOT NULL,
	"drive_role_revision_id" uuid NOT NULL,
	"status" "app"."reconfirmation_status" DEFAULT 'PENDING' NOT NULL,
	"expires_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "uq_app_reconfirm_app_rev" UNIQUE("application_id","drive_role_revision_id")
);
--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" DROP CONSTRAINT "chk_drive_role_revisions_change_type";--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD COLUMN "revoked_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD COLUMN "revoke_reason" text;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD COLUMN "change_categories" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD COLUMN "is_material_change" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD COLUMN "requires_reconfirmation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD COLUMN "reconfirmation_cutoff_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD COLUMN "linked_document_version_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD COLUMN "drive_role_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD COLUMN "jd_document_version_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."drive_document_roles" ADD CONSTRAINT "drive_document_roles_linked_by_user_id_users_id_fk" FOREIGN KEY ("linked_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_document_roles" ADD CONSTRAINT "drive_document_roles_unlinked_by_user_id_users_id_fk" FOREIGN KEY ("unlinked_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_document_roles" ADD CONSTRAINT "fk_drive_document_roles_drive_doc" FOREIGN KEY ("drive_id","document_id") REFERENCES "app"."drive_documents"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_document_roles" ADD CONSTRAINT "fk_drive_document_roles_drive_role" FOREIGN KEY ("drive_id","drive_role_id") REFERENCES "app"."drive_roles"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_document_versions" ADD CONSTRAINT "drive_document_versions_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_document_versions" ADD CONSTRAINT "fk_drive_document_versions_drive_doc" FOREIGN KEY ("drive_id","document_id") REFERENCES "app"."drive_documents"("drive_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_documents" ADD CONSTRAINT "drive_documents_archived_by_user_id_users_id_fk" FOREIGN KEY ("archived_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_documents" ADD CONSTRAINT "drive_documents_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_documents" ADD CONSTRAINT "fk_drive_documents_season_drive" FOREIGN KEY ("season_id","drive_id") REFERENCES "app"."drives"("season_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_reconfirmations" ADD CONSTRAINT "application_reconfirmations_drive_role_revision_id_drive_role_revisions_id_fk" FOREIGN KEY ("drive_role_revision_id") REFERENCES "app"."drive_role_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_reconfirmations" ADD CONSTRAINT "fk_app_reconfirm_role_app" FOREIGN KEY ("drive_role_id","application_id") REFERENCES "app"."applications"("drive_role_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_drive_document_roles_active" ON "app"."drive_document_roles" USING btree ("document_id","drive_role_id") WHERE "app"."drive_document_roles"."unlinked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_drive_document_roles_role" ON "app"."drive_document_roles" USING btree ("drive_role_id","unlinked_at");--> statement-breakpoint
CREATE INDEX "idx_drive_document_versions_doc_time" ON "app"."drive_document_versions" USING btree ("document_id","uploaded_at");--> statement-breakpoint
CREATE INDEX "idx_drive_documents_drive_status" ON "app"."drive_documents" USING btree ("drive_id","status","visibility");--> statement-breakpoint
CREATE INDEX "idx_app_reconfirm_status_exp" ON "app"."application_reconfirmations" USING btree ("status","expires_at");--> statement-breakpoint
ALTER TABLE "app"."drive_assignments" ADD CONSTRAINT "drive_assignments_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "app"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."application_versions" ADD CONSTRAINT "application_versions_drive_role_revision_id_drive_role_revisions_id_fk" FOREIGN KEY ("drive_role_revision_id") REFERENCES "app"."drive_role_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."drive_role_revisions" ADD CONSTRAINT "chk_drive_role_revisions_change_type" CHECK ("app"."drive_role_revisions"."change_type" IN ('CREATED', 'UPDATED', 'PUBLISHED', 'DEADLINE_CHANGED', 'REOPENED', 'CLOSED', 'CANCELLED'));