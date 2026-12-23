// An html widget's frame must settle at one height that holds its content, however slowly things load.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { browserFixture } from './browser-helper.ts';

const LOADS = 4;
const box = (height: number) => `<div class="box" style="height:${height}px;background:#ccd"></div>`;
const later = (delay: number, code: string) => `<script>setTimeout(() => { ${code} }, ${delay});</script>`;
const grow = (height: number) =>
  `document.body.insertAdjacentHTML('beforeend', '<div class="box" style="height:${height}px"></div>')`;

// Each frame starts at 120px. Expected heights are content + 32px of body margins + 2px of borders.
const WIDGETS = {
  short: { body: box(60), height: 94 },
  tall: { body: box(700), height: 734 },
  // One late step makes the content grow by exactly what the frame just did, which used to look like 100vh.
  late: { body: box(120) + later(60, grow(34)), height: 188 },
  steps: { body: box(40) + [1, 2, 3, 4, 5].map((n) => later(n * 40, grow(40))).join(''), height: 274 },
  collapsing: { body: '<h1 style="margin:40px 0;height:30px">Title</h1>', height: 112 },
  // A body as tall as the viewport overflows by its own margins at any height, so it gets the height it would
  // need at the author's: 118px inside the borders, plus 34.
  'vh-short': { body: '<style>body{height:100vh}</style>' + box(20), height: 152 },
  'vh-min': { body: '<style>body{min-height:100vh}</style>' + box(300), height: 334 },
  'vh-late': { body: '<style>body{min-height:100vh}</style>' + box(20) + later(80, grow(300)), height: 354 },
  'vh-flush': { body: '<style>body{margin:0;min-height:100vh}</style>' + box(20), height: 120 },
  'vh-inside': { body: `<main style="min-height:100vh">${box(20)}</main>`, height: 152 },
  'vh-variable': {
    body: '<style>:root{--h:100vh}main{min-height:var(--h)}</style><main></main>',
    height: 152,
  },
  'vh-half': { body: '<style>body{margin:0}main{height:50vh}</style><main></main>' + box(100), height: 202 },
  percent: { body: '<style>html,body{height:100%}</style>' + box(300), height: 334 },
};

const fence = '```';
const markdown = `---
title: Widget heights
---
${Object.entries(WIDGETS)
  .map(([id, { body }]) => `${fence}qsheet:html\nid: ${id}\nheight: 120\n---\n${body}\n${fence}\n`)
  .join('\n')}`;

/** Every frame's height once none has changed for half a second. */
const settledHeights = (page: Page) =>
  page.evaluate(async () => {
    const read = () =>
      Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>('.html-block')].map((block) => [
          block.dataset.blockId,
          block.querySelector('iframe')!.offsetHeight,
        ]),
      );
    let heights = read();
    for (let still = 0; still < 10;) {
      await new Promise((done) => setTimeout(done, 50));
      const next = read();
      still = JSON.stringify(next) === JSON.stringify(heights) ? still + 1 : 0;
      heights = next;
    }
    return heights;
  });

test('html widgets settle at one height that fits their content', { timeout: 120000 }, async (t) => {
  const { page, context, store, base, errors } = await browserFixture(t, {
    example: 'every-state.md',
    all: false,
  });
  const canvas = store.create(markdown, {});
  const expected = Object.fromEntries(Object.entries(WIDGETS).map(([id, { height }]) => [id, height]));
  const devtools = await context.newCDPSession(page);
  for (const rate of [1, 6]) {
    await devtools.send('Emulation.setCPUThrottlingRate', { rate });
    for (let load = 0; load < LOADS; load++) {
      await page.goto(`${base}/c/${canvas.meta.id}`);
      await page.waitForFunction(() => window.__QSHEET_READY__ === true);
      // Before scrolling: most of these frames are off screen, where the browser reports no size changes.
      await page.waitForTimeout(300 * rate);
      assert.deepEqual(await settledHeights(page), expected, `load ${load}, CPU ${rate}× slower`);
    }
  }
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  for (const frame of await page.locator('.html-widget-frame').all()) {
    await frame.scrollIntoViewIfNeeded();
    await page.waitForTimeout(50);
  }
  assert.deepEqual(await settledHeights(page), expected, 'after scrolling to each widget');
  assert.deepEqual(errors, []);
});
