// The files in dist/: compressed once and kept in memory, and cached by browsers for as long as they don't change.
import fs from 'node:fs';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import path from 'node:path';
import { httpError } from '../core/errors.ts';
import { compress, encodingFor, type Encoding, isUnchanged, typeOf } from './http.ts';
import { jailedPath } from './files.ts';
import { PACKAGE_ROOT } from './package-info.ts';
import { hash } from './signature.ts';

const DIST = path.join(PACKAGE_ROOT, 'dist');
const FOREVER = 'public, max-age=31536000, immutable';
// esbuild names these after their content, so a changed one has a new URL already.
const NAMED_BY_CONTENT = /^vendor\/chunks\//;
// What the page may ask for later. It needs their versions to build the URLs.
const LOADED_LATER = /^(vendor\/[^/]+\.(js|css)|art\/)/;

interface BundledFile {
  bytes: Buffer;
  mtimeMs: number;
  size: number;
  version: string;
  /** Compression is started on the first request that takes it. */
  encoded: Partial<Record<Encoding, Promise<Buffer>>>;
}

const files = new Map<string, BundledFile>();

/** The file as it is now. A rebuild or `git pull` can change it while the daemon runs. */
function readBundled(name: string): BundledFile {
  const file = jailedPath(DIST, name);
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw httpError(404, 'Not found');
  const known = files.get(name);
  if (known?.mtimeMs === stat.mtimeMs && known.size === stat.size) return known;
  const bytes = fs.readFileSync(file);
  const entry: BundledFile = {
    bytes,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    version: hash(bytes).slice(0, 12),
    encoded: {},
  };
  files.set(name, entry);
  return entry;
}

/** A URL path that changes with the file, so that a browser never runs an old script on a new page. */
export const versionedPath = (name: string): string => `/assets/${name}?v=${readBundled(name).version}`;

/** `{ [name]: version }` for everything the page loads only when it needs it. */
export function assetVersions(): Record<string, string> {
  const names = fs
    .readdirSync(DIST, { recursive: true, encoding: 'utf8' })
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => LOADED_LATER.test(name) && path.extname(name));
  return Object.fromEntries(names.map((name) => [name, readBundled(name).version]));
}

export async function sendBundled(
  req: IncomingMessage,
  res: ServerResponse,
  name: string,
  version: string | null,
): Promise<void> {
  const file = readBundled(name);
  const type = typeOf(name);
  const isPermanent = version === file.version || NAMED_BY_CONTENT.test(name);
  const headers: OutgoingHttpHeaders & { ETag: string } = {
    'Content-Type': type,
    'Cache-Control': isPermanent ? FOREVER : 'no-cache',
    ETag: `"${file.version}"`,
    Vary: 'Accept-Encoding',
  };
  if (isUnchanged(req, headers.ETag)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const encoding = encodingFor(req, type);
  // The promise is what is kept, so that requests arriving together share one compression.
  const body = encoding
    ? await (file.encoded[encoding] ||= compress(file.bytes, encoding, { best: true }))
    : file.bytes;
  if (encoding) headers['Content-Encoding'] = encoding;
  res.writeHead(200, { ...headers, 'Content-Length': body.length });
  res.end(body);
}
