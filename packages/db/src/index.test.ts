import { describe, expect, it, vi } from 'vitest';
import {
  assertLiveTestDatabaseIdentity,
  assertSafeLocalResetUrl,
  buildIntegrationTestDbSpecs,
  buildSafePgBossConfig,
  validateTestDatabaseUrls,
  type TestDbProbeClient,
} from './index.js';
import { seedDemoData } from './seed.js';

describe('@placemd/db unit guards', () => {
  it('forces migrate: false and supervise: false for portal_app', () => {
    const cfg = buildSafePgBossConfig(
      'portal_app',
      'postgresql://portal_app:synthetic@127.0.0.1:5433/placemd_test',
      'pgboss',
    );
    expect(cfg.migrate).toBe(false);
    expect(cfg.supervise).toBe(false);
    expect(cfg.reindex).toBe(false);
    expect(cfg.schema).toBe('pgboss');
  });

  it('forces migrate: false and enables supervise only on portal_worker', () => {
    const cfg = buildSafePgBossConfig(
      'portal_worker',
      'postgresql://portal_worker:synthetic@127.0.0.1:5433/placemd_test',
    );
    expect(cfg.migrate).toBe(false);
    expect(cfg.supervise).toBe(true);
    expect(cfg.reindex).toBe(false);
  });

  it('permits reset/seed URLs only on loopback port 5433 placemd_dev or placemd_test without overrides', () => {
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@127.0.0.1:5433/placemd_dev'),
    ).not.toThrow();
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@localhost:5433/placemd_test'),
    ).not.toThrow();
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@127.0.0.1:5432/postgres'),
    ).toThrow(/SAFETY_ABORT/);
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@127.0.0.1:5432/placemd_test'),
    ).toThrow(/SAFETY_ABORT/);
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test?dbname=placemd_dev'),
    ).toThrow(/SAFETY_ABORT/);
    expect(() =>
      assertSafeLocalResetUrl('postgresql://portal_migrator:x@prod-db.example.com:5432/placemd_dev'),
    ).toThrow(/SAFETY_ABORT/);
  });

  it('hard-blocks synthetic seed in production or non-demo modes', async () => {
    await expect(
      seedDemoData({
        connectionString: 'postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test',
        nodeEnv: 'production',
        appMode: 'demo',
      }),
    ).rejects.toThrow(/SECURITY_VIOLATION/);

    await expect(
      seedDemoData({
        connectionString: 'postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test',
        nodeEnv: 'development',
        appMode: 'staging',
      }),
    ).rejects.toThrow(/SECURITY_VIOLATION/);

    await expect(
      seedDemoData({
        connectionString: 'postgresql://portal_migrator:x@127.0.0.1:5432/real_prod',
        nodeEnv: 'development',
        appMode: 'demo',
      }),
    ).rejects.toThrow(/SAFETY_ABORT/);
  });

  it('rejects missing, mixed, dev, wrong-port, query-override, and non-loopback test DB URLs (PM-12)', () => {
    const baseEnv = {
      TEST_MIGRATOR_DATABASE_URL: 'postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test',
      TEST_APP_DATABASE_URL: 'postgresql://portal_app:x@127.0.0.1:5433/placemd_test',
      TEST_WORKER_DATABASE_URL: 'postgresql://portal_worker:x@127.0.0.1:5433/placemd_test',
      TEST_READONLY_DATABASE_URL: 'postgresql://portal_readonly_audit:x@127.0.0.1:5433/placemd_test',
    };

    expect(() => validateTestDatabaseUrls(buildIntegrationTestDbSpecs(baseEnv), {})).not.toThrow();
    expect(() => validateTestDatabaseUrls(buildIntegrationTestDbSpecs({}), {})).toThrow(/Missing required/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_APP_DATABASE_URL: 'postgresql://portal_app:x@127.0.0.1:5433/placemd_dev',
        }),
        {},
      ),
    ).toThrow(/placemd_dev/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_MIGRATOR_DATABASE_URL: 'postgresql://portal_migrator:x@127.0.0.1:5432/placemd_test',
        }),
        {},
      ),
    ).toThrow(/5432/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_APP_DATABASE_URL: 'postgresql://portal_app:x@localhost:5433/placemd_test',
        }),
        {},
      ),
    ).toThrow(/Mixed endpoints/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_WORKER_DATABASE_URL: 'postgresql://portal_worker:x@127.0.0.1:5433/placemd_test?dbname=placemd_dev',
        }),
        {},
      ),
    ).toThrow(/Query parameters/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_MIGRATOR_DATABASE_URL: 'postgresql://portal_migrator:x@db.example.com:5433/placemd_test',
        }),
        {},
      ),
    ).toThrow(/Non-loopback/);
    expect(() =>
      validateTestDatabaseUrls(
        buildIntegrationTestDbSpecs({
          ...baseEnv,
          TEST_APP_DATABASE_URL: 'postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test',
        }),
        {},
      ),
    ).toThrow(/Unexpected database role/);

    // Explicit CI mode permits only isolated *_test DB on explicit host/port (never 5432 or placemd_dev)
    const ciEnv = {
      CI: 'true',
      PLACEMD_ALLOW_CI_TEST_DB: '1',
      PLACEMD_CI_TEST_DB_HOST: 'postgres-ci',
      PLACEMD_CI_TEST_DB_PORT: '5434',
      PLACEMD_CI_TEST_DB_NAME: 'placemd_ci_test',
    };
    const ciUrls = {
      TEST_MIGRATOR_DATABASE_URL: 'postgresql://portal_migrator:x@postgres-ci:5434/placemd_ci_test',
      TEST_APP_DATABASE_URL: 'postgresql://portal_app:x@postgres-ci:5434/placemd_ci_test',
      TEST_WORKER_DATABASE_URL: 'postgresql://portal_worker:x@postgres-ci:5434/placemd_ci_test',
      TEST_READONLY_DATABASE_URL: 'postgresql://portal_readonly_audit:x@postgres-ci:5434/placemd_ci_test',
    };
    expect(() => validateTestDatabaseUrls(buildIntegrationTestDbSpecs(ciUrls), ciEnv)).not.toThrow();
    expect(() =>
      validateTestDatabaseUrls(buildIntegrationTestDbSpecs(ciUrls), {
        ...ciEnv,
        PLACEMD_CI_TEST_DB_NAME: 'placemd_dev',
      }),
    ).toThrow(/Forbidden or non-test/);
  });

  it('verifies live server identity read-only and rejects PG 19, wrong DB, wrong role, or writable probe (PM-12)', async () => {
    const specs = [
      {
        envName: 'TEST_MIGRATOR_DATABASE_URL',
        connectionString: 'postgresql://portal_migrator:x@127.0.0.1:5433/placemd_test',
        expectedRole: 'portal_migrator',
      },
    ];
    const makeMock = (row: { db: string; usr: string; ver_num: number; ro: string }): TestDbProbeClient => ({
      connect: vi.fn(async () => undefined),
      query: vi.fn(async () => ({ rows: [row] as never[] })),
      end: vi.fn(async () => undefined),
    });

    await expect(
      assertLiveTestDatabaseIdentity(specs, {
        env: {},
        clientFactory: () => makeMock({ db: 'placemd_test', usr: 'portal_migrator', ver_num: 180007, ro: 'on' }),
      }),
    ).resolves.toMatchObject({ expectedDatabase: 'placemd_test', expectedPort: 5433 });

    await expect(
      assertLiveTestDatabaseIdentity(specs, {
        env: {},
        clientFactory: () => makeMock({ db: 'placemd_dev', usr: 'portal_migrator', ver_num: 180007, ro: 'on' }),
      }),
    ).rejects.toThrow(/current_database/);

    await expect(
      assertLiveTestDatabaseIdentity(specs, {
        env: {},
        clientFactory: () => makeMock({ db: 'placemd_test', usr: 'portal_migrator', ver_num: 190001, ro: 'on' }),
      }),
    ).rejects.toThrow(/major version 18/);

    await expect(
      assertLiveTestDatabaseIdentity(specs, {
        env: {},
        clientFactory: () => makeMock({ db: 'placemd_test', usr: 'postgres', ver_num: 180007, ro: 'on' }),
      }),
    ).rejects.toThrow(/current_user/);

    await expect(
      assertLiveTestDatabaseIdentity(specs, {
        env: {},
        clientFactory: () => makeMock({ db: 'placemd_test', usr: 'portal_migrator', ver_num: 180007, ro: 'off' }),
      }),
    ).rejects.toThrow(/read-only/);
  });
});
