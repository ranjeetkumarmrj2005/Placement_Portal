import {
  AppModeSchema,
  assertSafeAppMode,
  NodeEnvSchema,
} from '@placemd/contracts';
import { z } from 'zod';

const WorkerEnvSchema = z.object({
  NODE_ENV: NodeEnvSchema.default('development'),
  APP_MODE: AppModeSchema.default('demo'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  WORKER_DATABASE_URL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(1).optional(),
  ),
  PGBOSS_SCHEMA: z.string().min(1).default('pgboss'),
});

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

export function loadWorkerEnv(raw: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const parsed = WorkerEnvSchema.parse(raw);
  assertSafeAppMode(parsed.NODE_ENV, parsed.APP_MODE);
  return parsed;
}
