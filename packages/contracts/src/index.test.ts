import { describe, expect, it } from 'vitest';
import {
  assertSafeAppMode,
  LivenessResponseSchema,
  ReadinessResponseSchema,
} from './index.js';

describe('@placemd/contracts', () => {
  it('allows demo mode in development and test', () => {
    expect(() => assertSafeAppMode('development', 'demo')).not.toThrow();
    expect(() => assertSafeAppMode('test', 'demo')).not.toThrow();
  });

  it('fails closed if demo mode is configured in production', () => {
    expect(() => assertSafeAppMode('production', 'demo')).toThrow(
      /SECURITY_VIOLATION/,
    );
  });

  it('validates liveness and readiness payloads', () => {
    const live = LivenessResponseSchema.parse({
      status: 'ok',
      service: 'api',
      mode: 'demo',
      timestamp: '2026-12-19T10:30:00.000Z',
    });
    expect(live.status).toBe('ok');

    const ready = ReadinessResponseSchema.parse({
      status: 'ready',
      service: 'api',
      mode: 'demo',
      checks: {
        database: {
          status: 'ok',
          latencyMs: 3.2,
          serverTime: '2026-12-19T10:30:00.000Z',
        },
      },
      timestamp: '2026-12-19T10:30:00.000Z',
    });
    expect(ready.checks.database.status).toBe('ok');
  });
});
