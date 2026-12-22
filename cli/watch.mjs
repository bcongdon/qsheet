import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { Store } from './store.mjs';
// Install filesystem watches before replay and SSE, then deduplicate by immutable path.
// This closes both the create→watch and replay→connect race without polling.
export async function watchSubmissions(id, options, config) {
  const store = new Store(config.store),
    seen = new Set(),
    watchers = [],
    known = new Map();
  let initialized = false;
  let req,
    timer,
    done = false;
  const events = String(options.events || 'submit').split(',');
  const want = (event) =>
    events.includes(event) ||
    events.includes(
      { submitted: 'submit', created: 'create', updated: 'update', archived: 'archive' }[event],
    );
  await new Promise((resolve, reject) => {
    const finish = () => {
      if (done) return;
      done = true;
      req?.destroy();
      clearTimeout(timer);
      for (const w of watchers) w.close();
      resolve();
    };
    const emit = (e) => {
      if (done || !want(e.event)) return;
      process.stdout.write(JSON.stringify(e) + '\n');
      if (options.once) {
        if (e.status === 'cancelled') process.exitCode = 2;
        finish();
      }
    };
    const scan = () => {
      const ids = id
        ? [id]
        : store
            .list()
            .filter((m) => !options.session || m.session === options.session)
            .map((m) => m.id);
      for (const cid of ids) {
        const meta = store.get(cid).meta,
          previous = known.get(cid);
        known.set(cid, meta);
        if (initialized) {
          const event = !previous
            ? 'created'
            : previous.currentRev !== meta.currentRev
              ? 'updated'
              : previous.status !== meta.status && meta.status === 'archived'
                ? 'archived'
                : null;
          if (event) emit({ event, id: cid, rev: meta.currentRev, session: meta.session });
        }
        const dir = path.join(config.store, 'canvases', cid, 'submissions');
        if (!watchers.some((w) => w.qsheetDir === dir) && fs.existsSync(dir)) {
          const w = fs.watch(dir, () => {
            try {
              scan();
            } catch (e) {
              reject(e);
              finish();
            }
          });
          w.qsheetDir = dir;
          watchers.push(w);
        }
        if (!fs.existsSync(dir)) continue;
        for (const file of fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.json'))
          .sort()) {
          const full = path.join(dir, file);
          if (seen.has(full)) continue;
          let payload;
          try {
            payload = JSON.parse(fs.readFileSync(full, 'utf8'));
          } catch {
            continue;
          }
          seen.add(full);
          if (
            payload.revision < Number(options['since-rev'] || 1) ||
            (options.after && payload.submitted_at <= options.after)
          )
            continue;
          emit({
            event: 'submitted',
            id: cid,
            rev: payload.revision,
            submissionId: file.slice(0, -5),
            path: full,
            status: payload.status,
            summary: `${payload.summary_stats?.user_overrides || 0} overrides, ${payload.annotations?.length || 0} annotations`,
          });
          if (done) return;
        }
      }
    };
    fs.mkdirSync(path.join(config.store, 'canvases'), { recursive: true });
    watchers.push(
      fs.watch(
        id ? path.join(config.store, 'canvases', id) : path.join(config.store, 'canvases'),
        { recursive: true },
        () => {
          try {
            scan();
          } catch {}
        },
      ),
    );
    scan();
    initialized = true;
    if (done) return;
    const endpoint = id ? `/api/canvases/${id}/events` : '/api/events';
    req = http.get(
      {
        hostname: '127.0.0.1',
        port: config.port,
        path: endpoint,
        headers: config.token ? { Authorization: `Bearer ${config.token}` } : {},
      },
      (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (data) => {
          buffer += data;
          let n;
          while ((n = buffer.indexOf('\n\n')) >= 0) {
            const chunk = buffer.slice(0, n);
            buffer = buffer.slice(n + 2);
            const raw = chunk.split('\n').find((l) => l.startsWith('data:'));
            if (!raw) continue;
            try {
              const e = JSON.parse(raw.slice(5));
              if (e.event?.includes('submit')) scan();
              else if (e.event === 'draft' && (!options.session || e.session === options.session)) emit(e);
              else scan();
            } catch {}
          }
        });
      },
    );
    req.on('error', () => {});
    req.setTimeout(1500, () => req.destroy());
    // Only the initial connection has a timeout; SSE can remain idle indefinitely.
    req.on('response', () => req.setTimeout(0));
    if (Number(options.timeout) > 0) timer = setTimeout(finish, Number(options.timeout) * 1000);
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}
