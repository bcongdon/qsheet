// The page without a mouse, without a screen, and on paper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { browserFixture } from './browser-helper.mjs';

const REQUIRED = `---
title: Pick a venue
---

Where should it be?

\`\`\`qsheet:choice
id: venue
prompt: Where?
required: true
options:
  - { value: hall, label: Town hall }
  - { value: park, label: The park }
\`\`\`
`;
const focused = (page) => page.evaluate(() => document.activeElement.className || document.activeElement.id);

test(
  'titles name the canvas, and the keyboard scrolls the page from the start',
  { timeout: 60000 },
  async (t) => {
    const { page, base } = await browserFixture(t, { example: 'kitchen-sink.md' });
    assert.match(await page.title(), / · qsheet$/);
    assert.notEqual(await page.title(), 'Inbox · qsheet');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('#workspace').scrollTop > 100);
    await page.goto(base + '/');
    assert.equal(await page.title(), 'Inbox · qsheet');
  },
);

test(
  'a missing answer is announced, and the warning goes once it is given',
  { timeout: 60000 },
  async (t) => {
    const { page } = await browserFixture(t, { source: REQUIRED });
    await page.keyboard.press('Meta+Enter');
    const alert = page.getByRole('alert');
    await alert.waitFor();
    await page.getByText('The park', { exact: true }).click();
    await alert.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.missing-field').count(), 0);
    await page.keyboard.press('Meta+Enter');
    await page.locator('.readonly-banner').waitFor();
    assert.match(await focused(page), /readonly-banner/);
  },
);

test('shortcuts stop at an open dialog, and the drawer keeps the keyboard', { timeout: 60000 }, async (t) => {
  const { page, store, c } = await browserFixture(t);
  await page.getByRole('button', { name: 'Reset', exact: true }).last().click();
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('Meta+Enter');
  await page.waitForTimeout(300);
  assert.equal(store.get(c.meta.id).meta.status, 'pending');
  await page.keyboard.press('Escape');

  await page.keyboard.press('p');
  assert.equal(await page.locator('.app-shell').evaluate((shell) => shell.inert), true);
  for (let presses = 0; presses < 8; presses++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('.app-shell')), false);
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.app-shell').evaluate((shell) => shell.inert), false);
});

test('a new canvas leaves the keyboard where it was in the Inbox', { timeout: 60000 }, async (t) => {
  const { page, base, store } = await browserFixture(t);
  await page.goto(base + '/');
  const entry = page.locator('.inbox-entry').nth(1);
  const href = await entry.getAttribute('href');
  await entry.focus();
  store.create('# Newcomer\n');
  await page.locator('.inbox-entry', { hasText: 'Newcomer' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), href);
});

test('every page prints, without the controls around it', { timeout: 60000 }, async (t) => {
  const { page } = await browserFixture(t, { example: 'every-state.md', all: false });
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.rail').isVisible(), false);
  assert.equal(await page.locator('.sticky-footer').isVisible(), false);
  const { page: height, sheet } = await page.evaluate(() => ({
    page: document.documentElement.scrollHeight,
    sheet: document.querySelector('.sheet').scrollHeight,
  }));
  assert.ok(height >= sheet, `${height} of ${sheet}px`);
});

test('on a phone, every column of a gallery can be scrolled to', { timeout: 60000 }, async (t) => {
  const { page } = await browserFixture(t, { example: 'matrix-32.md' });
  await page.setViewportSize({ width: 390, height: 844 });
  const last = page.locator('.variant-col-head').last();
  await last.scrollIntoViewIfNeeded();
  const box = await last.boundingBox();
  assert.ok(box.x + box.width <= 391, `ends at ${box.x + box.width}px`);
});
