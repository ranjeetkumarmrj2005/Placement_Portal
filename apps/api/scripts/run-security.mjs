import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const guardDistPath = path.resolve(pkgRoot, '../../packages/db/dist/test-db-guard.js');

if (!fs.existsSync(guardDistPath)) {
  console.error(
    '[placemd/api] FAIL-CLOSED: packages/db/dist/test-db-guard.js missing. Build @placemd/db before running test:security.',
  );
  process.exit(1);
}

const { assertLiveTestDatabaseIdentity, buildSecurityTestDbSpecs } = await import(
  pathToFileURL(guardDistPath).href
);

try {
  const verified = await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
  process.stdout.write(
    `[placemd/api] Test DB preflight OK: db=${verified.expectedDatabase} port=${verified.expectedPort} roles=${verified.verifiedTargets.map((t) => t.usr).join(',')}\n`,
  );
} catch (err) {
  console.error('[placemd/api] FAIL-CLOSED:', err instanceof Error ? err.message : String(err));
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
    'src/drives/drives-http.integration.test.ts',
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
