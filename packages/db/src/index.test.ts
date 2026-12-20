import { describe, expect, it } from 'vitest';
import { assertSafeLocalResetUrl, buildSafePgBossConfig } from './index.js';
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

  it('permits reset/seed URLs only on loopback placemd_dev or placemd_test', () => {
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
});
