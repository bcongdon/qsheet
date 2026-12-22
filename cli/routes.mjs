// Every URL the daemon answers, tried in order. In a path, `:name` matches one segment, `*` the rest, and `/?` an
// optional trailing slash.
// security.mjs has already checked the host, origin and token by the time a handler runs.
import path from 'node:path';
import { normalizeAccent } from '../core/accent.mjs';
import { httpError } from '../core/errors.mjs';
import { assetVersions, sendBundled } from './bundle.mjs';
import { readConfig, writeConfig } from './config.mjs';
import { readBody, sendFile, sendJSON, sendLongJSON, sendText } from './http.mjs';
import { imageSizes } from './image-size.mjs';
import { PACKAGE_ROOT, VERSION } from './package-info.mjs';
import { renderPage } from './page.mjs';
import { securityHeaders } from './security.mjs';

const routes = [
  ['GET', '/', showPage],
  ['GET', '/c/:id/?', showPage],
  ['GET', '/c/:id/files/*', serveSourceFile],
  ['GET', '/c/:id/assets/*', serveCopiedAsset],
  ['GET', '/assets/*', serveBundle],
  ['GET', '/favicon.ico', noFavicon],

  ['GET', '/api/health', showHealth],
  ['POST', '/api/admin/shutdown', shutDown],
  ['PUT', '/api/settings/accent', saveAccent],

  ['GET', '/api/events', streamEvents],
  ['GET', '/api/canvases', listCanvases],
  ['GET', '/api/canvases/:id/?', showCanvas],
  ['GET', '/api/canvases/:id/events', streamEvents],
  ['PUT', '/api/canvases/:id/draft/?', saveDraft],
  ['POST', '/api/canvases/:id/draft/merge/?', mergeDraft],
  ['POST', '/api/canvases/:id/submit/?', submitCanvas],
  ['POST', '/api/canvases/:id/reopen/?', reopenCanvas],
  ['POST', '/api/canvases/:id/archive/?', archiveCanvas],
].map(([method, pattern, handle]) => ({ method, pattern: compile(pattern), handle }));

function compile(pattern) {
  const source = pattern
    .replaceAll('.', '\\.')
    .replace(/:(\w+)/g, '(?<$1>[^/]+)')
    .replace('*', '(?<rest>.*)');
  return new RegExp(`^${source}$`);
}

/** Returns the handler for a request with the parameters from its path, or null. */
export function findRoute(method, pathname) {
  for (const route of routes) {
    const match = route.method === method && route.pattern.exec(pathname);
    if (match) return { handle: route.handle, params: { ...match.groups } };
  }
  return null;
}

// Handlers get the running daemon ({ store, feed, safeHtml, ... }, see daemon.mjs) and the request:
// { req, res, params, query, basePath }.

function showPage(daemon, { req, res, params, query, basePath }) {
  const canvas = params.id ? daemon.store.get(params.id, { rev: query.get('rev') || undefined }) : {};
  const nonce = res.qsheetNonce;
  const safeHtml = daemon.safeHtml || !!canvas.meta?.safeHtml;
  // The canvas can ask for the stricter policy even when the daemon as a whole doesn't.
  if (safeHtml) securityHeaders(res, { safeHtml: true, nonce });
  const boot = {
    mode: 'live',
    ...canvas,
    canvases: daemon.store.list({ status: 'all' }),
    basePath,
    accent: currentAccent(daemon.store.root),
    safeHtml,
    cspNonce: nonce,
    assets: assetVersions(),
    imageSizes: params.id ? imageSizes(daemon.store, canvas) : {},
  };
  return sendText(req, res, renderPage(boot, nonce, basePath), 'text/html; charset=utf-8');
}

// Read per request, so a color set from the CLI shows on the next reload without a restart.
function currentAccent(root) {
  try {
    return normalizeAccent(readConfig(root).accent);
  } catch {
    return null;
  }
}

// Images opened on their own. An SVG can hold scripts, which must not run as part of this site.
const IMAGE_POLICY = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" };
// The name of a copied image includes a hash of its content. One served in place can be retaken at any time.
const COPIED = { ...IMAGE_POLICY, 'Cache-Control': 'private, max-age=31536000, immutable' };
const IN_PLACE = { ...IMAGE_POLICY, 'Cache-Control': 'no-cache' };

// Only for canvases published without copying their images. The rest of the folder is nobody's business.
function serveSourceFile({ store }, { req, res, params }) {
  if (!store.servesInPlace(params.id, `/c/${params.id}/files/${params.rest}`))
    throw httpError(404, 'Not found');
  return sendFile(req, res, store.meta(params.id).assetRoot, params.rest, IN_PLACE);
}

function serveCopiedAsset({ store }, { req, res, params }) {
  store.meta(params.id); // answers 404 for a canvas that isn't there
  return sendFile(req, res, path.join(store.dir(params.id), 'assets'), params.rest, COPIED);
}

function serveBundle(daemon, { req, res, params, query }) {
  return sendBundled(req, res, decodeURIComponent(params.rest), query.get('v'));
}

function noFavicon(daemon, { res }) {
  res.writeHead(204);
  res.end();
}

function showHealth(daemon, { res }) {
  const { store, startedAt } = daemon;
  sendJSON(res, {
    ok: true,
    version: VERSION,
    root: PACKAGE_ROOT,
    build: daemon.build,
    pid: process.pid,
    uptimeMs: Date.now() - startedAt,
    pending: store.list({ status: 'pending' }).length,
    store: store.root,
  });
}

async function shutDown(daemon, { req, res }) {
  await readBody(req);
  if (daemon.submissionsInFlight)
    return sendJSON(res, { error: 'Submission in progress; retry shutdown' }, 409);
  sendJSON(res, { ok: true });
  setTimeout(() => daemon.server.close(), 25);
}

// The browser may change the accent and nothing else in config.json (it also holds the token and public URL).
async function saveAccent({ store }, { req, res }) {
  const { accent } = await readBody(req);
  const color = normalizeAccent(accent);
  if (accent !== null && !color) return sendJSON(res, { error: 'accent must be a hex color or null' }, 400);
  const config = readConfig(store.root);
  if (color) config.accent = color;
  else delete config.accent;
  writeConfig(store.root, config);
  sendJSON(res, { accent: color });
}

function streamEvents({ store, feed }, { req, res, params }) {
  if (req.method === 'HEAD') return res.end();
  if (params.id) store.meta(params.id); // answers 404 for a canvas that isn't there
  feed.subscribe(res, params.id);
}

function listCanvases({ store }, { req, res, query }) {
  const status = query.get('status') || 'all';
  const session = query.get('session') || undefined;
  return sendLongJSON(req, res, store.list({ status, session }));
}

function showCanvas({ store }, { req, res, params, query }) {
  return sendLongJSON(req, res, store.get(params.id, { rev: query.get('rev') || undefined }));
}

async function saveDraft(daemon, { req, res, params }) {
  const saved = daemon.store.saveDraft(params.id, await readBody(req));
  answerWithDraft(daemon, res, params.id, saved);
}

async function mergeDraft(daemon, { req, res, params }) {
  const saved = daemon.store.mergeDraft(params.id, await readBody(req));
  answerWithDraft(daemon, res, params.id, saved);
}

function answerWithDraft({ store, feed }, res, id, saved) {
  feed.publish({ event: 'draft', id, rev: saved.rev, session: store.meta(id).session });
  sendJSON(res, saved);
}

async function submitCanvas(daemon, { req, res, params }) {
  daemon.submissionsInFlight++;
  try {
    const result = daemon.store.submit(params.id, await readBody(req));
    daemon.feed.scan({ ids: [params.id] });
    sendJSON(res, result);
  } finally {
    daemon.submissionsInFlight--;
  }
}

async function reopenCanvas({ store, feed }, { req, res, params }) {
  await readBody(req);
  const meta = store.reopen(params.id);
  feed.scan({ ids: [params.id] });
  sendJSON(res, meta);
}

async function archiveCanvas({ store, feed }, { req, res, params }) {
  await readBody(req);
  const meta = store.archive(params.id);
  feed.scan({ ids: [params.id] });
  sendJSON(res, meta);
}
