import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AppModeSchema,
  assertSafeAppMode,
  assertSafeDevAuth,
  isLoopbackHost,
  NodeEnvSchema,
} from '@placemd/contracts';
import { z } from 'zod';

const strictBoolean = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');

const ApiEnvSchema = z.object({
  NODE_ENV: NodeEnvSchema.default('development'),
  APP_MODE: AppModeSchema.default('demo'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WEB_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  ALLOWED_ORIGINS: z.string().optional(),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  APP_DATABASE_URL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(1).optional(),
  ),
  PGBOSS_SCHEMA: z.string().min(1).default('pgboss'),
  ENABLE_DEV_AUTH: z.preprocess(
    (v) => (v === undefined || v === '' ? 'false' : String(v).toLowerCase()),
    strictBoolean,
  ),
  COOKIE_SECURE: z.preprocess(
    (v) => (v === undefined || v === '' ? undefined : String(v).toLowerCase()),
    strictBoolean.optional(),
  ),
  SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(86_400).default(28_800),
  SESSION_CSRF_SECRET: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(32).optional(),
  ),
  DOCUMENT_STORAGE_ROOT: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(1).optional(),
  ),
});

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCUMENT_STORAGE_ROOT = path.resolve(
  MODULE_DIR,
  '../../../local-storage/drive-documents',
);

export interface ApiEnv {
  NODE_ENV: z.infer<typeof NodeEnvSchema>;
  APP_MODE: z.infer<typeof AppModeSchema>;
  API_HOST: string;
  API_PORT: number;
  WEB_ORIGIN: string;
  allowedOrigins: Set<string>;
  LOG_LEVEL: z.infer<typeof ApiEnvSchema>['LOG_LEVEL'];
  APP_DATABASE_URL?: string;
  PGBOSS_SCHEMA: string;
  ENABLE_DEV_AUTH: boolean;
  cookieSecure: boolean;
  SESSION_TTL_SECONDS: number;
  sessionCsrfSecret: string;
  documentStorageRoot: string;
}

const EPHEMERAL_DEV_CSRF_SECRET = crypto.randomBytes(32).toString('hex');

export function loadApiEnv(raw: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = ApiEnvSchema.parse(raw);
  assertSafeAppMode(parsed.NODE_ENV, parsed.APP_MODE);
  assertSafeDevAuth(
    parsed.NODE_ENV,
    parsed.APP_MODE,
    parsed.ENABLE_DEV_AUTH,
    parsed.API_HOST,
  );

  const isNonDemo = parsed.NODE_ENV === 'production' || parsed.APP_MODE !== 'demo';
  const cookieSecure = parsed.COOKIE_SECURE ?? isNonDemo;

  if (isNonDemo && !cookieSecure) {
    throw new Error(
      'SECURITY_VIOLATION: COOKIE_SECURE=false is strictly forbidden in staging or production.',
    );
  }
  if (isNonDemo && !parsed.SESSION_CSRF_SECRET) {
    throw new Error(
      'SECURITY_VIOLATION: SESSION_CSRF_SECRET (>= 32 chars) is required in staging or production.',
    );
  }

  const allowedOrigins = new Set<string>([new URL(parsed.WEB_ORIGIN).origin]);
  if (parsed.ALLOWED_ORIGINS) {
    for (const part of parsed.ALLOWED_ORIGINS.split(',')) {
      const trimmed = part.trim();
      if (trimmed) allowedOrigins.add(new URL(trimmed).origin);
    }
  }

  if (parsed.ENABLE_DEV_AUTH) {
    for (const origin of allowedOrigins) {
      const host = new URL(origin).hostname;
      if (!isLoopbackHost(host)) {
        throw new Error(
          `SECURITY_VIOLATION: ENABLE_DEV_AUTH=true only permits loopback browser origins; got "${origin}".`,
        );
      }
    }
  }

  return {
    NODE_ENV: parsed.NODE_ENV,
    APP_MODE: parsed.APP_MODE,
    API_HOST: parsed.API_HOST,
    API_PORT: parsed.API_PORT,
    WEB_ORIGIN: parsed.WEB_ORIGIN,
    allowedOrigins,
    LOG_LEVEL: parsed.LOG_LEVEL,
    APP_DATABASE_URL: parsed.APP_DATABASE_URL,
    PGBOSS_SCHEMA: parsed.PGBOSS_SCHEMA,
    ENABLE_DEV_AUTH: parsed.ENABLE_DEV_AUTH,
    cookieSecure,
    SESSION_TTL_SECONDS: parsed.SESSION_TTL_SECONDS,
    sessionCsrfSecret: parsed.SESSION_CSRF_SECRET ?? EPHEMERAL_DEV_CSRF_SECRET,
    documentStorageRoot: path.resolve(
      parsed.DOCUMENT_STORAGE_ROOT ?? DEFAULT_DOCUMENT_STORAGE_ROOT,
    ),
  };
}
