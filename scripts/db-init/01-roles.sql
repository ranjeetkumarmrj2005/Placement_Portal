-- =============================================================================
-- Local Development PostgreSQL Role Bootstrap (Task 3.2)
-- Creates the four least-privilege roles defined in docs/ARCHITECTURE.md §4.5.
-- Domain tables, migrations, pg-boss schema setup, and grants belong to Task 3.3.
-- Synthetic local-dev-only passwords! Never reuse outside isolated local Docker.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_migrator') THEN
    CREATE ROLE portal_migrator LOGIN PASSWORD 'local_dev_migrator_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    CREATE ROLE portal_app LOGIN PASSWORD 'local_dev_app_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_worker') THEN
    CREATE ROLE portal_worker LOGIN PASSWORD 'local_dev_worker_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_readonly_audit') THEN
    CREATE ROLE portal_readonly_audit LOGIN PASSWORD 'local_dev_readonly_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- Grant database-level CREATE solely to portal_migrator (required by Drizzle migrate's
-- `CREATE SCHEMA IF NOT EXISTS "app"` and pg-boss schema install/upgrade; never granted
-- to portal_app, portal_worker, or portal_readonly_audit).
DO $$
BEGIN
  EXECUTE format('GRANT CREATE ON DATABASE %I TO portal_migrator', current_database());
END
$$;

CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION portal_migrator;
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION portal_migrator;

-- Lock down default public creation rights (PostgreSQL 15+ default hardened here explicitly)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Runtime roles receive schema USAGE only in Task 3.2; exact table/DML grants follow in Task 3.3
-- (with INSERT/UPDATE explicitly withheld on pgboss.bam and UPDATE/DELETE withheld on audit_events).
GRANT USAGE ON SCHEMA app TO portal_app, portal_worker, portal_readonly_audit;
GRANT USAGE ON SCHEMA pgboss TO portal_app, portal_worker;
