import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { Store, initialBlocks } from '../cli/store.mjs';
import { fileURLToPath } from 'node:url';
const bin = fileURLToPath(new URL('../bin/qsheet.mjs', import.meta.url));
const md =
  '---\ntitle: Review\n---\n# Review\n```qsheet:choice\nid: go\nprompt: Ship?\noptions: [{value: yes, label: Ship}, {value: no, label: Hold}]\ndefault: yes\n```\n';
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-watch-'));
  const store = new Store(dir);
  const c = store.create(md);
  return { dir, store, c };
}
function submit(store, c) {
  return store.submit(c.meta.id, {
    schema_version: '1.0',
    canvas_id: c.meta.id,
    revision: 1,
    status: 'submitted',
    submitted_at: new Date().toISOString(),
    duration_ms: 1,
    summary_stats: {},
    blocks: initialBlocks(c.document),
    annotations: [],
    general_note: '',
  });
}
function watch(dir, args) {
  const child = spawn(process.execPath, [bin, 'watch', ...args, '--store', dir, '--port', '1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '',
    err = '';
  child.stdout.on('data', (x) => (out += x));
  child.stderr.on('data', (x) => (err += x));
  const ended = new Promise((resolve) => child.on('exit', (code) => resolve({ code, out, err })));
  return {
    child,
    ended,
    get out() {
      return out;
    },
  };
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
test('replays submit before --once --quiet-start with strictly NDJSON', async () => {
  const { dir, store, c } = fixture();
  submit(store, c);
  const w = watch(dir, [c.meta.id, '--once', '--quiet-start', '--since-rev', '1']);
  const r = await w.ended;
  assert.equal(r.code, 0, r.err);
  const e = JSON.parse(r.out.trim());
  assert.equal(e.event, 'submitted');
  assert.equal(e.id, c.meta.id);
});
test('quiet startup and fs.watch fallback after unreachable daemon', async () => {
  const { dir, store, c } = fixture();
  const w = watch(dir, [c.meta.id, '--once', '--quiet-start']);
  await delay(250);
  assert.equal(w.out, '');
  submit(store, c);
  const r = await w.ended;
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out.trim()).rev, 1);
});
test('--all sees multiple canvases without polling', async () => {
  const { dir, store, c } = fixture();
  const d = store.create(md);
  const w = watch(dir, ['--all', '--quiet-start', '--timeout', '1']);
  await delay(200);
  submit(store, c);
  submit(store, d);
  const r = await w.ended;
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(
    new Set(
      r.out
        .trim()
        .split('\n')
        .map((x) => JSON.parse(x).id),
    ),
    new Set([c.meta.id, d.meta.id]),
  );
});
test('CLI validates then creates without daemon and reads delta summary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-cli-'));
  const file = path.join(dir, 'review.md');
  fs.writeFileSync(file, md);
  const cli = (args) => spawnSync(process.execPath, [bin, ...args, '--store', dir], { encoding: 'utf8' });
  const r = cli(['create', file, '--no-serve', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const info = JSON.parse(r.stdout);
  assert.ok(info.url.endsWith('/c/' + info.id));
  const store = new Store(dir);
  submit(store, store.get(info.id));
  const read = cli(['read', info.id, '--format', 'markdown']);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /### Overrides & User Input[\s\S]*### Unchanged AI Defaults/);
  assert.match(read.stdout, /`go`: `yes` \(untouched\)/);
});
