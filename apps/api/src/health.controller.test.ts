import { HttpStatus } from '@nestjs/common';
import type { DatabaseClient } from '@placemd/db';
import { describe, expect, it, vi } from 'vitest';
import { loadApiEnv } from './env.js';
import { HealthController } from './health.controller.js';

function createReplySpy() {
  const code = vi.fn().mockReturnThis();
  return { code };
}

describe('API shell & health endpoints', () => {
  it('blocks APP_MODE=demo when NODE_ENV=production', () => {
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        APP_MODE: 'demo',
      }),
    ).toThrow(/SECURITY_VIOLATION/);
  });

  it('returns 200 ok for liveness and 503 degraded when DB URL is omitted', async () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
    });
    const controller = new HealthController(env, null);

    const live = controller.getLive();
    expect(live.status).toBe('ok');
    expect(live.service).toBe('api');

    const reply = createReplySpy();
    const ready = await controller.getReady(reply);
    expect(reply.code).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(ready.status).toBe('degraded');
    expect(ready.checks.database.status).toBe('unavailable');
  });

  it('returns 200 ready when database health check succeeds', async () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
    });
    const mockDbClient = {
      db: {
        execute: vi.fn().mockResolvedValue({
          rows: [{ effective_server_at: new Date('2026-12-19T12:00:00.000Z') }],
        }),
      },
    } as unknown as DatabaseClient;

    const controller = new HealthController(env, mockDbClient);
    const reply = createReplySpy();
    const ready = await controller.getReady(reply);
    expect(reply.code).toHaveBeenCalledWith(HttpStatus.OK);
    expect(ready.status).toBe('ready');
    expect(ready.checks.database.status).toBe('ok');
    expect(ready.checks.database.serverTime).toBe('2026-12-19T12:00:00.000Z');
  });

  it('returns 503 degraded when database health check throws', async () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
    });
    const mockDbClient = {
      db: {
        execute: vi.fn().mockRejectedValue(new Error('connection refused')),
      },
    } as unknown as DatabaseClient;

    const controller = new HealthController(env, mockDbClient);
    const reply = createReplySpy();
    const ready = await controller.getReady(reply);
    expect(reply.code).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(ready.status).toBe('degraded');
    expect(ready.checks.database.detail).toBe('connection refused');
  });
});
