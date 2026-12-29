// `qsheet watch`: prints events as they happen, one JSON object per line.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { CanvasMeta, CanvasResponse } from '../core/types.ts';
import type { Options } from './args.ts';
import { authHeaders, type Settings } from './config.ts';
import { describeChange, type FeedEvent } from './events.ts';
import { Store } from './store.ts';

const DAEMON_CONNECT_MS = 1500;
const SETTLE_MS = 15;

/** The name `--events` uses for each event. The event's own name works too. */
const EVENT_FLAGS: Record<string, string> = {
  submitted: 'submit',
  created: 'create',
  updated: 'update',
  archived: 'archive',
};

function parseSubmission(file: string): CanvasResponse | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as CanvasResponse;
  } catch {
    return null; // not readable yet; the next scan tries again
  }
}

/** Calls `onEvent` for each event on the daemon's stream. Without a daemon it does nothing: file watching covers that. */
function followDaemon(
  { port, token }: Pick<Settings, 'port' | 'token'>,
  endpoint: string,
  onEvent: (event: FeedEvent) => void,
): http.ClientRequest {
  const request = http.get({ hostname: '127.0.0.1', port, path: endpoint, headers: authHeaders(token) });
  request.on('error', () => {});
  request.setTimeout(DAEMON_CONNECT_MS, () => request.destroy());
  request.on('response', (response) => {
    // Only the initial connection has a timeout; SSE can remain idle indefinitely.
    request.setTimeout(0);
    let buffer = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => {
      const messages = (buffer + chunk).split('\n\n');
      buffer = messages.pop() ?? '';
      for (const message of messages) {
        const data = message.split('\n').find((line) => line.startsWith('data:'));
        if (!data) continue;
        try {
          onEvent(JSON.parse(data.slice('data:'.length)) as FeedEvent);
        } catch {}
      }
    });
  });
  return request;
}

/**
 * Resolves when the watch ends: after one event with `--once`, at the timeout, or on a signal. Watches one canvas,
 * or every canvas when `id` is undefined.
 */
export async function watchSubmissions(
  id: string | undefined,
  options: Options,
  config: Settings,
): Promise<void> {
  const store = new Store(config.store);
  const canvasesDir = path.join(config.store, 'canvases');
  const wanted = String(options.events || 'submit').split(',');
  const known = new Map<string, CanvasMeta>();
  const seenFiles = new Set<string>();
  let watcher: fs.FSWatcher | undefined;
  let pendingScan: NodeJS.Timeout | undefined;
  let isReplaying = true;
  let isDone = false;
  let daemonRequest: http.ClientRequest | undefined;
  let timer: NodeJS.Timeout | undefined;

  await new Promise<void>((resolve, reject) => {
    function finish() {
      if (isDone) return;
      isDone = true;
      daemonRequest?.destroy();
      clearTimeout(timer);
      clearTimeout(pendingScan);
      watcher?.close();
      resolve();
    }

    function emit(event: FeedEvent) {
      if (isDone || !(wanted.includes(event.event) || wanted.includes(EVENT_FLAGS[event.event]))) return;
      process.stdout.write(JSON.stringify(event) + '\n');
      if (!options.once) return;
      if (event.status === 'cancelled') process.exitCode = 2;
      finish();
    }

    function scan() {
      const ids = id ? [id] : store.list({ session: options.session }).map((meta) => meta.id);
      for (const canvasId of ids) {
        scanMeta(canvasId);
        scanSubmissions(canvasId);
        if (isDone) return;
      }
    }

    function scanMeta(canvasId: string) {
      const meta = store.meta(canvasId);
      const change = describeChange(known.get(canvasId), meta);
      known.set(canvasId, meta);
      if (change && !isReplaying)
        emit({ event: change, id: canvasId, rev: meta.currentRev, session: meta.session });
    }

    function scanSubmissions(canvasId: string) {
      const dir = path.join(canvasesDir, canvasId, 'submissions');
      if (!fs.existsSync(dir)) return;
      const names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
      for (const name of names.sort()) {
        const file = path.join(dir, name);
        if (seenFiles.has(file)) continue;
        const submission = parseSubmission(file);
        if (!submission) continue;
        seenFiles.add(file);
        if (submission.revision < Number(options['since-rev'] || 1)) continue;
        if (options.after && submission.submitted_at <= options.after) continue;
        emit(submittedEvent(canvasId, file, submission));
        if (isDone) return;
      }
    }

    function onDaemonEvent(event: FeedEvent) {
      if (event.event !== 'draft') scan();
      else if (!options.session || event.session === options.session) emit(event);
    }

    // Install filesystem watches before replay and SSE, then deduplicate by immutable path.
    // This closes both the create→watch and replay→connect race without polling.
    const watchedDir = id ? path.join(canvasesDir, id) : canvasesDir;
    const scanChanged = () => {
      try {
        scan();
      } catch {} // caught halfway through a write; the event for the rest of it follows
    };
    // One change writes several files, so wait for them to settle.
    watcher = fs.watch(watchedDir, { recursive: true }, () => {
      clearTimeout(pendingScan);
      pendingScan = setTimeout(scanChanged, SETTLE_MS);
    });
    try {
      scan();
    } catch (error) {
      reject(error);
      finish(); // the open watcher would otherwise keep the process running
      return;
    }
    isReplaying = false;
    if (isDone) return;

    const endpoint = id ? `/api/canvases/${id}/events` : '/api/events';
    daemonRequest = followDaemon(config, endpoint, onDaemonEvent);
    if (Number(options.timeout) > 0) timer = setTimeout(finish, Number(options.timeout) * 1000);
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

function submittedEvent(
  id: string,
  file: string,
  submission: CanvasResponse,
): FeedEvent & { summary: string } {
  const overrides = submission.summary_stats?.user_overrides || 0;
  const annotations = submission.annotations?.length || 0;
  const notes = submission.summary_stats?.question_notes;
  return {
    event: 'submitted',
    id,
    rev: submission.revision,
    submissionId: path.basename(file, '.json'),
    path: file,
    status: submission.status,
    summary:
      `${overrides} overrides, ${annotations} annotations` + (notes ? `, ${notes} notes on questions` : ''),
  };
}
