import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { securityGate, securityHeaders } from './security.mjs';
import { normalizeAccent } from '../core/accent.mjs';
import { readConfig } from './tailscale.mjs';
import { Store, jailedPath, atomicWrite } from './store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
export const VERSION = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const mime = {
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
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const escapeBoot = (value) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
};
const storeRoot = (store) => (typeof store === 'string' ? path.resolve(store) : store.root);

export function requestLocal({
  port,
  token,
  method = 'GET',
  pathname = '/api/health',
  body,
  timeout = 1200,
}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(data
            ? {
                'Content-Type': 'application/json',
                'X-Qsheet-Request': '1',
                'Content-Length': Buffer.byteLength(data),
              }
            : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          if (res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode}: ${text}`));
          else {
            try {
              resolve(JSON.parse(text));
            } catch {
              reject(new Error('Daemon returned invalid JSON'));
            }
          }
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(timeout, () => req.destroy(new Error('Daemon request timed out')));
    req.end(data);
  });
}
export const health = (options) => requestLocal(options);

function html(boot, nonce, basePath) {
  const prefix = basePath || '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>qsheet</title><link rel="stylesheet" href="${prefix}/assets/core.css"></head><body><div id="app"></div><script nonce="${nonce}">window.__QSHEET_BOOT__=${escapeBoot(boot)}</script><script defer src="${prefix}/assets/core.js"></script></body></html>`;
}

async function readBody(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 4 * 1024 * 1024) {
      const error = new Error('Request body exceeds 4 MB');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    const error = new Error('Invalid JSON body');
    error.status = 400;
    throw error;
  }
}

/** Start a loopback-only server. All state remains readable without this process. */
export async function startDaemon({ store, port = 4242, publicUrl, token, safeHtml = false } = {}) {
  const directory = storeRoot(store);
  const db = typeof store === 'string' ? new Store(directory) : store;
  const subscribers = new Set();
  let submissionsInFlight = 0;
  const started = Date.now();
  const basePath = publicUrl && publicUrl !== 'auto' ? new URL(publicUrl).pathname.replace(/\/$/, '') : '';
  fs.mkdirSync(path.join(directory, 'canvases'), { recursive: true });
  // Read per request, so a colour set from the CLI shows on the next reload without a restart.
  const accent = () => {
    try {
      return normalizeAccent(readConfig(directory).accent);
    } catch {
      return null;
    }
  };
  const snapshots = new Map();
  const emittedSubmissions = new Set();
  const publish = (event) => {
    for (const subscriber of subscribers) {
      if (!subscriber.id || subscriber.id === event.id)
        subscriber.res.write(`event: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`);
    }
  };
  function scan(initial = false) {
    for (const entry of fs.readdirSync(path.join(directory, 'canvases'), { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^g_[a-z2-7]+$/.test(entry.name)) continue;
      const id = entry.name;
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(path.join(directory, 'canvases', id, 'meta.json'), 'utf8'));
      } catch {
        continue;
      }
      const previous = snapshots.get(id);
      const stamp = JSON.stringify([meta.currentRev, meta.status, meta.updatedAt]);
      if (snapshots.get(id)?.stamp !== stamp) {
        snapshots.set(id, { ...meta, stamp });
        if (!initial) {
          const event = !previous
            ? 'canvas.created'
            : previous.currentRev !== meta.currentRev
              ? 'canvas.updated'
              : previous.status !== meta.status && meta.status === 'archived'
                ? 'canvas.archived'
                : null;
          if (event) publish({ event, id, rev: meta.currentRev, session: meta.session });
        }
      }
      const submissionsDir = path.join(directory, 'canvases', id, 'submissions');
      let names = [];
      try {
        names = fs.readdirSync(submissionsDir);
      } catch {}
      for (const name of names.filter((v) => v.endsWith('.json') && !v.includes('.tmp.'))) {
        const filename = path.join(submissionsDir, name);
        if (emittedSubmissions.has(filename)) continue;
        let submission;
        try {
          submission = JSON.parse(fs.readFileSync(filename, 'utf8'));
        } catch {
          continue;
        }
        emittedSubmissions.add(filename);
        if (!initial)
          publish({
            event: 'submitted',
            id,
            rev: submission.revision,
            submissionId: name.slice(0, -5),
            path: filename,
            session: meta.session,
            status: submission.status,
          });
        if (!initial)
          publish({
            event: 'canvas.submitted',
            id,
            rev: submission.revision,
            path: filename,
            session: meta.session,
          });
      }
    }
  }
  scan(true);
  // A single recursive filesystem subscription also observes CLI writes, without polling.
  let pendingScan;
  const watcher = fs.watch(path.join(directory, 'canvases'), { recursive: true }, () => {
    clearTimeout(pendingScan);
    pendingScan = setTimeout(() => {
      try {
        scan();
      } catch (error) {
        process.stderr.write(`qsheet filesystem event: ${error.message}\n`);
      }
    }, 15);
  });
  const server = http.createServer(async (req, res) => {
    const actualPort = server.address()?.port || port;
    if (!securityGate(req, res, { port: actualPort, publicUrl, token, safeHtml })) return;
    try {
      const rawPath = req.url.split('?')[0];
      let decoded;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        return json(res, { error: 'Invalid URL encoding' }, 403);
      }
      if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..'))
        return json(res, { error: 'Path traversal denied' }, 403);
      let pathname = new URL(req.url, 'http://qsheet.local').pathname;
      if (basePath && (pathname === basePath || pathname.startsWith(`${basePath}/`)))
        pathname = pathname.slice(basePath.length) || '/';
      const url = new URL(req.url, 'http://qsheet.local');
      const parts = pathname.split('/').filter(Boolean);
      if (req.method === 'GET' && pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === 'GET' && pathname === '/api/health')
        return json(res, {
          ok: true,
          version: VERSION,
          pid: process.pid,
          uptimeMs: Date.now() - started,
          pending: db.list({ status: 'pending' }).length,
          store: directory,
        });
      if (req.method === 'POST' && pathname === '/api/admin/shutdown') {
        await readBody(req);
        if (submissionsInFlight) return json(res, { error: 'Submission in progress; retry shutdown' }, 409);
        json(res, { ok: true });
        setTimeout(() => server.close(), 25);
        return;
      }
      if (
        req.method === 'GET' &&
        (pathname === '/api/events' || /^\/api\/canvases\/[^/]+\/events$/.test(pathname))
      ) {
        const id = parts[2] && parts[2] !== 'events' ? parts[2] : undefined;
        if (id) db.get(id);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(': connected\n\n');
        const subscriber = { id, res };
        subscribers.add(subscriber);
        req.on('close', () => subscribers.delete(subscriber));
        return;
      }
      // The browser may change the accent and nothing else in config.json (it also holds the token and public URL).
      if (req.method === 'PUT' && pathname === '/api/settings/accent') {
        const { accent: value } = await readBody(req),
          next = normalizeAccent(value);
        if (value !== null && !next) return json(res, { error: 'accent must be a hex color or null' }, 400);
        const config = readConfig(directory);
        if (next) config.accent = next;
        else delete config.accent;
        atomicWrite(path.join(directory, 'config.json'), JSON.stringify(config, null, 2));
        return json(res, { accent: next });
      }
      if (req.method === 'GET' && pathname === '/api/canvases')
        return json(
          res,
          db.list({
            status: url.searchParams.get('status') || 'all',
            session: url.searchParams.get('session') || undefined,
          }),
        );
      if (parts[0] === 'api' && parts[1] === 'canvases' && parts[2]) {
        const id = parts[2];
        if (req.method === 'GET' && parts.length === 3)
          return json(res, db.get(id, { rev: url.searchParams.get('rev') || undefined }));
        if (req.method === 'PUT' && parts[3] === 'draft') {
          const payload = await readBody(req);
          const result = db.saveDraft(id, payload);
          publish({ event: 'draft', id, rev: payload.rev || payload.revision });
          return json(res, result ?? { ok: true });
        }
        if (req.method === 'POST' && parts[3] === 'submit') {
          submissionsInFlight++;
          try {
            const result = db.submit(id, await readBody(req));
            scan();
            return json(res, result);
          } finally {
            submissionsInFlight--;
          }
        }
        if (req.method === 'POST' && parts[3] === 'reopen') {
          await readBody(req);
          const result = db.reopen(id);
          scan();
          return json(res, result);
        }
        if (req.method === 'POST' && parts[3] === 'archive') {
          await readBody(req);
          const result = db.archive(id);
          scan();
          return json(res, result);
        }
      }
      if (req.method === 'GET' && parts[0] === 'c' && parts[1] && ['files', 'assets'].includes(parts[2])) {
        const { meta } = db.get(parts[1]);
        const assetRoot =
          parts[2] === 'files' ? meta.assetRoot : path.join(directory, 'canvases', parts[1], 'assets');
        const file = jailedPath(assetRoot, decodeURIComponent(parts.slice(3).join('/')));
        res.writeHead(200, {
          'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'private, max-age=3600',
        });
        fs.createReadStream(file).pipe(res);
        return;
      }
      if (req.method === 'GET' && parts[0] === 'assets') {
        const file = jailedPath(path.join(root, 'dist'), decodeURIComponent(parts.slice(1).join('/')));
        res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
        return;
      }
      if (
        req.method === 'GET' &&
        (pathname === '/' || (parts[0] === 'c' && parts[1] && parts.length === 2))
      ) {
        const canvas = parts[1] ? db.get(parts[1], { rev: url.searchParams.get('rev') || undefined }) : {};
        const canvasSafeHtml = safeHtml || !!canvas.meta?.safeHtml;
        if (canvasSafeHtml) securityHeaders(res, { safeHtml: true, nonce: res.qsheetNonce });
        const boot = {
          mode: 'live',
          ...canvas,
          canvases: db.list({ status: 'all' }),
          basePath,
          accent: accent(),
          safeHtml: canvasSafeHtml,
          cspNonce: res.qsheetNonce,
        };
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html(boot, res.qsheetNonce, basePath));
        return;
      }
      json(res, { error: 'Not found' }, 404);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status =
        error.status ||
        error.statusCode ||
        (/traversal|outside|jail|symlink|null byte|forbidden/i.test(error.message)
          ? 403
          : /not found|ENOENT|Unknown canvas/i.test(error.message)
            ? 404
            : 400);
      json(res, { error: error.message }, status);
    }
  });
  server.on('close', () => {
    clearTimeout(pendingScan);
    watcher.close();
    for (const subscriber of subscribers) subscriber.res.end();
    subscribers.clear();
    try {
      const state = JSON.parse(fs.readFileSync(path.join(directory, 'daemon.json'), 'utf8'));
      if (state.pid === process.pid) fs.unlinkSync(path.join(directory, 'daemon.json'));
    } catch {}
  });
  // Explicit stop closes open SSE connections as well as the listener.
  const originalClose = server.close.bind(server);
  server.close = (callback) => {
    for (const subscriber of subscribers) subscriber.res.end();
    return originalClose(callback);
  };
  await new Promise((resolve, reject) => {
    server.once('error', (error) => {
      watcher.close();
      reject(error);
    });
    server.listen(port, '127.0.0.1', resolve);
  });
  atomicWrite(
    path.join(directory, 'daemon.json'),
    JSON.stringify({
      pid: process.pid,
      port: server.address().port,
      version: VERSION,
      startedAt: new Date(started).toISOString(),
    }),
  );
  return server;
}

/** Acquire an O_EXCL spawn lock; another CLI can safely race this operation. */
export async function ensureDaemon({ store, port = 4242, publicUrl, token, safeHtml = false } = {}) {
  const directory = storeRoot(store);
  const options = { port, token };
  async function compatible() {
    let current;
    try {
      current = await health(options);
    } catch {
      return null;
    }
    if (current.store && path.resolve(current.store) !== path.resolve(directory))
      throw new Error(`Port ${port} belongs to a different qsheet store: ${current.store}`);
    if (current.version === VERSION) return current;
    for (let i = 0; ; i++) {
      try {
        await requestLocal({ ...options, method: 'POST', pathname: '/api/admin/shutdown', body: {} });
        break;
      } catch (error) {
        if (!error.message.startsWith('HTTP 409') || i >= 50) throw error;
        await pause(40);
      }
    }
    for (let i = 0; i < 25; i++) {
      try {
        await health(options);
        await pause(40);
      } catch {
        return null;
      }
    }
    throw new Error('Old qsheet daemon did not shut down');
  }
  const existing = await compatible();
  if (existing) return existing;
  fs.mkdirSync(directory, { recursive: true });
  const lock = path.join(directory, 'daemon.lock');
  const deadline = Date.now() + 3000;
  let handle;
  while (handle === undefined) {
    try {
      handle = fs.openSync(lock, 'wx');
      fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const state = JSON.parse(fs.readFileSync(lock, 'utf8'));
        if (!Number.isInteger(state.pid) || state.pid < 1) {
          if (Date.now() - fs.statSync(lock).mtimeMs > 3000) {
            fs.unlinkSync(lock);
            continue;
          }
        } else {
          try {
            process.kill(state.pid, 0);
          } catch (error) {
            if (error.code === 'ESRCH') {
              fs.unlinkSync(lock);
              continue;
            }
          }
        }
      } catch {
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > 3000) {
            fs.unlinkSync(lock);
            continue;
          }
        } catch {}
      }
      const now = await compatible();
      if (now) return now;
      if (Date.now() >= deadline) throw new Error('Timed out waiting for qsheet daemon spawn lock');
      await pause(40);
    }
  }
  try {
    const now = await compatible();
    if (now) return now;
    const log = fs.openSync(path.join(directory, 'daemon.log'), 'a');
    try {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
        detached: true,
        stdio: ['ignore', log, log],
        env: {
          ...process.env,
          QSHEET_DIR: directory,
          QSHEET_PORT: String(port),
          QSHEET_PUBLIC_URL: publicUrl || '',
          QSHEET_TOKEN: token || '',
          QSHEET_SAFE_HTML: safeHtml ? '1' : '0',
        },
      });
      child.unref();
    } finally {
      fs.closeSync(log);
    }
    const readyDeadline = Date.now() + 2500;
    while (Date.now() < readyDeadline) {
      try {
        return await health(options);
      } catch {
        await pause(40);
      }
    }
    throw new Error(`qsheet daemon did not start; inspect ${path.join(directory, 'daemon.log')}`);
  } finally {
    fs.closeSync(handle);
    try {
      fs.unlinkSync(lock);
    } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.env.QSHEET_DIR;
  if (!directory) throw new Error('QSHEET_DIR is required for daemon startup');
  const server = await startDaemon({
    store: directory,
    port: Number(process.env.QSHEET_PORT || 4242),
    publicUrl: process.env.QSHEET_PUBLIC_URL || undefined,
    token: process.env.QSHEET_TOKEN || undefined,
    safeHtml: process.env.QSHEET_SAFE_HTML === '1',
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
