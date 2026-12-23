import test from 'node:test';
import assert from 'node:assert/strict';
import { browserFixture } from './browser-helper.ts';

test(
  'the sidebar is resized by dragging or keys, within limits, and remembered',
  { timeout: 60000 },
  async (t) => {
    const { page, base, canvases, errors } = await browserFixture(t, { example: 'kitchen-sink.md' });
    const width = () => page.locator('.rail').evaluate((rail) => rail.getBoundingClientRect().width);
    // The page hears about a drag or a new window size a moment after the call returns.
    const waitForWidth = (expected: number) =>
      page.waitForFunction((n) => document.querySelector<HTMLElement>('.rail')!.offsetWidth === n, expected);
    const edge = page.getByRole('separator', { name: 'Sidebar width' });
    const reload = async () => {
      await page.reload();
      await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    };
    const drag = async (from: number, to: number) => {
      await page.mouse.move(from, 400);
      await page.mouse.down();
      await page.mouse.move((from + to) / 2, 420);
      await page.mouse.move(to, 440);
      await page.mouse.up();
    };

    assert.equal(await width(), 272);
    // Over the page, including the custom widget's frame, which would swallow the pointer without capture.
    await page.locator('.html-widget-frame').scrollIntoViewIfNeeded();
    await drag(273, 401);
    await waitForWidth(400);
    assert.equal(await edge.getAttribute('aria-valuenow'), '400');
    await page.mouse.move(700, 400);
    assert.equal(await width(), 400);
    await reload();
    assert.equal(await width(), 400);

    await drag(400, 20);
    await waitForWidth(200);
    await drag(200, 1300);
    await waitForWidth(520);
    await edge.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await width(), 504);

    // A smaller window limits it for now, without forgetting the choice.
    await page.setViewportSize({ width: 1090, height: 800 });
    await waitForWidth(504);
    await page.setViewportSize({ width: 900, height: 800 });
    await waitForWidth(272);
    assert.equal(await edge.isVisible(), false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await waitForWidth(504);

    await edge.dblclick();
    assert.equal(await width(), 272);
    await page.locator('#railToggleBtn').click();
    assert.equal(await edge.isVisible(), false);
    await page.goto(`${base}/c/${canvases['matrix-32.md'].meta.id}`);
    assert.deepEqual(errors, []);
  },
);
