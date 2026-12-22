// Small helpers for reading requests and writing responses.
import fs from 'node:fs';
import path from 'node:path';
import { badRequest, httpError } from '../core/errors.mjs';
import { jailedPath } from './files.mjs';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const MIME_TYPES = {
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

export function sendJSON(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

/** Send a file from inside `root`. `name` comes from the URL, so it can't be trusted to stay there. */
export function sendFile(res, root, name, headers = {}) {
  const file = jailedPath(root, decodeURIComponent(name));
  // Streaming a folder fails after the headers are sent, with an error nobody catches.
  if (!fs.statSync(file).isFile()) throw httpError(404, 'Not found');
  const type = MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, ...headers });
  fs.createReadStream(file).pipe(res);
}

export async function readBody(req) {
  const chunks = [];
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
