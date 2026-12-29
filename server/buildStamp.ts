/**
 * Tells whether the built screens in dist/ are still the ones of these files, so that `npm start`
 * does not build them again for nothing. Runs under plain Node: import nothing from node_modules here.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Everything the build reads. `localOnly.ts` comes in through vite.config.ts. */
const SOURCES = ['src', 'public', 'index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'package-lock.json', 'server/localOnly.ts'];
/** Inside dist/, so that any other build erases it. The dot keeps the server from delivering it. */
const STAMP = '.montagem.json';

interface Stamp {
  key: string;
  files: string[];
}

function listFiles(root: string, name: string): string[] {
  const full = path.join(root, name);
  if (!fs.statSync(full).isDirectory()) return [name];
  return fs
    .readdirSync(full, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort();
}

/** By content: dates change when files are only copied or downloaded again. Null when something is missing. */
export function getSourceKey(root: string): string | null {
  try {
    const hash = createHash('sha256').update(process.env.FINANCE_HUB_DEMO === '1' ? 'demo' : 'app');
    for (const file of SOURCES.flatMap((name) => listFiles(root, name))) {
      const content = fs.readFileSync(path.join(root, file));
      hash.update(`\n${file} ${content.length}\n`).update(content);
    }
    return hash.digest('hex');
  } catch {
    return null;
  }
}

export function isBuilt(root: string, key: string | null): boolean {
  try {
    const dist = path.join(root, 'dist');
    const stamp = JSON.parse(fs.readFileSync(path.join(dist, STAMP), 'utf8')) as Stamp;
    return key !== null && stamp.key === key && stamp.files.includes('index.html') && stamp.files.every((file) => fs.existsSync(path.join(dist, file)));
  } catch {
    return false;
  }
}

/** Only after a build that ended well, with the key read before it: a file changed meanwhile counts as new. */
export function saveBuilt(root: string, key: string | null): void {
  if (key === null) return;
  const dist = path.join(root, 'dist');
  try {
    fs.writeFileSync(path.join(dist, STAMP), JSON.stringify({ key, files: listFiles(dist, '.') } satisfies Stamp));
  } catch {
    // Without it, the next start only builds again
  }
}
