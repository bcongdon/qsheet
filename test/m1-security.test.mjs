import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startDaemon } from '../cli/daemon.mjs';
import { Store, initialBlocks } from '../cli/store.mjs';

const source =
  '# Review\n\n```qsheet:choice\nid: rollout\nprompt: Pick a rollout\noptions: [{value: canary, label: Canary}, {value: full, label: Full}]\ndefault: canary\n```\n';
function request(port, pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }),
      );
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
async function fixture(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-security-'));
  const store = new Store(directory);
  const canvas = store.create(source, { assetRoot: directory });
  const server = await startDaemon({ store, port: 0, ...options });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { directory, store, canvas, port: server.address().port };
}
const csrf = { 'X-Qsheet-Request': '1', 'Content-Type': 'application/json' };

test('loopback daemon health, baseline headers, no CORS, strict Host allowlist', async (t) => {
  const { port } = await fixture(t);
  const ok = await request(port, '/api/health');
  assert.equal(ok.status, 200);
  assert.equal(ok.json().ok, true);
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['referrer-policy'], 'no-referrer');
  assert.equal(ok.headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(ok.headers['content-security-policy'], /connect-src 'self'/);
  assert.equal(ok.headers['access-control-allow-origin'], undefined);
  assert.equal((await request(port, '/api/health', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await request(port, '/api/health', { headers: { Host: `localhost:${port}` } })).status, 200);
});

test('mutation requires CSRF header, JSON, accepted Origin and Fetch-Site', async (t) => {
  const { port, canvas } = await fixture(t);
  const endpoint = `/api/canvases/${canvas.meta.id}/draft`;
  for (const headers of [
    {},
    { 'Content-Type': 'application/json' },
    { 'X-Qsheet-Request': '1' },
    { ...csrf, Origin: 'https://evil.example' },
    { ...csrf, 'Sec-Fetch-Site': 'cross-site' },
    { ...csrf, 'Sec-Fetch-Site': 'same-site' },
  ]) {
    assert.equal(
      (await request(port, endpoint, { method: 'PUT', headers, body: { blocks: {} } })).status,
      403,
    );
  }
  const ok = await request(port, endpoint, {
    method: 'PUT',
    headers: { ...csrf, Origin: `http://localhost:${port}`, 'Sec-Fetch-Site': 'same-origin' },
    body: { rev: 1, blocks: initialBlocks(canvas.document) },
  });
  assert.equal(ok.status, 200);
});

test('raw and encoded traversal, null bytes and escaping symlinks return 403', async (t) => {
  const { port, canvas, directory } = await fixture(t);
  const id = canvas.meta.id;
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-outside-'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'private');
  fs.symlinkSync(outside, path.join(directory, 'escape'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  for (const suffix of ['../../etc/passwd', '%2e%2e/%2e%2e/etc/passwd', 'a%00.png', 'escape/secret.txt']) {
    const result = await request(port, `/c/${id}/files/${suffix}`);
    assert.equal(result.status, 403, `${suffix}: ${result.text}`);
  }
});

test('asking for a folder is a 404 and leaves the daemon running', async (t) => {
  const { port, canvas, directory } = await fixture(t);
  fs.mkdirSync(path.join(directory, 'folder'));
  for (const pathname of ['/assets/', `/c/${canvas.meta.id}/files/`, `/c/${canvas.meta.id}/files/folder`])
    assert.equal((await request(port, pathname)).status, 404, pathname);
  assert.equal((await request(port, '/api/health')).status, 200);
});

test('token exchange strips token and sets HttpOnly SameSite cookie; APIs require auth', async (t) => {
  const token = 'local-secret-123';
  const { port, canvas } = await fixture(t, { token });
  assert.equal((await request(port, '/api/canvases')).status, 401);
  assert.equal((await request(port, `/c/${canvas.meta.id}?t=wrong`)).status, 403);
  const redirect = await request(port, `/c/${canvas.meta.id}?t=${token}`);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, `/c/${canvas.meta.id}`);
  const cookie = redirect.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /Secure/);
  const authenticated = await request(port, '/api/canvases', { headers: { Cookie: cookie.split(';')[0] } });
  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.json().length, 1);
  assert.equal(
    (await request(port, '/api/health', { headers: { Authorization: `Bearer ${token}` } })).status,
    200,
  );
});

test('public HTTPS host and subpath, secure cookie and relative boot assets', async (t) => {
  const publicUrl = 'https://qsheet.example:8443/review';
  const { port, canvas } = await fixture(t, { token: 'secure-token', publicUrl });
  const headers = { Host: 'qsheet.example:8443' };
  const redirect = await request(port, `/review/c/${canvas.meta.id}?t=secure-token`, { headers });
  assert.equal(redirect.status, 302);
  assert.match(redirect.headers['set-cookie'][0], /; Secure/);
  assert.equal(redirect.headers.location, `/review/c/${canvas.meta.id}`);
  const page = await request(port, `/review/c/${canvas.meta.id}`, {
    headers: { ...headers, Authorization: 'Bearer secure-token' },
  });
  assert.equal(page.status, 200);
  assert.match(page.text, /src="\/review\/assets\/core.js"/);
  assert.doesNotMatch(page.text, /http:\/\/127.0.0.1/);
});

test('API returns requested canvas, atomic draft, immutable submission, and archive', async (t) => {
  const { port, canvas, store } = await fixture(t);
  const id = canvas.meta.id;
  const view = await request(port, `/api/canvases/${id}`);
  assert.equal(view.status, 200);
  assert.equal(view.json().meta.currentRev, 1);
  const payload = {
    schema_version: '1.0',
    canvas_id: id,
    revision: 1,
    status: 'submitted',
    submitted_at: new Date().toISOString(),
    duration_ms: 10,
    blocks: initialBlocks(canvas.document),
    annotations: [],
    general_note: '',
    summary_stats: {
      total_fields: 1,
      ai_default_untouched: 1,
      ai_default_confirmed: 0,
      user_overrides: 0,
      user_inputs: 0,
      annotations: 0,
    },
  };
  const result = await request(port, `/api/canvases/${id}/submit`, {
    method: 'POST',
    headers: csrf,
    body: payload,
  });
  assert.equal(result.status, 200, result.text);
  assert.equal(store.get(id).submission.canvas_id, id);
  assert.equal(
    (await request(port, `/api/canvases/${id}/archive`, { method: 'POST', headers: csrf, body: {} })).status,
    200,
  );
  assert.equal(store.get(id).meta.status, 'archived');
});

test('SSE broadcasts filesystem revisions from a concurrent Store writer', async (t) => {
  const { port, canvas, store } = await fixture(t);
  const events = [];
  let stream;
  await new Promise((resolve, reject) => {
    stream = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const packet = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const line = packet.split('\n').find((v) => v.startsWith('data: '));
          if (line) events.push(JSON.parse(line.slice(6)));
          else resolve();
        }
      });
    });
    stream.on('error', reject);
  });
  t.after(() => stream.destroy());
  const other = new Store(store.root);
  other.update(canvas.meta.id, source.replace('Pick a rollout', 'Choose a rollout'));
  const deadline = Date.now() + 2000;
  while (!events.find((event) => event.event === 'canvas.updated') && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10));
  const update = events.find((event) => event.event === 'canvas.updated');
  assert.equal(update?.id, canvas.meta.id);
  assert.equal(update?.rev, 2);
  stream.destroy();
});
