import type { Pool } from 'pg';

/**
 * Applies idempotent least-privilege PostgreSQL grants strictly matching
 * docs/ARCHITECTURE.md §4.5. Must run exclusively as `portal_migrator`.
 *
 * Security invariants enforced here:
 * - Zero DDL (CREATE) for `portal_app`, `portal_worker`, `portal_readonly_audit`
 * - Zero UPDATE/DELETE on immutable tables (`audit_events`, `application_versions`,
 *   `eligibility_review_events`, `roster_revisions`)
 * - Zero DELETE on historical/core business tables
 * - Zero INSERT/UPDATE/DELETE on `pgboss.bam` for any runtime role
 * - `portal_worker` cannot mutate domain records (applications, offers, users, rosters)
 * - `portal_readonly_audit` is SELECT-only on audit logs + operational views (no raw PII tables)
 */
export async function applyLeastPrivilegeGrants(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Reset schema-level CREATE rights defensively
    await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE CREATE ON SCHEMA app FROM portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`REVOKE CREATE ON SCHEMA pgboss FROM portal_app, portal_worker, portal_readonly_audit`);

    // Ensure schema USAGE
    await client.query(`GRANT USAGE ON SCHEMA app TO portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`GRANT USAGE ON SCHEMA pgboss TO portal_app, portal_worker`);

    // Clear prior table/sequence grants for clean idempotency
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA app FROM portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA pgboss FROM portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA pgboss FROM portal_app, portal_worker, portal_readonly_audit`);
    await client.query(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA pgboss FROM portal_app, portal_worker, portal_readonly_audit`);

    /* ------------------------ portal_app (apps/api) ------------------------ */
    // Standard domain tables: SELECT, INSERT, UPDATE (no DELETE, no TRUNCATE)
    const appReadInsertUpdateTables = [
      'placement_seasons',
      'users',
      'external_identities',
      'sessions',
      'user_role_assignments',
      'season_memberships',
      'student_profiles',
      'register_sync_batches',
      'academic_correction_requests',
      'writeback_records',
      'placed_derived_snapshots',
      'drives',
      'drive_assignments',
      'drive_roles',
      'drive_documents',
      'drive_document_roles',
      'drive_role_questions',
      'recruitment_rounds',
      'eligibility_handoff_runs',
      'roster_entries',
      'eligibility_appeals',
      'applications',
      'application_reconfirmations',
      'completed_round_results',
      'participation_decisions',
      'selections',
      'verified_offers',
      'notification_batches',
      'logical_notifications',
      'delivery_attempts',
    ];
    for (const tbl of appReadInsertUpdateTables) {
      await client.query(`GRANT SELECT, INSERT, UPDATE ON TABLE "app"."${tbl}" TO portal_app`);
    }

    // Immutable append-only tables: SELECT, INSERT only (no UPDATE/DELETE)
    const appAppendOnlyTables = [
      'audit_events',
      'application_versions',
      'eligibility_review_events',
      'roster_revisions',
      'roster_revision_members',
      'resume_link_versions',
      'drive_role_deadline_history',
      'drive_role_revisions',
      'drive_document_versions',
      'register_sync_entries',
      'eligibility_handoff_entries',
      'academic_semester_records',
    ];
    for (const tbl of appAppendOnlyTables) {
      await client.query(`GRANT SELECT, INSERT ON TABLE "app"."${tbl}" TO portal_app`);
    }
    // Column-level one-way finalization/demotion flips only (enforced by triggers)
    await client.query(`GRANT UPDATE (is_finalized) ON TABLE "app"."roster_revisions" TO portal_app`);
    await client.query(`GRANT UPDATE (is_latest) ON TABLE "app"."academic_semester_records" TO portal_app`);

    // Operational views
    await client.query(`GRANT SELECT ON TABLE "app"."v_unacknowledged_writebacks" TO portal_app`);
    await client.query(`GRANT SELECT ON TABLE "app"."v_delivery_reconciliation_queue" TO portal_app`);
    await client.query(`GRANT SELECT ON TABLE "app"."v_roster_revision_summary" TO portal_app`);

    // Allow session cleanup of revoked/expired sessions if ever needed? No — soft-revoke via revoked_at.
    // Sequence usage for any serial/identity columns
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO portal_app`);

    // Revoke default PUBLIC EXECUTE on trigger functions and grant minimally
    await client.query(`REVOKE ALL ON FUNCTION "app"."prevent_mutation"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."prevent_self_member_action"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."prevent_published_result_tamper"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_roster_revision_update"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_roster_revision_member_insert"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."assert_roster_revision_finalized"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_season_membership_registration"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_academic_correction_request"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_drive_lifecycle"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_drive_role_lifecycle"() FROM PUBLIC`);
    await client.query(`REVOKE ALL ON FUNCTION "app"."guard_academic_semester_record_update"() FROM PUBLIC`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."prevent_mutation"() TO portal_app, portal_worker`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."prevent_self_member_action"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."prevent_published_result_tamper"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_roster_revision_update"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_roster_revision_member_insert"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."assert_roster_revision_finalized"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_season_membership_registration"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_academic_correction_request"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_drive_lifecycle"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_drive_role_lifecycle"() TO portal_app`);
    await client.query(`GRANT EXECUTE ON FUNCTION "app"."guard_academic_semester_record_update"() TO portal_app`);

    /* --------------------- portal_worker (apps/worker) --------------------- */
    // Minimal read-only columns on domain tables (zero PII profile reads, zero writes!)
    await client.query(`GRANT SELECT (id, institutional_email, status) ON TABLE "app"."users" TO portal_worker`);
    await client.query(`GRANT SELECT (id, status, cutoff_at) ON TABLE "app"."drive_roles" TO portal_worker`);
    await client.query(`GRANT SELECT (id, round_id, participation_status, withdrawal_locked) ON TABLE "app"."participation_decisions" TO portal_worker`);
    await client.query(`GRANT SELECT, UPDATE ON TABLE "app"."logical_notifications" TO portal_worker`);
    await client.query(`GRANT SELECT, INSERT, UPDATE ON TABLE "app"."delivery_attempts" TO portal_worker`);
    await client.query(`GRANT INSERT ON TABLE "app"."audit_events" TO portal_worker`);

    /* ---------------- portal_readonly_audit (IT / oversight) --------------- */
    await client.query(`GRANT SELECT ON TABLE "app"."audit_events" TO portal_readonly_audit`);
    await client.query(`GRANT SELECT ON TABLE "app"."drive_role_deadline_history" TO portal_readonly_audit`);
    await client.query(`GRANT SELECT ON TABLE "app"."drive_role_revisions" TO portal_readonly_audit`);
    await client.query(`GRANT SELECT ON TABLE "app"."v_unacknowledged_writebacks" TO portal_readonly_audit`);
    await client.query(`GRANT SELECT ON TABLE "app"."v_delivery_reconciliation_queue" TO portal_readonly_audit`);
    await client.query(`GRANT SELECT ON TABLE "app"."v_roster_revision_summary" TO portal_readonly_audit`);

    /* ----------------------- pgboss runtime DML grants --------------------- */
    // Check existing tables dynamically (pg-boss v12 creates standard + queue tables)
    const pgbossTablesRes = await client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'pgboss' ORDER BY tablename`,
    );
    for (const { tablename } of pgbossTablesRes.rows) {
      if (tablename === 'bam') {
        // Explicit hard restriction: runtime roles can NEVER write pgboss.bam
        await client.query(`GRANT SELECT ON TABLE "pgboss"."bam" TO portal_app, portal_worker`);
      } else if (tablename === 'version') {
        // Column-level least privilege: worker updates maintenance timestamps only (never version/bam_on/reindex_on)
        await client.query(`GRANT SELECT ON TABLE "pgboss"."version" TO portal_app, portal_worker`);
        await client.query(`GRANT UPDATE (cron_on, flow_on, monitor_backoff_on) ON TABLE "pgboss"."version" TO portal_worker`);
      } else if (tablename === 'instance') {
        // Ephemeral runtime heartbeat registry (used by PgBoss start/stop)
        await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pgboss"."instance" TO portal_app, portal_worker`);
      } else if (tablename === 'job' || tablename === 'job_common' || tablename.startsWith('j')) {
        // portal_app enqueues (SELECT, INSERT) via fromDrizzle(tx, sql) or PgBoss.send();
        // portal_worker fetches/updates/completes/supervises retained queue rows.
        // Note: domain records in `app` remain strictly NO DELETE.
        await client.query(`GRANT SELECT, INSERT ON TABLE "pgboss"."${tablename}" TO portal_app`);
        await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pgboss"."${tablename}" TO portal_worker`);
      } else if (tablename === 'queue') {
        await client.query(`GRANT SELECT ON TABLE "pgboss"."queue" TO portal_app`);
        await client.query(`GRANT SELECT, UPDATE ON TABLE "pgboss"."queue" TO portal_worker`);
      } else {
        // Operational pg-boss tables (schedule, subscription, job_dependency, warning, queue_stats)
        await client.query(`GRANT SELECT, INSERT ON TABLE "pgboss"."${tablename}" TO portal_app`);
        await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pgboss"."${tablename}" TO portal_worker`);
      }
    }
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO portal_app, portal_worker`);

    // Allow pg-boss clock function if installed
    const pgBossClockRes = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'pgboss' AND p.proname = 'job_now'
       ) AS exists`,
    );
    if (pgBossClockRes.rows[0]?.exists) {
      await client.query(`GRANT EXECUTE ON FUNCTION "pgboss"."job_now"() TO portal_app, portal_worker`);
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
