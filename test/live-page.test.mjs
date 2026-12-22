// The page while things happen around it: other canvases arriving, saves failing, answers being reset mid-draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { browserFixture } from './browser-helper.mjs';

const NEW_CANVAS = '---\ntitle: Just arrived\n---\nHello.\n';

test(
  'a new canvas keeps the tab, filter and typing in the Inbox and sidebar',
  { timeout: 60000 },
  async (t) => {
    const { page, base, store, errors } = await browserFixture(t);
    await page.goto(base + '/');
    await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    await page.getByRole('tab', { name: /^All/ }).click();
    const search = page.getByRole('searchbox', { name: 'Filter canvases' });
    await search.click();
    await page.keyboard.type('arri');
    await page.locator('#railToggleBtn').click();
    await page.locator('.segmented-rail button').last().click();
    await search.focus();

    store.create(NEW_CANVAS);
    await page.locator('.inbox-entry', { hasText: 'Just arrived' }).waitFor();
    await page.keyboard.type('ved');
    assert.equal(await search.inputValue(), 'arrived');
    assert.equal(await page.getByRole('tab', { name: 'All (4)' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('.segmented-rail button').last().getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.rail').count(), 1);
    assert.deepEqual(errors, []);
  },
);

test('an edit whose save failed is sent again when the page is left', { timeout: 60000 }, async (t) => {
  const { page, base, store, c } = await browserFixture(t);
  await page.route('**/draft', (route) => route.abort());
  const row = page.locator('[data-block-id="pr_triage"] .triage-row').first();
  await row.getByRole('radio', { name: 'Close', exact: true }).click();
  await page.waitForFunction(() => /fail/i.test(document.querySelector('.footer-status').textContent));
  assert.equal(store.get(c.meta.id).draft, null);
  await page.unroute('**/draft');
  await page.goto(base + '/');
  await page.waitForTimeout(300);
  assert.equal(store.get(c.meta.id).draft.blocks.pr_triage.rows['pr-418'].action.value, 'close');
});

test('resetting twice in a row leaves one sheet', { timeout: 60000 }, async (t) => {
  const { page, errors } = await browserFixture(t, { example: 'kitchen-sink.md' });
  await page.evaluate(() => {
    const confirm = [...document.querySelectorAll('.confirm-dialog button')].find(
      (b) => b.textContent === 'Reset',
    );
    confirm.click();
    confirm.click();
  });
  await page.waitForFunction(() => document.querySelector('.diagram svg'));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sheet').count(), 1);
  assert.deepEqual(errors, []);
});
