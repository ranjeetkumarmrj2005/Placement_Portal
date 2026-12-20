import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');

const requiredVars = [
  'TEST_MIGRATOR_DATABASE_URL',
  'TEST_APP_DATABASE_URL',
];

const missing = requiredVars.filter((k) => !process.env[k] || process.env[k].trim() === '');
if (missing.length > 0) {
  console.error(
    `[placemd/api] FAIL-CLOSED: Cannot run HTTP security tests; missing env vars: ${missing.join(', ')}`,
  );
  process.exit(1);
}

const vitestCli = path.resolve(pkgRoot, '../../node_modules/vitest/vitest.mjs');
const result = spawnSync(
  process.execPath,
  [
    vitestCli,
    'run',
    'src/auth/access-http.integration.test.ts',
    'src/registrations/registration-http.integration.test.ts',
    'src/records/records-http.integration.test.ts',
    'src/resumes/resumes-http.integration.test.ts',
  ],
  {
    cwd: pkgRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      REQUIRE_DB_SECURITY: '1',
    },
  },
);

if (result.error) {
  console.error('[placemd/api] Failed to launch Vitest security suite:', result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
