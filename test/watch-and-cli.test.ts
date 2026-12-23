import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Canvas } from '../core/types.ts';
import { startDaemon } from '../cli/daemon.ts';
import { Store, initialBlocks } from '../cli/store.ts';
import { isFunneledBy } from '../cli/tailscale.ts';
import { portOf } from './port-of.ts';

const bin = fileURLToPath(new URL('../bin/qsheet.mjs', import.meta.url));
const page = `---
title: Review
---
# Review
\`\`\`qsheet:choice
id: go
prompt: Ship?
options: [{value: yes, label: Ship}, {value: no, label: Hold}]
default: yes
\`\`\`
`;

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-watch-'));
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const parseLines = (text: string) =>
  text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

function fixture() {
  const dir = tempDir();
  const store = new Store(dir);
  return { dir, store, canvas: store.create(page) };
}

function submit(store: Store, canvas: Canvas) {
  // What the browser posts has more in it than the server reads.
  const payload = {
    schema_version: '1.0',
    canvas_id: canvas.meta.id,
    revision: 1,
    status: 'submitted',
    submitted_at: new Date().toISOString(),
    duration_ms: 1,
    summary_stats: {},
    blocks: initialBlocks(canvas.document),
    annotations: [],
    general_note: '',
  };
  return store.submit(canvas.meta.id, payload);
}

/** Starts `qsheet watch`, by default with no daemon to reach: nothing listens on port 1. */
function watch(dir: string, args: string[], port = 1) {
  const child = spawn(process.execPath, [bin, 'watch', ...args, '--store', dir, '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => (output.stdout += chunk));
  child.stderr.on('data', (chunk) => (output.stderr += chunk));
  const ended = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) =>
    child.on('exit', (code) => resolve({ code, ...output })),
  );
  return { output, ended };
}

test('replays submit before --once --quiet-start with strictly NDJSON', async () => {
  const { dir, store, canvas } = fixture();
  submit(store, canvas);
  const { ended } = watch(dir, [canvas.meta.id, '--once', '--quiet-start', '--since-rev', '1']);
  const { code, stdout, stderr } = await ended;
  assert.equal(code, 0, stderr);
  const event = JSON.parse(stdout.trim());
  assert.equal(event.event, 'submitted');
  assert.equal(event.id, canvas.meta.id);
});

test('quiet startup and fs.watch fallback after unreachable daemon', async () => {
  const { dir, store, canvas } = fixture();
  const { output, ended } = watch(dir, [canvas.meta.id, '--once', '--quiet-start']);
  await delay(250);
  assert.equal(output.stdout, '');
  submit(store, canvas);
  const { code, stdout, stderr } = await ended;
  assert.equal(code, 0, stderr);
  assert.equal(JSON.parse(stdout.trim()).rev, 1);
});

test('--all sees multiple canvases without polling', async () => {
  const { dir, store, canvas } = fixture();
  const other = store.create(page);
  const { ended } = watch(dir, ['--all', '--quiet-start', '--timeout', '1']);
  await delay(200);
  submit(store, canvas);
  submit(store, other);
  const { code, stdout, stderr } = await ended;
  assert.equal(code, 0, stderr);
  const ids = parseLines(stdout).map((event) => event.id);
  assert.deepEqual(new Set(ids), new Set([canvas.meta.id, other.meta.id]));
});

test('--session reports drafts saved in that session and no other', { timeout: 10000 }, async (t) => {
  const store = new Store(tempDir());
  const [mine, other] = ['mine', 'other'].map((session) => store.create(page, { session }));
  const server = await startDaemon({ store, port: 0 });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = portOf(server);
  const args = ['--all', '--session', 'mine', '--events', 'draft', '--once', '--timeout', '3'];
  const { ended } = watch(store.root, args, port);
  // Saves again and again, because nothing says when the watch has connected.
  const save = ({ meta }: Canvas) =>
    fetch(`http://127.0.0.1:${port}/api/canvases/${meta.id}/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Qsheet-Request': '1' },
      body: JSON.stringify({ rev: 1, blocks: {} }),
    });
  const saves: Promise<unknown>[] = [];
  const saving = setInterval(() => saves.push(save(other).then(() => save(mine))), 100);
  const { stdout, stderr } = await ended;
  clearInterval(saving);
  await Promise.all(saves); // the server closes after this
  assert.equal(stderr, '');
  assert.deepEqual(parseLines(stdout), [{ event: 'draft', id: mine.meta.id, rev: 1, session: 'mine' }]);
});

test('only a funnel that leads to the qsheet port counts as public', () => {
  // The shape of `tailscale funnel status --json`: `HTTPS: true` is there whether or not anything is public.
  const status = (allowed?: Record<string, boolean>, target = 'http://127.0.0.1:4242') => ({
    TCP: { 443: { HTTPS: true }, 8443: { HTTPS: true } },
    Web: {
      'mini.example.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:9000' } } },
      'mini.example.ts.net:8443': { Handlers: { '/': { Path: '/srv' }, '/q': { Proxy: target } } },
    },
    ...(allowed ? { AllowFunnel: allowed } : {}),
  });
  const qsheetHost = { 'mini.example.ts.net:8443': true };
  assert.equal(isFunneledBy(status(), 4242), false);
  assert.equal(isFunneledBy(status({ 'mini.example.ts.net:443': true }), 4242), false);
  assert.equal(isFunneledBy(status({ 'mini.example.ts.net:8443': false }), 4242), false);
  assert.equal(isFunneledBy(status(qsheetHost), 4242), true);
  assert.equal(isFunneledBy(status(qsheetHost, 'http://localhost:4242/base'), 4242), true);
  assert.equal(isFunneledBy(status(qsheetHost, 'http://127.0.0.1:42420'), 4242), false);
  assert.equal(isFunneledBy({ Foreground: { session: status(qsheetHost) } }, 4242), true);
  assert.equal(isFunneledBy({}, 4242), false);
});

test('render says it is not available yet, and the help leaves it out', () => {
  const qsheet = (...args: string[]) =>
    spawnSync(process.execPath, [bin, ...args, '--store', tempDir()], { encoding: 'utf8' });
  const { status, stderr } = qsheet('render', 'review.md', '--static', '-o', 'review.html');
  assert.equal(status, 1);
  assert.match(stderr, /^qsheet render .*not available yet/);
  assert.doesNotMatch(qsheet('--help').stdout, /render/);
});

test('--tags is a list and --harness is kept, on create and on update', () => {
  const dir = tempDir();
  const file = path.join(dir, 'review.md');
  fs.writeFileSync(file, page.replace('title: Review', 'title: Review\ntags: single\nharness: codex'));
  const meta = (...args: string[]) => {
    const flags = ['--no-serve', '--json', '--store', dir];
    const { stdout, stderr } = spawnSync(process.execPath, [bin, ...args, ...flags], { encoding: 'utf8' });
    assert.equal(stderr, '');
    return new Store(dir).get(JSON.parse(stdout).id).meta;
  };
  const plain = meta('create', file);
  assert.deepEqual([plain.tags, plain.harness], [['single'], 'codex']);
  const created = meta('create', file, '--tags', 'a, b', '--harness', 'claude');
  assert.deepEqual([created.tags, created.harness], [['a', 'b'], 'claude']);
  const updated = meta('update', created.id, file, '--tags', 'c', '--harness', 'other');
  assert.deepEqual([updated.tags, updated.harness], [['c'], 'other']);
});

test('CLI validates then creates without daemon and reads delta summary', () => {
  const dir = tempDir();
  const file = path.join(dir, 'review.md');
  fs.writeFileSync(file, page);
  const qsheet = (...args: string[]) =>
    spawnSync(process.execPath, [bin, ...args, '--store', dir], { encoding: 'utf8' });

  const created = qsheet('create', file, '--no-serve', '--json');
  assert.equal(created.status, 0, created.stderr);
  const info = JSON.parse(created.stdout);
  assert.ok(info.url.endsWith('/c/' + info.id));

  const store = new Store(dir);
  submit(store, store.get(info.id));
  const read = qsheet('read', info.id, '--format', 'markdown');
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /### Overrides & User Input[\s\S]*### Unchanged AI Defaults/);
  assert.match(read.stdout, /`go`: `yes` \(untouched\)/);
});
