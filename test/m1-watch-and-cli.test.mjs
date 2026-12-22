import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store, initialBlocks } from '../cli/store.mjs';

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
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const parseLines = (text) =>
  text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

function fixture() {
  const dir = tempDir();
  const store = new Store(dir);
  return { dir, store, canvas: store.create(page) };
}

function submit(store, canvas) {
  return store.submit(canvas.meta.id, {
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
  });
}

/** Starts `qsheet watch` with no daemon to reach: nothing listens on port 1. */
function watch(dir, args) {
  const child = spawn(process.execPath, [bin, 'watch', ...args, '--store', dir, '--port', '1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => (output.stdout += chunk));
  child.stderr.on('data', (chunk) => (output.stderr += chunk));
  const ended = new Promise((resolve) => child.on('exit', (code) => resolve({ code, ...output })));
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

test('CLI validates then creates without daemon and reads delta summary', () => {
  const dir = tempDir();
  const file = path.join(dir, 'review.md');
  fs.writeFileSync(file, page);
  const qsheet = (...args) =>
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
