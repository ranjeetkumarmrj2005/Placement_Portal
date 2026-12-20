import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const webDist = path.join(repoRoot, 'apps/web/dist');

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(webDist);
if (files.length === 0) {
  console.error('[verify-prod-artifacts] FAIL: apps/web/dist is empty or missing.');
  process.exit(1);
}

const mapFiles = files.filter((f) => f.endsWith('.map'));
if (mapFiles.length > 0) {
  console.error(
    `[verify-prod-artifacts] FAIL: Found public sourcemap(s) inside apps/web/dist: ${mapFiles.join(', ')}`,
  );
  process.exit(1);
}

const forbiddenPatterns = [
  /sourceMappingURL=/,
  /__dev\/components/,
  /Dev Preview Only/,
  /ComponentShowcase/,
  /\/api\/auth\/dev\/login/,
];

const textExtensions = new Set(['.js', '.css', '.html', '.json', '.svg', '.txt']);
const leaks = [];
for (const file of files) {
  if (!textExtensions.has(path.extname(file))) continue;
  const content = fs.readFileSync(file, 'utf8');
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(content)) {
      leaks.push(`${path.relative(repoRoot, file)} matched ${pattern}`);
    }
  }
}

if (leaks.length > 0) {
  console.error(`[verify-prod-artifacts] FAIL: Forbidden content in public bundle:\n${leaks.join('\n')}`);
  process.exit(1);
}

// Verify compiled API runtime env guard rejects dev auth in production/staging
const { loadApiEnv } = await import(new URL('../apps/api/dist/env.js', import.meta.url));
const forbiddenCombos = [
  { NODE_ENV: 'production', APP_MODE: 'demo' },
  { NODE_ENV: 'production', APP_MODE: 'production', ENABLE_DEV_AUTH: 'true', SESSION_CSRF_SECRET: 'x'.repeat(32) },
  { NODE_ENV: 'development', APP_MODE: 'staging', ENABLE_DEV_AUTH: 'true', SESSION_CSRF_SECRET: 'x'.repeat(32) },
  { NODE_ENV: 'production', APP_MODE: 'production', COOKIE_SECURE: 'false', SESSION_CSRF_SECRET: 'x'.repeat(32) },
  { NODE_ENV: 'production', APP_MODE: 'production', COOKIE_SECURE: 'true' },
];
for (const combo of forbiddenCombos) {
  let threw = false;
  try {
    loadApiEnv(combo);
  } catch {
    threw = true;
  }
  if (!threw) {
    console.error(`[verify-prod-artifacts] FAIL: loadApiEnv accepted unsafe combo: ${JSON.stringify(combo)}`);
    process.exit(1);
  }
}

console.log(
  `[verify-prod-artifacts] PASS: public_files=${files.length}, public_maps=0, leaks=0, api_guards_verified=${forbiddenCombos.length}`,
);
