import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import type { Browser, BrowserContext, Page } from '../web/node_modules/playwright-core/index.mjs';
import type { Canvas } from '../core/types.ts';
import { Store } from '../cli/store.ts';
import { startDaemon } from '../cli/daemon.ts';
import { portOf } from './port-of.ts';

export const root = fileURLToPath(new URL('../', import.meta.url));

/** The part of a test's context the fixture uses; scripts that run outside a test give their own. */
export interface Cleanup {
  after(fn: () => unknown): void;
}

export interface BrowserFixtureOptions {
  example?: string;
  source?: string;
  all?: boolean;
}

/** What `browserFixture` returns. */
export interface BrowserFixture {
  dir: string;
  store: Store;
  /** The published examples by file name. */
  canvases: Record<string, Canvas>;
  /** The canvas the page has open. */
  c: Canvas;
  server: Awaited<ReturnType<typeof startDaemon>>;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  /** `http://127.0.0.1:<port>` */
  base: string;
  /** Messages of errors the page threw. */
  errors: string[];
}

/**
 * A server with its own temporary store, and Chrome open on one page; both are cleaned up after the test.
 *   example   file name in examples/ to open
 *   source    or the page's Markdown itself
 *   all       also publish the usual three examples, for tests that need a queue (then `example` must be one)
 */
export async function browserFixture(
  t: Cleanup,
  { example = 'pr-triage.md', source, all = !source }: BrowserFixtureOptions = {},
): Promise<BrowserFixture> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-browser-'));
  const store = new Store(dir);
  const queue = ['pr-triage.md', 'kitchen-sink.md', 'matrix-32.md'];
  const names = source ? [] : all ? queue : [example];
  const canvases: Record<string, Canvas> = {};
  for (const name of names) {
    const file = path.join(root, 'examples', name);
    canvases[name] = store.create(fs.readFileSync(file, 'utf8'), { sourcePath: file });
  }
  // Before anything is started: a page that doesn't parse would otherwise leave Chrome running.
  const c = source ? store.create(source) : canvases[example];
  const server = await startDaemon({ store, port: 0 });
  const launched: Browser[] = [];
  // Registered first: if Chrome doesn't start, the server would otherwise keep the test from ending.
  t.after(async () => {
    for (const browser of launched) await browser.close();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run'],
  });
  launched.push(browser);
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const base = 'http://127.0.0.1:' + portOf(server);
  await page.goto(base + '/c/' + c.meta.id);
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
  return { dir, store, canvases, c, server, browser, context, page, base, errors };
}

export async function screenshot(page: Page, name: string): Promise<void> {
  fs.mkdirSync('/tmp/qsheet-verify', { recursive: true });
  await page.screenshot({ animations: 'disabled', path: '/tmp/qsheet-verify/' + name + '.png' });
}
