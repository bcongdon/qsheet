// The page while things happen around it: other canvases arriving, saves failing, answers being reset mid-draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browserFixture } from './browser-helper.ts';
import { answerAs } from './answer-as.ts';
import type { TriageAnswer } from '../blocks/triage/schema.ts';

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
  await page.waitForFunction(() =>
    /Can't reach/.test(document.querySelector('.footer-status')!.textContent!),
  );
  assert.equal(store.get(c.meta.id).draft, null);
  await page.unroute('**/draft');
  await page.goto(base + '/');
  await page.waitForTimeout(300);
  assert.equal(
    answerAs<TriageAnswer>(store.get(c.meta.id).draft!, 'pr_triage').rows['pr-418'].action.value,
    'close',
  );
});

test('resetting twice in a row leaves one sheet', { timeout: 60000 }, async (t) => {
  const { page, errors } = await browserFixture(t, { example: 'kitchen-sink.md' });
  await page.evaluate(() => {
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('.confirm-dialog button')].find(
      (b) => b.textContent === 'Reset',
    );
    confirm!.click();
    confirm!.click();
  });
  await page.waitForFunction(() => document.querySelector('.diagram svg'));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sheet').count(), 1);
  assert.deepEqual(errors, []);
});

test(
  'an archived canvas is read-only, also when it is archived while open',
  { timeout: 60000 },
  async (t) => {
    const { page, store, c, errors } = await browserFixture(t);
    assert.equal(await page.locator('.readonly-banner').count(), 0);
    store.archive(c.meta.id);
    await page.locator('.readonly-banner').waitFor();
    const isReadOnly = async () => {
      assert.equal(await page.locator('.readonly-banner').innerText(), 'Archived · Read-only');
      assert.equal(await page.locator('.triage-row .seg-btn:not(:disabled)').count(), 0);
      assert.equal(
        await page.locator('.sticky-footer').getByRole('button', { name: 'Dismiss' }).isVisible(),
        false,
      );
    };
    await isReadOnly();
    await page.reload();
    await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    await isReadOnly();
    assert.deepEqual(errors, []);
  },
);

test('the Inbox opens with a canvas whose tags were saved as text', { timeout: 60000 }, async (t) => {
  const { page, base, store, c, errors } = await browserFixture(t);
  const file = path.join(store.dir(c.meta.id), 'meta.json');
  fs.writeFileSync(file, JSON.stringify({ ...c.meta, tags: 'urgent,backend' }));
  await page.goto(base + '/');
  await page.getByRole('searchbox', { name: 'Filter canvases' }).fill('backend');
  assert.equal(await page.locator('.inbox-entry').count(), 1);
  assert.deepEqual(errors, []);
});

test(
  'a tab in the background gives up its event stream and catches up when it is back',
  { timeout: 60000 },
  async (t) => {
    const { page, store, c, server } = await browserFixture(t);
    const setHidden = (hidden: boolean) =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    const connections = () =>
      new Promise<number>((resolve) => server.getConnections((error, count) => resolve(count)));
    const before = await connections();
    await setHidden(true);
    await page.waitForTimeout(200);
    assert.ok((await connections()) < before);
    store.update(c.meta.id, store.get(c.meta.id).markdown);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#footerLoadBtn').isVisible(), false);
    await setHidden(false);
    await page.locator('#footerLoadBtn', { hasText: 'Load v2' }).waitFor();
  },
);
