// Records what every element looks like, so a refactor can prove it changed nothing.
//
//   node scripts/ui-snapshot.ts capture before.json              # this checkout
//   node scripts/ui-snapshot.ts capture before.json --root ../x  # another checkout
//   node scripts/ui-snapshot.ts compare before.json after.json   # exit 1 and a readable list if they differ
//
// It opens every example in Chrome in both themes and three widths, drives the page into its main states
// (answered, noted, revised, read-only, lightbox, drawer...), hovers and focuses one of each kind of control,
// and stores each element's box and visual styles. Build first: it reads dist/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import type { Locator } from '../web/node_modules/playwright-core/index.mjs';
import type * as storeModule from '../cli/store.ts';
import type * as daemonModule from '../cli/daemon.ts';
import type { Store } from '../cli/store.ts';
import { portOf } from '../test/port-of.ts';

/** Each element's box and styles, by the element's name. */
type Elements = Record<string, Record<string, string>>;
/** Every state recorded, by its label. */
type Snapshot = Record<string, Elements>;

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = ['pr-triage', 'kitchen-sink', 'every-state', 'triage-layouts', 'matrix-32', 'rfc-report'];
const WIDTHS = [1440, 900, 480];
const STYLES =
  `align-content align-items align-self background-color background-image background-position background-size
  border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style border-bottom-width border-left-color
  border-left-style border-left-width border-right-color border-right-style border-right-width border-top-color border-top-left-radius
  border-top-right-radius border-top-style border-top-width bottom box-shadow clip-path color column-gap content cursor display fill
  flex-basis flex-direction flex-grow flex-shrink flex-wrap font-family font-size font-style font-weight grid-area justify-content
  justify-items justify-self left letter-spacing line-height list-style-type margin-bottom margin-left margin-right margin-top
  max-height max-width min-height min-width object-fit opacity order outline-color outline-offset outline-style outline-width
  overflow-wrap overflow-x overflow-y padding-bottom padding-left padding-right padding-top pointer-events position resize right
  row-gap stroke stroke-width table-layout text-align text-decoration-line text-overflow text-transform text-underline-offset top
  transform vertical-align visibility white-space z-index`.split(/\s+/);

/** A canvas ID seeds the blind order and appears in asset paths, so every run needs the same ones. */
function fixId(store: Store, id: string, fixed: string) {
  const from = store.dir(id),
    to = path.join(path.dirname(from), fixed);
  fs.renameSync(from, to);
  for (const file of fs.readdirSync(to, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !/\.(json|md)$/.test(file.name)) continue;
    const full = path.join(file.parentPath, file.name);
    fs.writeFileSync(
      full,
      fs
        .readFileSync(full, 'utf8')
        .replaceAll(id, fixed)
        .replace(/"(createdAt|updatedAt)": "[^"]*"/g, '"$1": "2026-01-02T12:00:00.000Z"'),
    );
  }
  return fixed;
}

/** Runs in the page. */
function readElements({ styles, only }: { styles: string[]; only?: string }): Elements {
  const elements: Elements = {},
    seen = new Map<string, number>();
  const name = (node: Element): string => {
    const own =
      node.tagName.toLowerCase() +
      [...node.classList]
        .filter((c) => !/^(gv|mermaid)-|^flowchart/.test(c))
        .sort()
        .map((c) => '.' + c)
        .join('');
    const parent =
      node.parentElement && node.parentElement !== document.body ? name.cache.get(node.parentElement) : '';
    const key = `${parent}>${own}`,
      n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    const full = `${key}#${n}`;
    name.cache.set(node, full);
    return full;
  };
  name.cache = new Map<Element, string>();
  const read = (node: Element, pseudo?: string) => {
    const s = getComputedStyle(node, pseudo);
    return Object.fromEntries(styles.map((p) => [p, s.getPropertyValue(p)]));
  };
  for (const node of document.body.querySelectorAll('*')) {
    const full = name(node);
    if (only && !node.matches(only)) continue;
    if (node.closest('svg') && node.tagName !== 'svg' && !node.closest('.graphviz')) continue; // Mermaid numbers its own ids
    if (node.closest('.katex') && !node.matches('.katex')) continue;
    const r = node.getBoundingClientRect(),
      entry: Record<string, string> = {
        box: [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(' '),
        ...read(node),
      };
    for (const pseudo of ['::before', '::after', '::placeholder']) {
      const p = read(node, pseudo);
      if (
        pseudo === '::placeholder'
          ? (node as HTMLInputElement).placeholder
          : p.content !== 'none' && p.content !== 'normal'
      )
        for (const [k, v] of Object.entries(p)) entry[pseudo + ' ' + k] = v;
    }
    elements[full] = entry;
  }
  return elements;
}

async function capture(out: string, root: string) {
  // Checkouts from before the move to TypeScript have .mjs files.
  const load = <Module>(name: string) => {
    const file = path.join(root, name);
    // Which checkout it comes from is only known now, so the module's type is the caller's to name.
    return import(
      pathToFileURL(fs.existsSync(`${file}.ts`) ? `${file}.ts` : `${file}.mjs`).href
    ) as Promise<Module>;
  };
  const { Store } = await load<typeof storeModule>('cli/store'),
    { startDaemon } = await load<typeof daemonModule>('cli/daemon');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-snapshot-')),
    store = new Store(dir),
    ids: Record<string, string> = {};
  for (const [i, name] of EXAMPLES.entries()) {
    const file = path.join(here, 'examples', name + '.md'),
      made = store.create(fs.readFileSync(file, 'utf8'), { sourcePath: file });
    ids[name] = fixId(store, made.meta.id, 'g_' + 'abcdefgh'[i].repeat(16));
  }
  const server = await startDaemon({ store, port: 0 }),
    base = 'http://127.0.0.1:' + portOf(server);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  const page = await (
    await browser.newContext({
      viewport: { width: 1440, height: 960 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
    })
  ).newPage();
  // Widgets size their own frame in a few asynchronous steps, which would shift everything below by a varying amount.
  // Transitions are off so nothing is recorded halfway through one.
  await page.addInitScript(() => {
    if (window !== window.top) return;
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        'iframe.html-widget-frame{height:160px!important}' +
        '*,*::before,*::after{transition:none!important;animation:none!important}';
      document.head.append(style);
    });
  });
  const shots: Snapshot = {},
    problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  let theme = 'light',
    width = 1440;
  const settle = async () => {
    await page.waitForFunction(
      () =>
        window.__QSHEET_READY__ === true &&
        !/Saving/.test(document.querySelector('.footer-status')?.textContent || ''),
    );
    // Lazy images change the layout when they arrive, so load them all first.
    await page.evaluate(() =>
      Promise.all(
        [...document.images].map((image) => {
          image.loading = 'eager';
          return image.decode().catch(() => {});
        }),
      ),
    );
    await page.waitForTimeout(250);
  };
  const go = async (where: string) => {
    await page.goto(base + where);
    await settle();
  };
  const shot = async (label: string, only?: string) => {
    shots[`${label} | ${theme} | ${width}`] = await page.evaluate(readElements, { styles: STYLES, only });
  };
  const click = async (locator: Locator) => {
    if ((await locator.count()) && (await locator.first().isVisible())) {
      await locator.first().click();
      return true;
    }
    return false;
  };
  const setTheme = async (next: string) => {
    theme = next;
    await page.evaluate((t) => localStorage.setItem('qsheet:theme', t), next);
  };
  const resize = async (next: number) => {
    width = next;
    await page.setViewportSize({ width: next, height: 960 });
  };

  await go('/');
  for (const t of ['light', 'dark'])
    for (const w of WIDTHS) {
      await setTheme(t);
      await resize(w);
      for (const name of EXAMPLES) {
        await go('/c/' + ids[name]);
        await shot(name);
      }
      await go('/');
      await shot('inbox');
    }
  // One of each kind of control, hovered and focused.
  await resize(1440);
  for (const t of ['light', 'dark']) {
    await setTheme(t);
    for (const where of ['/', '/c/' + ids['every-state'], '/c/' + ids['matrix-32']]) {
      await go(where);
      const kinds = await page.evaluate(() => {
        const seen = new Set(),
          list = [];
        for (const node of document.querySelectorAll<HTMLButtonElement>(
          'button,a,input,textarea,select,summary,[tabindex],.triage-row,.prose-block',
        )) {
          const kind =
            node.tagName + '.' + [...node.classList].sort().join('.') + (node.disabled ? ':disabled' : '');
          if (seen.has(kind) || !node.checkVisibility()) continue;
          seen.add(kind);
          node.dataset.snap = String(list.length);
          list.push(kind);
        }
        return list;
      });
      for (const [i, kind] of kinds.entries()) {
        const node = page.locator(`[data-snap="${i}"]`),
          only = `[data-snap="${i}"],[data-snap="${i}"] *`;
        await node.scrollIntoViewIfNeeded();
        await node.hover({ force: true }).catch(() => {});
        await page.waitForTimeout(220);
        await shot(`hover ${where} ${kind}`, only);
        await page.mouse.move(0, 0);
        await page.keyboard.press('Shift');
        await node.focus().catch(() => {});
        await page.waitForTimeout(60);
        await shot(`focus ${where} ${kind}`, only);
      }
    }
  }
  // Drive the pages into their other states once, then record each in both themes.
  const both = async (label: string, prepare = async () => {}, open?: string) => {
    for (const t of ['light', 'dark']) {
      await setTheme(t);
      if (open) await go(open);
      else {
        await page.reload();
        await settle();
      }
      await prepare();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250);
      await shot(label);
    }
  };
  const every = '/c/' + ids['every-state'];
  await setTheme('light');
  await go(every);
  for (const block of await page.locator('.triage-block').all()) {
    const picks = block.locator('[data-action]:not([disabled])');
    await picks.nth(1).click();
    await picks.last().click();
    if (await click(block.locator('.note-add:visible'))) {
      await page.keyboard.type('A note');
      await page.keyboard.press('Escape');
    }
  }
  for (const block of await page.locator('.choice-block').all())
    await block.locator('[data-value]').last().click();
  await page.locator('.md-textarea').first().fill('Edited **text**\nsecond line');
  await page.locator('.pick-btn').first().click();
  const prose = page
    .locator('.prose-block')
    .filter({ has: page.locator('p') })
    .first();
  await prose.focus();
  await page.keyboard.press('m');
  await page.keyboard.type('A comment');
  await page.keyboard.press('Enter');
  await page.locator('#generalNote').fill('General');
  await settle();
  await both(
    'answered',
    async () => {
      for (const r of await page.locator('.rationale-toggle:visible').all()) await r.click();
      await page.locator('.md-mode-tabs button', { hasText: 'Diff' }).first().click();
    },
    every,
  );
  await both('draft preview', async () => {
    await page.locator('.md-mode-tabs button', { hasText: 'Preview' }).first().click();
  });
  await both('composer', async () => {
    await page.locator('.prose-block').nth(2).focus();
    await page.keyboard.press('m');
  });
  await both('drawer', async () => {
    await page.locator('#topbarPayloadBtn').click();
  });
  await both('reset dialog', async () => {
    await page.locator('.sticky-footer').getByRole('button', { name: 'Reset', exact: true }).click();
  });
  await both('accent panel', async () => {
    await page.locator('.accent-toggle').click();
  });
  await both('filter: modified', async () => {
    for (const f of await page.locator('[data-filter="Modified"]:not([disabled])').all()) await f.click();
  });
  await both('filter: needs input', async () => {
    for (const f of await page.locator('[data-filter="Needs input"]:not([disabled])').all()) await f.click();
  });
  await resize(480);
  await both('sidebar over page', async () => {
    await page.locator('#railToggleBtn').click();
  });
  await both('answered narrow');
  await resize(1440);
  const source = fs.readFileSync(path.join(here, 'examples/every-state.md'), 'utf8');
  store.update(
    ids['every-state'],
    source.replace(/^( *prompt: ")/gm, '$1Now: ').replace(/(cells: \{[^}]*?: ")/g, '$1New '),
    { sourcePath: path.join(here, 'examples/every-state.md') },
  );
  await both('revised', undefined, every);
  await both('old revision', undefined, every + '?rev=1');
  const matrix = '/c/' + ids['matrix-32'];
  await both(
    'matrix lightbox',
    async () => {
      await page.locator('.shot-card').first().focus();
      await page.keyboard.press('Space');
    },
    matrix,
  );
  await both('matrix compare', async () => {
    await page.locator('.shot-card').nth(1).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('c');
  });
  await both('matrix transposed', async () => {
    await page.keyboard.press('t');
    await page.keyboard.press('n');
  });
  await setTheme('light');
  await go(every);
  await page.locator('#footerSubmitBtn').click();
  await both('missing answer', async () => {
    if (await click(page.locator('#footerSubmitBtn'))) await page.waitForTimeout(600);
  });
  await setTheme('light');
  await page.reload();
  await settle();
  if ((await page.locator('.sheet.is-readonly').count()) === 0) {
    await page.locator('#footerSubmitBtn').click();
    await click(page.getByRole('button', { name: 'Submit anyway' }));
  }
  await page.locator('.sheet.is-readonly').waitFor();
  await both('read-only');
  await go('/c/' + ids['pr-triage']);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.locator('.sheet.is-readonly').waitFor();
  await both('dismissed');
  await both(
    'inbox: all',
    async () => {
      await page.getByRole('tab', { name: /^All/ }).click();
    },
    '/',
  );

  await browser.close();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(out, JSON.stringify(shots));
  console.log(
    `${Object.keys(shots).length} states, ${Object.values(shots).reduce((n, s) => n + Object.keys(s).length, 0)} elements → ${out}`,
  );
  if (problems.length) {
    console.error('Page errors:', problems);
    process.exitCode = 1;
  }
}

function compare(before: string, after: string) {
  const a = JSON.parse(fs.readFileSync(before, 'utf8')) as Snapshot,
    b = JSON.parse(fs.readFileSync(after, 'utf8')) as Snapshot,
    groups = new Map<string, string[]>();
  const note = (what: string, where: string) => groups.set(what, [...(groups.get(what) || []), where]);
  for (const state of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!a[state] || !b[state]) {
      note(a[state] ? 'state missing' : 'state added', state);
      continue;
    }
    for (const node of new Set([...Object.keys(a[state]), ...Object.keys(b[state])])) {
      const x = a[state][node],
        y = b[state][node],
        short = node.split('>').slice(-3).join(' > ').replace(/#\d+/g, '');
      if (!x || !y) {
        note(`${x ? 'element gone' : 'element added'}: ${short}`, state);
        continue;
      }
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)]))
        if (x[key] !== y[key]) note(`${short}\n    ${key}: ${x[key]} → ${y[key]}`, state);
    }
  }
  if (!groups.size) {
    console.log(`Identical: ${Object.keys(a).length} states.`);
    return;
  }
  const list = [...groups.entries()].sort((p, q) => q[1].length - p[1].length);
  console.log(`${list.length} kinds of difference. The most frequent:\n`);
  for (const [what, where] of list.slice(0, Number(process.env.LIMIT) || 40))
    console.log(`${what}\n    ${where.length}×, first in: ${where[0]}\n`);
  process.exitCode = 1;
}

const [command, first, second, value] = process.argv.slice(2);
if (command === 'capture' && first) await capture(first, second === '--root' ? path.resolve(value) : here);
else if (command === 'compare' && second) compare(first, second);
else {
  console.error(
    'Usage: ui-snapshot.ts capture <out.json> [--root <checkout>] | compare <before.json> <after.json>',
  );
  process.exitCode = 3;
}
