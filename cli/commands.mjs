import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Store, atomicWrite } from './store.mjs';
import { ensureDaemon } from './daemon.mjs';
import { settings, readConfig, doctor } from './tailscale.mjs';
import { normalizeAccent } from '../core/accent.mjs';
import { markdownSummary } from './summary.mjs';
import { watchSubmissions } from './watch.mjs';
export function parseArgs(args) {
  const options = {},
    positional = [];
  const booleans = new Set([
    'json',
    'open',
    'no-serve',
    'no-copy-assets',
    'static',
    'safe-html',
    'inline-images',
    'no-inline-images',
    'once',
    'quiet-start',
    'all',
    'pending',
    'submitted',
    'archived',
    'include-source',
    'daemon',
    'foreground',
    'status',
    'stop',
    'help',
  ]);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-o') {
      options.o = args[++i];
      continue;
    }
    if (a.startsWith('--')) {
      const [key, ...parts] = a.slice(2).split('=');
      options[key] = parts.length ? parts.join('=') : booleans.has(key) ? true : args[++i];
      if (options[key] === undefined) throw Error(`Missing value for --${key}`);
    } else positional.push(a);
  }
  return { options, positional };
}
const output = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n');
const input = (file) => (file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8'));
export async function main(args) {
  const { options: o, positional: p } = parseArgs(args),
    [command, id, file] = p;
  if (!command || o.help) {
    console.log(
      'qsheet 0.1.0: a decision canvas for agents\n\nUsage: qsheet <create|update|read|list|watch|archive|render|serve|config|doctor> [arguments]\n\nCreate: qsheet create review.md --json\nStatic: qsheet render review.md --static -o review.html\nWatch: qsheet watch <id> --once --quiet-start --since-rev 1\nAccent: qsheet config set accent "#2563eb"   (qsheet config unset accent restores the default)',
    );
    return;
  }
  const config = settings(o),
    store = new Store(config.store);
  if (command === 'create' || command === 'update') {
    const sourceFile = command === 'create' ? id : file;
    if (!sourceFile) throw Error(`Usage: qsheet ${command} ${command === 'update' ? '<id> ' : ''}<file|->`);
    const opts = {
      ...o,
      sourcePath: sourceFile === '-' ? undefined : path.resolve(sourceFile),
      assetRoot: path.resolve(
        o['asset-root'] || (sourceFile === '-' ? process.cwd() : path.dirname(sourceFile)),
      ),
      copyAssets: !o['no-copy-assets'],
      safeHtml: config.safeHtml,
      cwd: process.cwd(),
    };
    const result =
      command === 'create'
        ? store.create(input(sourceFile), opts)
        : store.update(id, input(sourceFile), opts);
    if (!o['no-serve']) await ensureDaemon(config);
    const cid = result.meta.id,
      rev = result.meta.currentRev;
    let url = `${config.publicUrl}/c/${cid}`;
    if (config.token) url += '?t=' + encodeURIComponent(config.token);
    const info = {
      id: cid,
      rev,
      url,
      localUrl: `http://127.0.0.1:${config.port}/c/${cid}`,
      inbox: config.publicUrl + '/',
      store: config.store,
    };
    if (o.json) output(info);
    else console.log(url);
    if (o.open) {
      const proc = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
        stdio: 'ignore',
        detached: true,
      });
      proc.unref();
    }
    return;
  }
  if (command === 'list') {
    const status = o.all
      ? 'all'
      : o.submitted
        ? 'submitted'
        : o.archived
          ? 'archived'
          : o.pending
            ? 'pending'
            : undefined;
    const rows = store.list({ status, session: o.session });
    if (o.json) output(rows);
    else for (const m of rows) console.log(`${m.id}\tv${m.currentRev}\t${m.status}\t${m.title}`);
    return;
  }
  if (command === 'read') {
    if (!id) throw Error('Usage: qsheet read <id>');
    const data = store.get(id, { rev: o.rev === 'latest' ? undefined : o.rev });
    const dir = path.join(config.store, 'canvases', id, 'submissions');
    const files = fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter(
            (n) => n.endsWith('.json') && (!o.rev || o.rev === 'latest' || n.startsWith('v' + o.rev + '-')),
          )
          .sort()
      : [];
    const submissions = files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))),
      submission = submissions.at(-1);
    const format = o.format || 'json';
    if (format === 'markdown' || format === 'both')
      process.stdout.write(
        markdownSummary(submission, data.meta, files.length ? path.join(dir, files.at(-1)) : ''),
      );
    if (format === 'json' || format === 'both')
      output(
        o.submission === 'all'
          ? submissions
          : submission || {
              ...data,
              ...(!o['include-source'] ? { markdown: undefined, document: undefined } : {}),
            },
      );
    return;
  }
  if (command === 'watch') {
    if (!id && !o.all) throw Error('Usage: qsheet watch <id> or --all');
    await watchSubmissions(id, o, config);
    return;
  }
  if (command === 'archive') {
    store.archive(id);
    console.log(`Archived ${id}`);
    return;
  }
  if (command === 'serve') {
    const base = `http://127.0.0.1:${config.port}`;
    if (o.status) {
      try {
        const r = await fetch(base + '/api/health', {
          headers: config.token ? { Authorization: `Bearer ${config.token}` } : {},
          signal: AbortSignal.timeout(1500),
        });
        if (!r.ok) throw Error('HTTP ' + r.status);
        output(await r.json());
      } catch {
        console.log('Daemon stopped');
      }
      return;
    }
    if (o.stop) {
      const r = await fetch(base + '/api/admin/shutdown', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Qsheet-Request': '1',
          ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        },
        body: '{}',
      });
      if (!r.ok) throw Error('Shutdown failed: ' + r.status);
      console.log('Daemon stopped');
      return;
    }
    if (o.foreground) {
      const { startDaemon } = await import('./daemon.mjs');
      await startDaemon(config);
    } else {
      await ensureDaemon(config);
      console.log('qsheet listening on ' + config.publicUrl);
    }
    return;
  }
  if (command === 'config') {
    const c = readConfig(config.store);
    if (id === 'set') {
      if (!file || p[3] === undefined) throw Error('Usage: qsheet config set <key> <value>');
      let v;
      try {
        v = JSON.parse(p[3]);
      } catch {
        v = p[3];
      }
      if (file === 'accent') {
        v = normalizeAccent(v);
        if (!v)
          throw Error(
            'accent must be a hex color such as "#2563eb". To go back to the default: qsheet config unset accent',
          );
      }
      c[file] = v;
      atomicWrite(path.join(config.store, 'config.json'), JSON.stringify(c, null, 2));
    } else if (id === 'unset') {
      delete c[file];
      atomicWrite(path.join(config.store, 'config.json'), JSON.stringify(c, null, 2));
    } else if (id === 'get') output(c[file] ?? null);
    else output(c);
    return;
  }
  if (command === 'doctor') {
    const d = await doctor(o);
    console.log(d.lines.join('\n'));
    if (!d.ok) process.exitCode = 1;
    return;
  }
  if (command === 'render') {
    if (!id || !o.o) throw Error('Usage: qsheet render <file|-> --static -o <out.html>');
    const { compileStatic } = await import('./static-compiler.mjs');
    await compileStatic(input(id), {
      ...o,
      output: path.resolve(o.o),
      assetRoot: path.resolve(o['asset-root'] || (id === '-' ? process.cwd() : path.dirname(id))),
    });
    console.log(path.resolve(o.o));
    return;
  }
  throw Error('Unknown command: ' + command);
}
