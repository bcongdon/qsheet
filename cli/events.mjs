// The live event stream (server-sent events). Events come from watching the store's files rather than from the
// daemon's own writes, so changes made by the CLI while the daemon runs show up too.
import fs from 'node:fs';
import path from 'node:path';

/** What happened to a canvas between two looks at its meta.json, if anything worth telling. */
export function describeChange(previous, meta) {
  if (!previous) return 'created';
  if (previous.currentRev !== meta.currentRev) return 'updated';
  if (previous.status !== meta.status && meta.status === 'archived') return 'archived';
  return null;
}

/** Undefined when the file is missing or can't be read as JSON, for example because it is still being replaced. */
function tryReadJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function submissionFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith('.json') && !name.includes('.tmp.'));
  } catch {
    return [];
  }
}

export class EventFeed {
  #canvasesDir;
  #subscribers = new Set();
  #known = new Map();
  #announced = new Set();
  #watcher;
  #pendingScan;

  constructor(canvasesDir) {
    this.#canvasesDir = canvasesDir;
    this.scan({ silent: true });
    // A single recursive filesystem subscription also observes CLI writes, without polling.
    this.#watcher = fs.watch(canvasesDir, { recursive: true }, () => {
      clearTimeout(this.#pendingScan);
      this.#pendingScan = setTimeout(() => this.#scanSafely(), 15);
    });
  }

  /** Stream events to a response until it closes: one canvas's, or everything when `id` is undefined. */
  subscribe(res, id) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    const subscriber = { id, res };
    this.#subscribers.add(subscriber);
    res.on('close', () => this.#subscribers.delete(subscriber));
  }

  publish(event) {
    const message = `event: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const { id, res } of this.#subscribers) {
      if (!id || id === event.id) res.write(message);
    }
  }

  /** Publish whatever changed since the last scan. */
  scan({ silent = false } = {}) {
    for (const entry of fs.readdirSync(this.#canvasesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^g_[a-z2-7]+$/.test(entry.name)) continue;
      const id = entry.name;
      const meta = tryReadJSON(path.join(this.#canvasesDir, id, 'meta.json'));
      if (!meta) continue;
      this.#scanMeta(id, meta, silent);
      this.#scanSubmissions(id, meta, silent);
    }
  }

  endStreams() {
    for (const { res } of this.#subscribers) res.end();
  }

  close() {
    clearTimeout(this.#pendingScan);
    this.#watcher.close();
    this.endStreams();
    this.#subscribers.clear();
  }

  #scanSafely() {
    try {
      this.scan();
    } catch (error) {
      process.stderr.write(`qsheet filesystem event: ${error.message}\n`);
    }
  }

  #scanMeta(id, meta, silent) {
    const change = describeChange(this.#known.get(id), meta);
    this.#known.set(id, meta);
    if (change && !silent)
      this.publish({ event: `canvas.${change}`, id, rev: meta.currentRev, session: meta.session });
  }

  #scanSubmissions(id, meta, silent) {
    const dir = path.join(this.#canvasesDir, id, 'submissions');
    for (const name of submissionFiles(dir)) {
      const file = path.join(dir, name);
      if (this.#announced.has(file)) continue;
      const submission = tryReadJSON(file);
      if (!submission) continue;
      this.#announced.add(file);
      if (silent) continue;
      const details = { id, rev: submission.revision, path: file, session: meta.session };
      const submissionId = path.basename(name, '.json');
      this.publish({ event: 'submitted', ...details, submissionId, status: submission.status });
      this.publish({ event: 'canvas.submitted', ...details });
    }
  }
}
