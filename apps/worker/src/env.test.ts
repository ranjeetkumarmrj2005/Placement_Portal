import { describe, expect, it } from 'vitest';
import { buildSafePgBossConfig } from '@placemd/db';
import { loadWorkerEnv } from './env.js';

describe('Worker shell configuration', () => {
  it('blocks APP_MODE=demo when NODE_ENV=production', () => {
    expect(() =>
      loadWorkerEnv({
        NODE_ENV: 'production',
        APP_MODE: 'demo',
      }),
    ).toThrow(/SECURITY_VIOLATION/);
  });

  it('keeps pg-boss migrate disabled for least-privilege portal_worker', () => {
    const env = loadWorkerEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      WORKER_DATABASE_URL:
        'postgresql://portal_worker:synthetic@127.0.0.1:5432/placemd_test',
    });
    const cfg = buildSafePgBossConfig(
      'portal_worker',
      env.WORKER_DATABASE_URL!,
      env.PGBOSS_SCHEMA,
    );
    expect(cfg.migrate).toBe(false);
    expect(cfg.supervise).toBe(true);
  });
});
