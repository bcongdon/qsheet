// The quail and the palette: art where it belongs, readable colors, and an answer's check that moves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Locator, Page } from 'playwright-core';
import { browserFixture } from './browser-helper.ts';
import { contrast } from '../web/src/accent.ts';
import type { Boot } from '../core/types.ts';
import { renderPage } from '../cli/page.ts';

const ready = (page: Page) => page.waitForFunction(() => window.__QSHEET_READY__ === true);
const loaded = (image: Locator) =>
  image.evaluate<boolean, HTMLImageElement>((node) => node.decode().then(() => node.naturalWidth > 0));

test('the Inbox tells an empty queue apart from a search with no matches', { timeout: 60000 }, async (t) => {
  const { page, base, store, canvases, errors } = await browserFixture(t);
  await page.goto(base + '/');
  await ready(page);
  const clear = page.locator('.inbox-clear');
  const noMatches = page.getByText('No canvases match these filters.');
  assert.equal(await clear.count(), 0);
  await page.getByRole('tab', { name: /^Submitted/ }).click();
  assert.equal(await noMatches.isVisible(), true);
  assert.equal(await clear.count(), 0);

  await page.getByRole('tab', { name: /^Pending/ }).click();
  for (const { meta } of Object.values(canvases)) store.archive(meta.id);
  await clear.waitFor();
  assert.match(await clear.innerText(), /Nothing needs you/);
  assert.equal(await loaded(clear.locator('img')), true);
  assert.equal(await clear.locator('img').getAttribute('alt'), '');
  await page.getByRole('searchbox').fill('zzz');
  assert.equal(await noMatches.isVisible(), true);
  assert.equal(await clear.count(), 0);
  assert.deepEqual(errors, []);
});

test(
  'the submitted banner gets a quail and stays its height; dismissed pages do not',
  { timeout: 60000 },
  async (t) => {
    const { page, store, c, base, canvases } = await browserFixture(t);
    await page.getByRole('button', { name: 'Dismiss' }).click();
    const banner = page.locator('.readonly-banner');
    await banner.waitFor();
    const { height } = (await banner.boundingBox())!;
    assert.equal(await banner.locator('img').count(), 0);
    await page.getByRole('button', { name: 'Undo dismiss' }).click();
    await banner.waitFor({ state: 'detached' });
    await page.keyboard.press('Meta+Enter');
    await banner.locator('img').waitFor();
    assert.equal(await loaded(banner.locator('img')), true);
    assert.equal((await banner.boundingBox())!.height, height);
    assert.equal(store.get(c.meta.id).meta.status, 'submitted');
    await page.goto(`${base}/c/${canvases['matrix-32.md'].meta.id}`);
    assert.equal(
      await page.locator('.brand-mark img').evaluate<number, HTMLImageElement>((n) => n.offsetWidth),
      24,
    );
  },
);

test('a page that cannot be drawn shows the error under the sorry quail', { timeout: 60000 }, async (t) => {
  const { page } = await browserFixture(t);
  await page.addInitScript(() => {
    Object.assign(window, {
      EventSource: function () {
        throw new Error('Broken on purpose');
      },
    });
  });
  await page.goto(new URL('/', page.url()).href);
  await page.locator('.art-sorry').waitFor();
  assert.equal(await page.locator('.workspace-scroll .error-banner').isVisible(), true);
});

test('art and favicon follow the base path', () => {
  const html = renderPage({} as Boot, 'n', '/review');
  assert.match(html, /<link rel="icon" type="image\/png" href="\/review\/assets\/art\/icon\.png\?v=\w{12}">/);
  const art = fs.readFileSync(new URL('../web/src/art.ts', import.meta.url), 'utf8');
  for (const [, file] of art.matchAll(/file: '([^']+)'/g))
    assert.ok(fs.existsSync(new URL(`../dist/art/${file}`, import.meta.url)), file);
});

test('text and labels meet 4.5:1 on every surface they sit on, in both themes', () => {
  const css = fs.readFileSync(new URL('../web/src/styles/tokens.css', import.meta.url), 'utf8');
  const [light, dark] = css.split("[data-theme='dark']");
  for (const [theme, source] of Object.entries({ light, dark })) {
    const token = Object.fromEntries(
      [...source.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
    );
    const pairs = ['ink', 'ink-secondary', 'ink-muted', 'accent-text'].flatMap((text) =>
      ['sheet', 'sheet-subtle', 'chrome'].map((surface) => [text, surface]),
    );
    pairs.push(['accent-ink-on', 'accent'], ['accent-text', 'accent-soft'], ['ink', 'chrome-subtle']);
    for (const [text, surface] of pairs) {
      const ratio = contrast(token[text], token[surface]);
      assert.ok(ratio >= 4.5, `${theme}: ${text} on ${surface} is ${ratio.toFixed(2)}`);
    }
  }
});

test('an answer gets a check without moving any button', { timeout: 60000 }, async (t) => {
  const { page } = await browserFixture(t);
  const row = page.locator('[data-block-id="pr_triage"] .triage-row').first();
  const boxes = () =>
    row.locator('.seg-btn').evaluateAll((all) =>
      all.map((node) => {
        const { left, top, width, height } = node.getBoundingClientRect();
        return [left, top, width, height].map((n) => Math.round(n * 10) / 10);
      }),
    );
  const hasCheck = (name: string) =>
    row
      .getByRole('radio', { name, exact: true })
      .evaluate((node) => getComputedStyle(node, '::before').maskImage.includes('svg'));
  const before = await boxes();
  assert.equal(await hasCheck('Approve'), false);
  for (const name of ['Approve', 'Comment', 'Close']) {
    await row.getByRole('radio', { name, exact: true }).click();
    assert.equal(await hasCheck(name), true, name);
    assert.deepEqual(await boxes(), before, name);
  }
});

test(
  "a gallery card's caption lines up with its name, and notes line up across cards",
  { timeout: 60000 },
  async (t) => {
    const { page } = await browserFixture(t, { example: 'every-state.md', all: false });
    const cards = await page.locator('[data-block-id="header"] .gallery-1d-card').evaluateAll((nodes) =>
      nodes.map((card) => {
        const box = (selector: string) => card.querySelector(selector)?.getBoundingClientRect();
        const [name, caption, note] = ['.variant-name', '.variant-spec', '.variant-note-input'].map(box);
        return { name: name!.left, caption: caption?.left, captionEnds: caption?.bottom, note: note!.top };
      }),
    );
    for (const { name, caption, captionEnds, note } of cards) {
      if (caption !== undefined) assert.equal(caption, name);
      assert.equal((captionEnds ?? 0) < note, true);
      assert.equal(note, cards[0].note);
    }
    assert.equal(cards.filter((card) => card.caption !== undefined).length, 2);
  },
);

test('a text field shows all of its text at any width', { timeout: 60000 }, async (t) => {
  const { page } = await browserFixture(t, { example: 'spring-launch.md', all: false });
  const cut = await page.locator('.growing-field').evaluateAll((fields) =>
    fields.flatMap((field) => {
      const text = field.querySelector('textarea')!;
      const widths = Array.from({ length: 300 }, (_, index) => 120 + index);
      return widths.filter((width) => {
        (field as HTMLElement).style.width = `${width}px`;
        return text.scrollHeight > text.clientHeight + 1;
      });
    }),
  );
  assert.deepEqual(cut, []);
});
