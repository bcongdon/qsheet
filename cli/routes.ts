// Every URL the daemon answers, tried in order. In a path, `:name` matches one segment, `*` the rest, and `/?` an
// optional trailing slash.
// security.ts has already checked the host, origin and token by the time a handler runs.
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { normalizeAccent } from '../core/accent.ts';
import { httpError } from '../core/errors.ts';
import type { Boot, Draft } from '../core/types.ts';
import { assetVersions, sendBundled } from './bundle.ts';
import { readConfig, writeConfig } from './config.ts';
import type { Daemon } from './daemon.ts';
import { readBody, sendFile, sendJSON, sendLongJSON, sendText } from './http.ts';
import { imageSizes } from './image-size.ts';
import { PACKAGE_ROOT, VERSION } from './package-info.ts';
import { renderPage } from './page.ts';
import type { Store } from './store.ts';
import { securityHeaders, type NonceResponse } from './security.ts';

/** What a handler gets besides the daemon. `Params` are the values the route's pattern picked out of the path. */
export interface RequestContext<Params = object> {
  req: IncomingMessage;
  res: NonceResponse;
  params: Params;
  query: URLSearchParams;
  basePath: string;
}

type Handler<Params> = (daemon: Daemon, context: RequestContext<Params>) => unknown;

// The names in a pattern, read from its text: `/c/:id/files/*` gives `{ id: string; rest: string }`.
type NamesIn<Pattern extends string> = Pattern extends `${string}:${infer Name}/${infer After}`
  ? Name | NamesIn<`/${After}`>
  : Pattern extends `${string}:${infer Name}`
    ? Name
    : never;
type ParamsOf<Pattern extends string> = {
  [Name in NamesIn<Pattern> | (Pattern extends `${string}*${string}` ? 'rest' : never)]: string;
};

interface Route {
  method: string;
  pattern: RegExp;
  handle: Handler<Record<string, string>>;
}

function route<Pattern extends string>(
  method: string,
  pattern: Pattern,
  handle: Handler<ParamsOf<Pattern>>,
): Route {
  // The pattern's named groups are what `ParamsOf` reads from its text.
  return {
    method,
    pattern: compile(pattern),
    handle: (daemon, context) => handle(daemon, { ...context, params: context.params as ParamsOf<Pattern> }),
  };
}

const routes = [
  route('GET', '/', showPage),
  route('GET', '/c/:id/?', showPage),
  route('GET', '/c/:id/files/*', serveSourceFile),
  route('GET', '/c/:id/assets/*', serveCopiedAsset),
  route('GET', '/assets/*', serveBundle),
  route('GET', '/favicon.ico', noFavicon),

  route('GET', '/api/health', showHealth),
  route('POST', '/api/admin/shutdown', shutDown),
  route('PUT', '/api/settings/accent', saveAccent),

  route('GET', '/api/events', streamEvents),
  route('GET', '/api/canvases', listCanvases),
  route('GET', '/api/canvases/:id/?', showCanvas),
  route('GET', '/api/canvases/:id/events', streamEvents),
  route('PUT', '/api/canvases/:id/draft/?', saveDraft),
  route('POST', '/api/canvases/:id/draft/merge/?', mergeDraft),
  route('POST', '/api/canvases/:id/submit/?', submitCanvas),
  route('POST', '/api/canvases/:id/reopen/?', reopenCanvas),
  route('POST', '/api/canvases/:id/archive/?', archiveCanvas),
];

function compile(pattern: string): RegExp {
  const source = pattern
    .replaceAll('.', '\\.')
    .replace(/:(\w+)/g, '(?<$1>[^/]+)')
    .replace('*', '(?<rest>.*)');
  return new RegExp(`^${source}$`);
}

/** Returns the handler for a request with the parameters from its path, or null. */
export function findRoute(
  method: string,
  pathname: string,
): { handle: Route['handle']; params: Record<string, string> } | null {
  for (const route of routes) {
    const match = route.method === method && route.pattern.exec(pathname);
    if (match) return { handle: route.handle, params: { ...match.groups } };
  }
  return null;
}

// Handlers get the running daemon ({ store, feed, safeHtml, ... }, see daemon.ts) and the request:
// { req, res, params, query, basePath }.

function showPage(daemon: Daemon, { req, res, params, query, basePath }: RequestContext<{ id?: string }>) {
  const canvas = params.id ? daemon.store.get(params.id, { rev: query.get('rev') || undefined }) : undefined;
  const nonce = res.qsheetNonce;
  const safeHtml = daemon.safeHtml || !!canvas?.meta.safeHtml;
  // The canvas can ask for the stricter policy even when the daemon as a whole doesn't.
  if (safeHtml) securityHeaders(res, { safeHtml: true, nonce });
  const boot: Boot = {
    mode: 'live',
    ...canvas,
    canvases: daemon.store.list({ status: 'all' }),
    basePath,
    accent: currentAccent(daemon.store.root),
    safeHtml,
    cspNonce: nonce,
    assets: assetVersions(),
    imageSizes: canvas ? imageSizes(daemon.store, canvas) : {},
  };
  return sendText(req, res, renderPage(boot, nonce, basePath), 'text/html; charset=utf-8');
}

// Read per request, so a color set from the CLI shows on the next reload without a restart.
function currentAccent(root: string): string | null {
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
function serveSourceFile(
  { store }: Daemon,
  { req, res, params }: RequestContext<{ id: string; rest: string }>,
) {
  if (!store.servesInPlace(params.id, `/c/${params.id}/files/${params.rest}`))
    throw httpError(404, 'Not found');
  return sendFile(req, res, store.meta(params.id).assetRoot, params.rest, IN_PLACE);
}

function serveCopiedAsset(
  { store }: Daemon,
  { req, res, params }: RequestContext<{ id: string; rest: string }>,
) {
  store.meta(params.id); // answers 404 for a canvas that isn't there
  return sendFile(req, res, path.join(store.dir(params.id), 'assets'), params.rest, COPIED);
}

function serveBundle(daemon: Daemon, { req, res, params, query }: RequestContext<{ rest: string }>) {
  return sendBundled(req, res, decodeURIComponent(params.rest), query.get('v'));
}

function noFavicon(daemon: Daemon, { res }: RequestContext) {
  res.writeHead(204);
  res.end();
}

function showHealth(daemon: Daemon, { res }: RequestContext) {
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

async function shutDown(daemon: Daemon, { req, res }: RequestContext) {
  await readBody(req);
  if (daemon.submissionsInFlight)
    return sendJSON(res, { error: 'Submission in progress; retry shutdown' }, 409);
  sendJSON(res, { ok: true });
  setTimeout(() => daemon.server.close(), 25);
}

// The browser may change the accent and nothing else in config.json (it also holds the token and public URL).
async function saveAccent({ store }: Daemon, { req, res }: RequestContext) {
  const { accent } = (await readBody(req)) as { accent?: unknown };
  const color = normalizeAccent(accent);
  if (accent !== null && !color) return sendJSON(res, { error: 'accent must be a hex color or null' }, 400);
  const config = readConfig(store.root);
  if (color) config.accent = color;
  else delete config.accent;
  writeConfig(store.root, config);
  sendJSON(res, { accent: color });
}

function streamEvents({ store, feed }: Daemon, { req, res, params }: RequestContext<{ id?: string }>) {
  if (req.method === 'HEAD') return res.end();
  if (params.id) store.meta(params.id); // answers 404 for a canvas that isn't there
  feed.subscribe(res, params.id);
}

function listCanvases({ store }: Daemon, { req, res, query }: RequestContext) {
  const status = query.get('status') || 'all';
  const session = query.get('session') || undefined;
  return sendLongJSON(req, res, store.list({ status, session }));
}

function showCanvas({ store }: Daemon, { req, res, params, query }: RequestContext<{ id: string }>) {
  return sendLongJSON(req, res, store.get(params.id, { rev: query.get('rev') || undefined }));
}

async function saveDraft(daemon: Daemon, { req, res, params }: RequestContext<{ id: string }>) {
  const saved = daemon.store.saveDraft(params.id, await readBody(req));
  answerWithDraft(daemon, res, params.id, saved);
}

async function mergeDraft(daemon: Daemon, { req, res, params }: RequestContext<{ id: string }>) {
  const saved = daemon.store.mergeDraft(
    params.id,
    (await readBody(req)) as Parameters<Store['mergeDraft']>[1],
  );
  answerWithDraft(daemon, res, params.id, saved);
}

function answerWithDraft({ store, feed }: Daemon, res: ServerResponse, id: string, saved: Draft) {
  feed.publish({ event: 'draft', id, rev: saved.rev, session: store.meta(id).session });
  sendJSON(res, saved);
}

async function submitCanvas(daemon: Daemon, { req, res, params }: RequestContext<{ id: string }>) {
  daemon.submissionsInFlight++;
  try {
    const result = daemon.store.submit(params.id, (await readBody(req)) as Parameters<Store['submit']>[1]);
    daemon.feed.scan({ ids: [params.id] });
    sendJSON(res, result);
  } finally {
    daemon.submissionsInFlight--;
  }
}

async function reopenCanvas({ store, feed }: Daemon, { req, res, params }: RequestContext<{ id: string }>) {
  await readBody(req);
  const meta = store.reopen(params.id);
  feed.scan({ ids: [params.id] });
  sendJSON(res, meta);
}

async function archiveCanvas({ store, feed }: Daemon, { req, res, params }: RequestContext<{ id: string }>) {
  await readBody(req);
  const meta = store.archive(params.id);
  feed.scan({ ids: [params.id] });
  sendJSON(res, meta);
}
