import { Client } from 'pg';

export interface TestDbTargetSpec {
  envName: string;
  connectionString: string | undefined;
  expectedRole?: string;
}

export interface ValidatedTestDbTarget {
  envName: string;
  connectionString: string;
  hostname: string;
  port: number;
  database: string;
  username: string;
  expectedRole?: string;
}

export interface TestDbPreflightProbe {
  db: string;
  usr: string;
  ver_num: number;
  ro: string;
}

export interface TestDbProbeClient {
  connect(): Promise<unknown>;
  query<T = Record<string, unknown>>(text: string): Promise<{ rows: T[] }>;
  end(): Promise<void>;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const FORBIDDEN_TEST_DBS = new Set(['placemd_dev', 'postgres', 'template0', 'template1']);

function normalizeHostname(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower;
}

function canonicalHostGroup(hostname: string): string {
  return LOOPBACK_HOSTS.has(hostname) ? 'loopback' : hostname;
}

/**
 * Pure, fail-closed validator for all test database connection strings.
 * Rejects missing, malformed, query-overridden (`?dbname=...`), wrong-port,
 * wrong-database (`placemd_dev`, `postgres`, etc.), non-loopback (outside
 * explicit CI opt-in), and mixed-endpoint configurations before opening any socket.
 */
export function validateTestDatabaseUrls(
  specs: readonly TestDbTargetSpec[],
  env: NodeJS.ProcessEnv = process.env,
): {
  targets: ValidatedTestDbTarget[];
  expectedDatabase: string;
  expectedPort: number;
  ciMode: boolean;
} {
  if (specs.length === 0) {
    throw new Error('TEST_DB_ISOLATION_ERROR: No test database targets supplied to preflight.');
  }

  const missing = specs
    .filter((s) => !s.connectionString || s.connectionString.trim() === '')
    .map((s) => s.envName);
  if (missing.length > 0) {
    throw new Error(
      `TEST_DB_ISOLATION_ERROR: Missing required test database env vars: ${missing.join(', ')}`,
    );
  }

  const ciMode = env.CI === 'true' && env.PLACEMD_ALLOW_CI_TEST_DB === '1';
  const expectedPort = ciMode && env.PLACEMD_CI_TEST_DB_PORT
    ? Number(env.PLACEMD_CI_TEST_DB_PORT)
    : 5433;
  if (!Number.isInteger(expectedPort) || expectedPort <= 0 || expectedPort > 65535) {
    throw new Error(`TEST_DB_ISOLATION_ERROR: Invalid expected test port: ${expectedPort}`);
  }
  if (expectedPort === 5432) {
    throw new Error(
      'TEST_DB_ISOLATION_ERROR: Port 5432 is forbidden for PlaceMD automated tests (reserved against host PostgreSQL 19).',
    );
  }

  const expectedDatabase = ciMode && env.PLACEMD_CI_TEST_DB_NAME
    ? env.PLACEMD_CI_TEST_DB_NAME.trim()
    : 'placemd_test';
  if (
    FORBIDDEN_TEST_DBS.has(expectedDatabase) ||
    !expectedDatabase.endsWith('_test') ||
    !/^[a-z0-9_]+$/.test(expectedDatabase)
  ) {
    throw new Error(
      `TEST_DB_ISOLATION_ERROR: Forbidden or non-test database name "${expectedDatabase}". Only dedicated *_test databases (default: placemd_test) are allowed.`,
    );
  }

  const allowedCiHost = ciMode && env.PLACEMD_CI_TEST_DB_HOST
    ? normalizeHostname(env.PLACEMD_CI_TEST_DB_HOST.trim())
    : null;

  const targets: ValidatedTestDbTarget[] = [];
  let referenceHostGroup: string | null = null;
  let referenceHostname: string | null = null;

  for (const spec of specs) {
    const raw = spec.connectionString!.trim();
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Malformed database URL in ${spec.envName}.`,
      );
    }

    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Unsupported protocol "${parsed.protocol}" in ${spec.envName}.`,
      );
    }

    // Reject query parameters and fragments that can override libpq host/port/dbname
    if (parsed.search !== '' || parsed.hash !== '') {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Query parameters or URL fragments are forbidden in ${spec.envName} (prevents libpq target override).`,
      );
    }

    const hostname = normalizeHostname(parsed.hostname);
    if (!hostname) {
      throw new Error(`TEST_DB_ISOLATION_ERROR: Missing hostname in ${spec.envName}.`);
    }

    const isLoopback = LOOPBACK_HOSTS.has(hostname);
    if (!isLoopback && !(ciMode && allowedCiHost && hostname === allowedCiHost)) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Non-loopback host "${hostname}" rejected in ${spec.envName}.`,
      );
    }

    if (parsed.port === '') {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Explicit port (${expectedPort}) is required in ${spec.envName}.`,
      );
    }
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port !== expectedPort) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Port ${parsed.port} in ${spec.envName} rejected; expected ${expectedPort}.`,
      );
    }

    const database = parsed.pathname.replace(/^\//, '');
    if (FORBIDDEN_TEST_DBS.has(database) || database !== expectedDatabase) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Database "${database}" in ${spec.envName} rejected; expected "${expectedDatabase}".`,
      );
    }

    const username = decodeURIComponent(parsed.username || '');
    const password = decodeURIComponent(parsed.password || '');
    if (!username || !password) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Missing credentials in ${spec.envName}.`,
      );
    }
    if (spec.expectedRole && username !== spec.expectedRole) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Unexpected database role "${username}" in ${spec.envName}; expected "${spec.expectedRole}".`,
      );
    }

    const hostGroup = canonicalHostGroup(hostname);
    if (referenceHostGroup === null) {
      referenceHostGroup = hostGroup;
      referenceHostname = hostname;
    } else if (hostGroup !== referenceHostGroup || hostname !== referenceHostname) {
      throw new Error(
        `TEST_DB_ISOLATION_ERROR: Mixed endpoints detected (${referenceHostname} vs ${hostname}) across test database env vars.`,
      );
    }

    targets.push({
      envName: spec.envName,
      connectionString: raw,
      hostname,
      port,
      database,
      username,
      expectedRole: spec.expectedRole,
    });
  }

  return { targets, expectedDatabase, expectedPort, ciMode };
}

function defaultProbeClientFactory(target: ValidatedTestDbTarget): TestDbProbeClient {
  return new Client({
    connectionString: target.connectionString,
    options: '-c default_transaction_read_only=on',
    connectionTimeoutMillis: 3_000,
    query_timeout: 3_000,
  });
}

/**
 * Full fail-closed preflight executed BEFORE any DDL, migration, fixture insert,
 * reset, or mutating test operation. Connects read-only to every target URL and
 * verifies live server-side `current_database()`, `current_user`, PostgreSQL major
 * version `18`, and `transaction_read_only = 'on'`.
 */
export async function assertLiveTestDatabaseIdentity(
  specs: readonly TestDbTargetSpec[],
  options: {
    env?: NodeJS.ProcessEnv;
    clientFactory?: (target: ValidatedTestDbTarget) => TestDbProbeClient;
  } = {},
): Promise<{
  expectedDatabase: string;
  expectedPort: number;
  verifiedTargets: Array<{ envName: string; db: string; usr: string; serverVersionNum: number }>;
}> {
  const { targets, expectedDatabase, expectedPort } = validateTestDatabaseUrls(
    specs,
    options.env ?? process.env,
  );
  const makeClient = options.clientFactory ?? defaultProbeClientFactory;
  const verifiedTargets: Array<{
    envName: string;
    db: string;
    usr: string;
    serverVersionNum: number;
  }> = [];

  for (const target of targets) {
    const client = makeClient(target);
    try {
      await client.connect();
      const res = await client.query<TestDbPreflightProbe>(
        `SELECT current_database() AS db,
                current_user AS usr,
                current_setting('server_version_num')::int AS ver_num,
                current_setting('transaction_read_only') AS ro`,
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Empty identity response from ${target.envName}.`,
        );
      }
      if (row.ro !== 'on') {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Preflight connection for ${target.envName} was not read-only (got transaction_read_only=${row.ro}).`,
        );
      }
      if (row.db !== expectedDatabase) {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Server reported current_database()="${row.db}" for ${target.envName}; expected "${expectedDatabase}".`,
        );
      }
      if (Math.floor(Number(row.ver_num) / 10_000) !== 18) {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Server reported PostgreSQL version ${row.ver_num} for ${target.envName}; major version 18 is required.`,
        );
      }
      if (row.usr !== target.username) {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Server reported current_user="${row.usr}" for ${target.envName}; expected "${target.username}".`,
        );
      }
      if (target.expectedRole && row.usr !== target.expectedRole) {
        throw new Error(
          `TEST_DB_ISOLATION_ERROR: Server reported unexpected role "${row.usr}" for ${target.envName}; expected "${target.expectedRole}".`,
        );
      }

      verifiedTargets.push({
        envName: target.envName,
        db: row.db,
        usr: row.usr,
        serverVersionNum: Number(row.ver_num),
      });
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  return { expectedDatabase, expectedPort, verifiedTargets };
}

/**
 * Convenience builder for the canonical four-role DB integration suite.
 */
export function buildIntegrationTestDbSpecs(env: NodeJS.ProcessEnv = process.env): TestDbTargetSpec[] {
  return [
    {
      envName: 'TEST_MIGRATOR_DATABASE_URL',
      connectionString: env.TEST_MIGRATOR_DATABASE_URL,
      expectedRole: 'portal_migrator',
    },
    {
      envName: 'TEST_APP_DATABASE_URL',
      connectionString: env.TEST_APP_DATABASE_URL,
      expectedRole: 'portal_app',
    },
    {
      envName: 'TEST_WORKER_DATABASE_URL',
      connectionString: env.TEST_WORKER_DATABASE_URL,
      expectedRole: 'portal_worker',
    },
    {
      envName: 'TEST_READONLY_DATABASE_URL',
      connectionString: env.TEST_READONLY_DATABASE_URL,
      expectedRole: 'portal_readonly_audit',
    },
  ];
}

/**
 * Convenience builder for the HTTP security suites (validates optional worker/readonly
 * env vars too if present so mixed leftovers fail closed).
 */
export function buildSecurityTestDbSpecs(env: NodeJS.ProcessEnv = process.env): TestDbTargetSpec[] {
  const specs: TestDbTargetSpec[] = [
    {
      envName: 'TEST_MIGRATOR_DATABASE_URL',
      connectionString: env.TEST_MIGRATOR_DATABASE_URL,
      expectedRole: 'portal_migrator',
    },
    {
      envName: 'TEST_APP_DATABASE_URL',
      connectionString: env.TEST_APP_DATABASE_URL,
      expectedRole: 'portal_app',
    },
  ];
  if (env.TEST_WORKER_DATABASE_URL && env.TEST_WORKER_DATABASE_URL.trim() !== '') {
    specs.push({
      envName: 'TEST_WORKER_DATABASE_URL',
      connectionString: env.TEST_WORKER_DATABASE_URL,
      expectedRole: 'portal_worker',
    });
  }
  if (env.TEST_READONLY_DATABASE_URL && env.TEST_READONLY_DATABASE_URL.trim() !== '') {
    specs.push({
      envName: 'TEST_READONLY_DATABASE_URL',
      connectionString: env.TEST_READONLY_DATABASE_URL,
      expectedRole: 'portal_readonly_audit',
    });
  }
  return specs;
}
