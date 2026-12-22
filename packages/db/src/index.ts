import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema/index.js';

export * from './schema/index.js';
export * from './test-db-guard.js';
export * from './synthetic-pdf.js';
export { and, asc, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';

export type PortalSchema = typeof schema;
export type DatabaseClient = {
  pool: Pool;
  db: NodePgDatabase<PortalSchema>;
};

/**
 * Creates a PostgreSQL connection pool wrapped by typed Drizzle ORM.
 */
export function createDatabaseClient(
  connectionString: string,
  overrides: Partial<PoolConfig> = {},
): DatabaseClient {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 3_000,
    ...overrides,
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}

export type DbHealthResult = {
  ok: boolean;
  latencyMs: number;
  serverTime?: string;
  detail?: string;
};

/**
 * Uses clock_timestamp() directly as PostgreSQL timestamptz (no AT TIME ZONE conversion)
 * to probe live connectivity without relying on transaction-start now().
 */
export async function checkDatabaseHealth(
  db: NodePgDatabase<PortalSchema>,
): Promise<DbHealthResult> {
  const start = performance.now();
  try {
    const result = await db.execute<{ effective_server_at: Date | string }>(
      sql`SELECT clock_timestamp() AS effective_server_at`,
    );
    const raw = result.rows[0]?.effective_server_at;
    const serverTime =
      raw instanceof Date ? raw.toISOString() : raw ? String(raw) : undefined;
    return {
      ok: true,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      serverTime,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      detail: err instanceof Error ? err.message : 'Database check failed',
    };
  }
}

export type RuntimeDbRole = 'portal_app' | 'portal_worker';

export interface SafePgBossOptions {
  connectionString: string;
  schema: string;
  migrate: false;
  supervise: boolean;
  reindex: false;
}

/**
 * Enforces least-privilege pg-boss configuration for runtime processes.
 * - `migrate: false` prevents runtime roles from attempting DDL or writing to pgboss.bam.
 * - `reindex: false` keeps REINDEX maintenance strictly with index owner `portal_migrator`.
 * - `supervise: false` on `portal_app` isolates background queue maintenance to the worker.
 * Schema creation/migrations run exclusively under `portal_migrator` via `migrate.ts`.
 */
export function buildSafePgBossConfig(
  role: RuntimeDbRole,
  connectionString: string,
  schema = 'pgboss',
): SafePgBossOptions {
  return {
    connectionString,
    schema,
    migrate: false,
    supervise: role === 'portal_worker',
    reindex: false,
  };
}

/**
 * Transaction-safe deterministic SHA-256 helper note:
 * Callers inserting idempotent rows (e.g. `logical_notifications`) MUST use
 * `onConflictDoNothing()` + SELECT/hash comparison (or a SAVEPOINT), never
 * catching raw PostgreSQL `23505` inside an outer transaction.
 */
export function assertSafeLocalResetUrl(connectionString: string): void {
  const parsed = new URL(connectionString);
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`SAFETY_ABORT: Unsupported protocol ${parsed.protocol}.`);
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error(
      'SAFETY_ABORT: Query parameters and fragments are forbidden in local reset/seed URLs.',
    );
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '::1']);
  const dbName = parsed.pathname.replace(/^\//, '');
  const allowedDbs = new Set(['placemd_dev', 'placemd_test']);
  if (!allowedHosts.has(hostname) || parsed.port !== '5433' || !allowedDbs.has(dbName)) {
    throw new Error(
      `SAFETY_ABORT: Refusing destructive reset on host=${hostname} port=${parsed.port || '(default)'} db=${dbName}. Only loopback port 5433 placemd_dev/placemd_test are permitted.`,
    );
  }
}
