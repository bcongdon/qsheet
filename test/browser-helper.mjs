import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import { Store } from '../cli/store.mjs';
import { startDaemon } from '../cli/daemon.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * A server with its own temporary store, and Chrome open on one page; both are cleaned up after the test.
 *   example   file name in examples/ to open
 *   source    or the page's Markdown itself
 *   all       also publish the usual three examples, for tests that need a queue (then `example` must be one)
 */
export async function browserFixture(t, { example = 'pr-triage.md', source, all = !source } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-browser-'));
  const store = new Store(dir);
  const queue = ['pr-triage.md', 'kitchen-sink.md', 'matrix-32.md'];
  const names = source ? [] : all ? queue : [example];
  const canvases = {};
  for (const name of names) {
    const file = path.join(root, 'examples', name);
    canvases[name] = store.create(fs.readFileSync(file, 'utf8'), { sourcePath: file });
  }
  // Before anything is started: a page that doesn't parse would otherwise leave Chrome running.
  const c = source ? store.create(source) : canvases[example];
  const server = await startDaemon({ store, port: 0 });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await browser.close();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await page.goto(base + '/c/' + c.meta.id);
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
  return { dir, store, canvases, c, server, browser, context, page, base, errors };
}

export async function screenshot(page, name) {
  fs.mkdirSync('/tmp/qsheet-verify', { recursive: true });
  await page.screenshot({ animations: 'disabled', path: '/tmp/qsheet-verify/' + name + '.png' });
}
