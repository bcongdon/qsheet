import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import { Store } from '../cli/store.mjs';
import { startDaemon } from '../cli/daemon.mjs';
export const root = fileURLToPath(new URL('../', import.meta.url));
export async function browserFixture(t, { example = 'pr-triage.md', all = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-browser-')),
    store = new Store(dir);
  const names = all
    ? [
        'pr-triage.md',
        'kitchen-sink.md',
        ...(fs.existsSync(path.join(root, 'examples/matrix-32.md')) ? ['matrix-32.md'] : []),
      ]
    : [example];
  const canvases = {};
  for (const name of names) {
    const file = path.join(root, 'examples', name);
    canvases[name] = store.create(fs.readFileSync(file, 'utf8'), { sourcePath: file });
  }
  const server = await startDaemon({ store, port: 0 });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const base = 'http://127.0.0.1:' + server.address().port;
  const c = canvases[example];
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
