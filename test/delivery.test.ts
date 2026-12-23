// How files reach the browser: compressed, cached without ever going stale, and without taking the daemon down.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import zlib from 'node:zlib';
import type { CanvasMeta } from '../core/types.ts';
import { startDaemon } from '../cli/daemon.ts';
import { imageSize } from '../cli/image-size.ts';
import { Store } from '../cli/store.ts';
import { browserFixture, root } from './browser-helper.ts';
import { portOf } from './port-of.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEklEQVR42mNk+M9Qz0AEYBxVCAAfBgMBaVT0cAAAAABJRU5ErkJggg==',
  'base64',
);

async function daemonFixture(t: TestContext, { copyAssets = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-delivery-'));
  const shots = path.join(dir, 'shots');
  fs.mkdirSync(shots);
  fs.writeFileSync(path.join(shots, 'a.png'), PNG);
  fs.writeFileSync(
    path.join(shots, 'b.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(5000)}</svg>`,
  );
  const store = new Store(path.join(dir, 'store'));
  const { meta } = store.create('# Shots\n\n![a](a.png)\n\n![b](b.svg)\n', { assetRoot: shots, copyAssets });
  const server = await startDaemon({ store, port: 0 });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const port = portOf(server);
  /** The raw response: unlike fetch, http.request doesn't decompress. */
  const get = (url: string, headers: http.OutgoingHttpHeaders = {}, method = 'GET') =>
    new Promise<{ status: number | undefined; headers: http.IncomingHttpHeaders; body: Buffer }>(
      (resolve, reject) => {
        const request = http.request({ port, path: url, headers, method }, (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () =>
            resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }),
          );
        });
        request.on('error', reject);
        request.end();
      },
    );
  return { dir, shots, store, meta, get };
}

test('bundled files are compressed, and kept only under the URL of their version', async (t) => {
  const { get } = await daemonFixture(t);
  const page = (await get('/')).body.toString();
  const url = page.match(/src="([^"]+core\.js[^"]*)"/)![1];
  const plain = await get(url);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.match(plain.headers['cache-control']!, /immutable/);
  const decoders: [string, (body: Buffer) => Buffer][] = [
    ['br', zlib.brotliDecompressSync],
    ['gzip', zlib.gunzipSync],
  ];
  for (const [encoding, open] of decoders) {
    const packed = await get(url, { 'Accept-Encoding': encoding });
    assert.equal(packed.headers['content-encoding'], encoding);
    assert.ok(packed.body.length < plain.body.length / 2);
    assert.deepEqual(open(packed.body), plain.body);
  }
  const outdated = await get('/assets/core.js?v=000000000000');
  assert.equal(outdated.headers['cache-control'], 'no-cache');
  assert.equal((await get('/assets/core.js', { 'If-None-Match': outdated.headers.etag })).status, 304);
  const head = await get('/assets/core.js', {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers['content-length']), plain.body.length);
  assert.equal((await get('/', { 'Accept-Encoding': 'br' })).headers['content-encoding'], 'br');
  assert.equal((await get('/api/events', {}, 'HEAD')).status, 200);
});

test('copied images are kept for good; images served in place are checked each time', async (t) => {
  const copied = await daemonFixture(t);
  const urls = Object.values(copied.store.imageURLs(copied.meta.id, 1));
  const [png, svg] = await Promise.all(urls.map((url) => copied.get(url, { 'Accept-Encoding': 'br' })));
  assert.match(png.headers['cache-control']!, /immutable/);
  assert.equal(png.headers['content-encoding'], undefined);
  assert.equal(svg.headers['content-encoding'], 'br');
  // An SVG opened on its own can hold scripts.
  assert.match(svg.headers['content-security-policy'] as string, /default-src 'none'.*sandbox/);

  const { get, store, meta, shots } = await daemonFixture(t, { copyAssets: false });
  const url = store.imageURLs(meta.id, 1)['a.png'];
  const before = await get(url);
  assert.equal(before.headers['cache-control'], 'no-cache');
  assert.equal((await get(url, { 'If-None-Match': before.headers.etag })).status, 304);
  fs.writeFileSync(path.join(shots, 'a.png'), Buffer.concat([PNG, Buffer.from('retaken')]));
  assert.equal((await get(url, { 'If-None-Match': before.headers.etag })).status, 200);
});

test('one damaged canvas or unreadable image leaves the rest working', async (t) => {
  const { get, store, meta, dir } = await daemonFixture(t);
  const other = store.create('# Other\n');
  fs.writeFileSync(path.join(store.dir(other.meta.id), 'meta.json'), '');
  const [image] = Object.values(store.imageURLs(meta.id, 1));
  fs.chmodSync(path.join(dir, 'store/canvases', meta.id, 'assets', path.basename(image)), 0o000);

  const failed = await get(image);
  assert.equal(failed.status, 500);
  assert.doesNotMatch(failed.body.toString(), /canvases/); // no paths on this machine
  assert.equal((await get('/api/health')).status, 200);
  assert.equal((await get(`/c/${meta.id}`)).status, 200);
  assert.deepEqual(
    (JSON.parse((await get('/api/canvases')).body.toString()) as CanvasMeta[]).map(({ id }) => id),
    [meta.id],
  );
});

test('image sizes are read from PNG, WebP and GIF headers, and left out when unknown', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-size-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, bytes: string | Buffer) => {
    fs.writeFileSync(path.join(dir, name), bytes);
    return path.join(dir, name);
  };
  assert.deepEqual(imageSize(write('a.png', PNG)), [2, 3]);
  assert.deepEqual(imageSize(write('a.gif', Buffer.from('GIF89a\x05\x00\x07\x00', 'latin1'))), [5, 7]);
  assert.deepEqual(imageSize(path.join(root, 'web/src/art/quail-asleep.webp')), [320, 244]);
  // Start of image, a comment of 2 bytes, then the frame header: height 8, width 6.
  assert.deepEqual(
    imageSize(write('a.jpg', Buffer.from('ffd8fffe00040000ffc0000b080008000601011100', 'hex'))),
    [6, 8],
  );
  assert.equal(imageSize(write('photo.jpg', Buffer.from('ffd8ffe100080000', 'hex'))), null);
  assert.equal(imageSize(write('a.svg', '<svg/>')), null);
  assert.equal(imageSize(path.join(dir, 'missing.png')), null);
});

test(
  'text shows while the libraries for diagrams and math are still loading',
  { timeout: 60000 },
  async (t) => {
    const source =
      '# Doc\n\nReadable at once.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```dot\ndigraph { a -> b }\n```\n\nThen $x^2$.\n\n```mermaid\nnot a diagram\n```\n';
    const { page, errors } = await browserFixture(t, { source });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/assets/vendor/**', async (route) => {
      await held;
      await route.continue();
    });
    await page.reload({ waitUntil: 'commit' });
    await page.getByText('Readable at once.').waitFor();
    assert.equal(await page.locator('.diagram.is-waiting').count(), 3);
    release();
    await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    assert.equal(await page.locator('.diagram svg').count(), 2);
    assert.equal(await page.locator('.katex').count(), 1);
    // One that can't be drawn goes back to its source, with the reason.
    assert.match((await page.locator('.render-error').textContent())!, /^mermaid: /);
    assert.equal(await page.locator('pre', { hasText: 'not a diagram' }).count(), 1);
    assert.deepEqual(errors, []);
  },
);
