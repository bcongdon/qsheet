// The local web server. Run this file directly to start it from environment variables, the way
// ensure-daemon.mjs does. All state is in the store, so stopping it loses nothing.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig, resolvePublicURL } from './config.mjs';
import { EventFeed } from './events.mjs';
import { atomicWrite, readJSON } from './files.mjs';
import { sendJSON } from './http.mjs';
import { VERSION } from './package-info.mjs';
import { findRoute } from './routes.mjs';
import { securityGate } from './security.mjs';
import { Store } from './store.mjs';

function isTraversal(rawPath) {
  const decoded = decodeURIComponent(rawPath);
  return decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..');
}

/** The part of a path after the public URL's own, when the proxy in front passes that on. */
function stripBasePath(pathname, basePath) {
  if (!basePath || (pathname !== basePath && !pathname.startsWith(`${basePath}/`))) return pathname;
  return pathname.slice(basePath.length) || '/';
}

/**
 * Returns a function giving the current public URL: the one `given` at start, or else what `config.json` says now, so
 * that changing it needs no restart.
 */
function publicURLSource(store, given) {
  let setting;
  let resolved;
  return (port) => {
    try {
      const latest = given ?? readConfig(store.root).publicUrl;
      if (latest === setting) return resolved;
      setting = latest; // resolved only when it changes, because `auto` runs the Tailscale CLI
      resolved = undefined;
      resolved = resolvePublicURL(latest, port);
    } catch {} // half-edited by hand, or not a URL
    return resolved;
  };
}

const basePathOf = (publicUrl) => (publicUrl ? new URL(publicUrl).pathname.replace(/\/$/, '') : '');

async function answer(daemon, req, res, basePath) {
  // Checked on the path as sent: parsing it as a URL would quietly resolve `..`.
  const rawPath = req.url.split('?')[0];
  try {
    if (isTraversal(rawPath)) return sendJSON(res, { error: 'Path traversal denied' }, 403);
  } catch {
    return sendJSON(res, { error: 'Invalid URL encoding' }, 403);
  }
  const url = new URL(req.url, 'http://qsheet.local');
  const route = findRoute(req.method, stripBasePath(url.pathname, basePath));
  if (!route) return sendJSON(res, { error: 'Not found' }, 404);
  await route.handle(daemon, { req, res, params: route.params, query: url.searchParams, basePath });
}

function answerError(res, error) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const status = error.statusCode || (error.code === 'ENOENT' ? 404 : 400);
  sendJSON(res, { error: error.message }, status);
}

/**
 * Start a loopback-only server. `store` is a Store or the path of one. A `publicUrl` given here stays; without one,
 * `config.json` decides.
 */
export async function startDaemon({ store, port = 4242, publicUrl, token, safeHtml = false } = {}) {
  const db = typeof store === 'string' ? new Store(store) : store;
  const stateFile = path.join(db.root, 'daemon.json');
  const currentPublicURL = publicURLSource(db, publicUrl);
  const server = http.createServer(async (req, res) => {
    const actualPort = server.address()?.port || port;
    const publicNow = currentPublicURL(actualPort);
    if (!securityGate(req, res, { port: actualPort, publicUrl: publicNow, token, safeHtml })) return;
    try {
      await answer(daemon, req, res, basePathOf(publicNow));
    } catch (error) {
      answerError(res, error);
    }
  });
  const daemon = {
    store: db,
    feed: new EventFeed(path.join(db.root, 'canvases')),
    server,
    safeHtml,
    startedAt: Date.now(),
    submissionsInFlight: 0,
  };

  server.on('close', () => {
    daemon.feed.close();
    try {
      // A newer daemon may have replaced this one's state file.
      if (readJSON(stateFile)?.pid === process.pid) fs.unlinkSync(stateFile);
    } catch {}
  });
  // Explicit stop closes open SSE connections as well as the listener.
  const closeListener = server.close.bind(server);
  server.close = (callback) => {
    daemon.feed.endStreams();
    return closeListener(callback);
  };

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
  } catch (error) {
    daemon.feed.close();
    throw error;
  }
  const state = {
    pid: process.pid,
    port: server.address().port,
    version: VERSION,
    startedAt: new Date(daemon.startedAt).toISOString(),
  };
  atomicWrite(stateFile, JSON.stringify(state));
  return server;
}

async function runFromEnvironment(env) {
  if (!env.QSHEET_DIR) throw new Error('QSHEET_DIR is required for daemon startup');
  const server = await startDaemon({
    store: env.QSHEET_DIR,
    port: Number(env.QSHEET_PORT || 4242),
    publicUrl: env.QSHEET_PUBLIC_URL || undefined,
    token: env.QSHEET_TOKEN || undefined,
    safeHtml: env.QSHEET_SAFE_HTML === '1',
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await runFromEnvironment(process.env);
