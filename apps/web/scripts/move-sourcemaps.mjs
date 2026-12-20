import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const distDir = path.join(webRoot, 'dist');
const privateDir = path.join(webRoot, '.private-sourcemaps');

fs.rmSync(privateDir, { recursive: true, force: true });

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

let moved = 0;
for (const file of walk(distDir)) {
  if (file.endsWith('.map')) {
    const rel = path.relative(distDir, file);
    const dest = path.join(privateDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(file, dest);
    moved++;
  }
}
process.stdout.write(`[placemd/web] Moved ${moved} sourcemap(s) out of public dist/ into .private-sourcemaps/\n`);
