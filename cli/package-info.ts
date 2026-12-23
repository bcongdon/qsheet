import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CODE_FOLDERS = ['cli', 'core', 'blocks', 'dist'];

/** Changes whenever a file the daemon runs or serves does, which the version only does at a release. */
export function buildId(): string {
  let latest = 0;
  let count = 0;
  for (const folder of CODE_FOLDERS)
    for (const file of fs.readdirSync(path.join(PACKAGE_ROOT, folder), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile()) continue;
      count++;
      latest = Math.max(latest, fs.statSync(path.join(file.parentPath, file.name)).mtimeMs);
    }
  return `${count}-${Math.round(latest)}`;
}

export const VERSION: string = (
  JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string }
).version;
