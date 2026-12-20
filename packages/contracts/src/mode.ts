import { z } from 'zod';

/**
 * Runtime mode contract.
 * `demo` is strictly isolated and must fail closed when NODE_ENV === 'production'.
 */
export const AppModeSchema = z.enum(['demo', 'staging', 'production']);
export type AppMode = z.infer<typeof AppModeSchema>;

export const NodeEnvSchema = z.enum(['development', 'test', 'production']);
export type NodeEnv = z.infer<typeof NodeEnvSchema>;

/**
 * Fail-closed guard preventing synthetic demo mode from ever running in production.
 */
export function assertSafeAppMode(nodeEnv: NodeEnv, appMode: AppMode): void {
  if (nodeEnv === 'production' && appMode === 'demo') {
    throw new Error(
      'SECURITY_VIOLATION: APP_MODE=demo is strictly forbidden when NODE_ENV=production.',
    );
  }
}
