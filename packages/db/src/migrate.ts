import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';
import { applyLeastPrivilegeGrants } from './grants.js';

export const PORTAL_QUEUES = [
  'notification.email.dispatch',
  'notification.reminder.sweep',
  'drive.close.check',
] as const;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface MigrateOptions {
  migratorConnectionString: string;
  pgBossSchema?: string;
  migrationsFolder?: string;
}

/**
 * Runs ALL schema DDL strictly under `portal_migrator`:
 * 1. Versioned Drizzle SQL migrations (`app` schema, triggers, views)
 * 2. Official `pg-boss` v12 schema install/upgrade + pre-created portal queues
 *    (so runtime roles `portal_app` / `portal_worker` never need DDL!)
 * 3. Idempotent least-privilege PostgreSQL grants (with `pgboss.bam` write revoked)
 */
export async function runMigrations(options: MigrateOptions): Promise<void> {
  const pgBossSchema = options.pgBossSchema ?? 'pgboss';
  const migrationsFolder =
    options.migrationsFolder ?? path.resolve(__dirname, '../drizzle');

  const pool = new Pool({
    connectionString: options.migratorConnectionString,
    max: 4,
    connectionTimeoutMillis: 5_000,
  });

  try {
    const db = drizzle(pool);
    await migrate(db, {
      migrationsFolder,
      migrationsSchema: 'app',
      migrationsTable: '__drizzle_migrations',
    });

    // Install/upgrade pg-boss schema exclusively as portal_migrator
    const boss = new PgBoss({
      connectionString: options.migratorConnectionString,
      schema: pgBossSchema,
      migrate: true,
      supervise: false,
      schedule: false,
    });
    boss.on('error', (err) => {
      console.error('pg-boss migrator error:', err);
    });
    await boss.start();
    try {
      for (const queueName of PORTAL_QUEUES) {
        await boss.createQueue(queueName);
      }
    } finally {
      await boss.stop({ graceful: true });
    }

    // Re-apply idempotent least-privilege grants after any schema or queue changes
    await applyLeastPrivilegeGrants(pool);
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.MIGRATOR_DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'MIGRATOR_DATABASE_URL is required to run migrations (never use runtime roles for DDL).',
    );
  }
  const pgBossSchema = process.env.PGBOSS_SCHEMA || 'pgboss';
  await runMigrations({ migratorConnectionString: connectionString, pgBossSchema });
  process.stdout.write(
    `[placemd/db] Migrations, pg-boss schema (${pgBossSchema}), queues, and least-privilege grants applied cleanly.\n`,
  );
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectEntry) {
  main().catch((err) => {
    console.error('[placemd/db] Migration failed:', err);
    process.exit(1);
  });
}
