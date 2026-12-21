import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const guardDistPath = path.resolve(pkgRoot, 'dist/test-db-guard.js');

if (!fs.existsSync(guardDistPath)) {
  console.error(
    '[placemd/db] FAIL-CLOSED: dist/test-db-guard.js missing. Build @placemd/db before running test:integration.',
  );
  process.exit(1);
}

const { assertLiveTestDatabaseIdentity, buildIntegrationTestDbSpecs } = await import(
  pathToFileURL(guardDistPath).href
);

try {
  const verified = await assertLiveTestDatabaseIdentity(buildIntegrationTestDbSpecs(process.env));
  process.stdout.write(
    `[placemd/db] Test DB preflight OK: db=${verified.expectedDatabase} port=${verified.expectedPort} roles=${verified.verifiedTargets.map((t) => t.usr).join(',')}\n`,
  );
} catch (err) {
  console.error('[placemd/db] FAIL-CLOSED:', err instanceof Error ? err.message : String(err));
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
