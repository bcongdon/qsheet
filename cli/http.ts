// Small helpers for reading requests and writing responses.
import fs from 'node:fs';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { badRequest, httpError } from '../core/errors.ts';
import { jailedPath } from './files.ts';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const JSON_TYPE = 'application/json; charset=utf-8';

const MIME_TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

export const typeOf = (name: string): string =>
  MIME_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';

const COMPRESSIBLE = /^(text\/|application\/json|image\/svg)/;
const WORTH_COMPRESSING = 1024;

/** The best compression this browser takes, or null for a type that is compressed already. */
export type Encoding = 'br' | 'gzip';

export function encodingFor(req: IncomingMessage, type: string): Encoding | null {
  if (!COMPRESSIBLE.test(type)) return null;
  const accepted = String(req.headers['accept-encoding'] || '');
  return (
    (['br', 'gzip'] as const).find((encoding) =>
      new RegExp(`\\b${encoding}\\b(?!;q=0(?:\\D|$))`).test(accepted),
    ) || null
  );
}

/** `best` takes about ten times as long, for something that is kept. */
export function compress(
  bytes: Buffer,
  encoding: Encoding,
  { best = false }: { best?: boolean } = {},
): Promise<Buffer> {
  if (encoding === 'gzip') return promisify(zlib.gzip)(bytes, { level: best ? 9 : 6 });
  return promisify(zlib.brotliCompress)(bytes, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: best ? 9 : 4,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
}

export const isUnchanged = (req: IncomingMessage, etag: string): boolean =>
  String(req.headers['if-none-match'] || '')
    .split(',')
    .some((known) => known.trim().replace(/^W\//, '') === etag);

/** Send text that is made for this request, such as a page. */
export async function sendText(
  req: IncomingMessage,
  res: ServerResponse,
  text: string,
  type: string,
): Promise<void> {
  const bytes = Buffer.from(text);
  const encoding = bytes.length > WORTH_COMPRESSING ? encodingFor(req, type) : null;
  const body = encoding ? await compress(bytes, encoding) : bytes;
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
    'Content-Length': body.length,
    ...(encoding ? { 'Content-Encoding': encoding } : {}),
  });
  res.end(body);
}

export function sendJSON(res: ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, { 'Content-Type': JSON_TYPE, 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

/** The same for answers that can be long. */
export const sendLongJSON = (req: IncomingMessage, res: ServerResponse, data: unknown): Promise<void> =>
  sendText(req, res, JSON.stringify(data), JSON_TYPE);

/** Send a file from inside `root`. `name` comes from the URL, so it can't be trusted to stay there. */
export async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
  name: string,
  headers: OutgoingHttpHeaders = {},
): Promise<void> {
  const file = jailedPath(root, decodeURIComponent(name));
  // Opened before answering, so that a file that can't be read gets an error rather than a broken download.
  const handle = await fs.promises.open(file);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw httpError(404, 'Not found');
    const type = typeOf(file);
    const etag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
    const all = { 'Content-Type': type, ETag: etag, Vary: 'Accept-Encoding', ...headers };
    if (isUnchanged(req, etag)) {
      res.writeHead(304, all);
      res.end();
      return;
    }
    const encoding = encodingFor(req, type);
    if (encoding) {
      const body = await compress(await handle.readFile(), encoding);
      res.writeHead(200, { ...all, 'Content-Encoding': encoding, 'Content-Length': body.length });
      res.end(body);
      return;
    }
    res.writeHead(200, { ...all, 'Content-Length': stat.size });
    // Unlike `pipe`, this closes the file when the browser goes away halfway.
    await pipeline(handle.createReadStream({ autoClose: false }), res).catch(() => res.destroy());
  } finally {
    await handle.close();
  }
}

/** The request's JSON body, or `{}` when it has none. */
export async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw httpError(413, 'Request body exceeds 4 MB');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw badRequest('Invalid JSON body');
  }
}
