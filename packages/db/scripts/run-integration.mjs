import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');

const requiredVars = [
  'TEST_MIGRATOR_DATABASE_URL',
  'TEST_APP_DATABASE_URL',
  'TEST_WORKER_DATABASE_URL',
  'TEST_READONLY_DATABASE_URL',
];

const missing = requiredVars.filter((k) => !process.env[k] || process.env[k].trim() === '');
if (missing.length > 0) {
  console.error(
    `[placemd/db] FAIL-CLOSED: Cannot run database integration tests; missing env vars: ${missing.join(', ')}`,
  );
  process.exit(1);
}

const vitestCli = path.resolve(pkgRoot, '../../node_modules/vitest/vitest.mjs');
const result = spawnSync(process.execPath, [vitestCli, 'run', 'src/integration.test.ts'], {
  cwd: pkgRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    REQUIRE_DB_INTEGRATION: '1',
  },
});

if (result.error) {
  console.error('[placemd/db] Failed to launch Vitest:', result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
