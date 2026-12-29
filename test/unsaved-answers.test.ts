// Nothing a person typed may be lost: not when the server stops, not to another tab, and not to a new revision.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Store } from '../cli/store.ts';
import { startDaemon } from '../cli/daemon.ts';
import { mergeChanges } from '../core/merge.ts';
import type { BrowserContext, Page } from 'playwright-core';
import { browserFixture, type BrowserFixture } from './browser-helper.ts';
import { portOf } from './port-of.ts';
import { answerAs } from './answer-as.ts';
import type { ChoiceAnswer } from '../blocks/choice/schema.ts';

const SOURCE = `---
title: Pick a venue
---

Two questions.

\`\`\`qsheet:choice
id: venue
prompt: Where?
options:
  - { value: hall, label: Town hall }
  - { value: park, label: The park }
\`\`\`
`;
const REVISED = SOURCE.replace('Two questions.', 'Two questions, reworded.');

const note = (page: Page) => page.locator('#generalNote');
const status = (page: Page) => page.locator('.footer-status');
const pick = (page: Page, label: string) =>
  page.locator('[data-block-id=venue]').getByText(label, { exact: true }).click();
const draftOf = (store: Store, c: { meta: { id: string } }) => store.get(c.meta.id).draft!;
const saved = (page: Page) =>
  page.waitForFunction(() => /^Saved/.test(document.querySelector('.footer-status')!.textContent!));
const ready = (page: Page) => page.waitForFunction(() => window.__QSHEET_READY__ === true);

async function openTab(context: BrowserContext, page: Page) {
  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);
  return other;
}

test('merging a list keeps the order of whoever moved things, whatever the IDs look like', () => {
  const list = (...items: [id: string, text: string][]) => items.map(([id, text]) => ({ id, text }));
  const base = list(['1', 'a'], ['2', 'b'], ['3', 'c']);
  const moved = list(['3', 'c'], ['1', 'a'], ['2', 'b']);
  const edited = list(['1', 'a'], ['2', 'B'], ['new', 'd']);
  const swapped = list(['2', 'b'], ['1', 'a'], ['3', 'c']);
  // `edited` also removed 3, which the others left as it was.
  assert.deepEqual(mergeChanges(base, moved, edited), list(['1', 'a'], ['2', 'B'], ['new', 'd']));
  assert.deepEqual(mergeChanges(base, swapped, edited), list(['2', 'B'], ['1', 'a'], ['new', 'd']));
  assert.deepEqual(mergeChanges(base, edited, swapped), list(['2', 'B'], ['1', 'a'], ['new', 'd']));
});

test('mergeChanges keeps both sides, and mine where they clash', () => {
  const base = { a: 1, b: { x: 1, y: 1 }, notes: [{ id: 'n1', text: 'old' }], gone: 1 };
  const mine = {
    a: 2,
    b: { x: 2, y: 1 },
    notes: [
      { id: 'n1', text: 'old' },
      { id: 'n2', text: 'mine' },
    ],
    gone: 1,
  };
  const theirs = {
    a: 3,
    b: { x: 1, y: 3 },
    notes: [
      { id: 'n1', text: 'theirs' },
      { id: 'n3', text: 'new' },
    ],
  };
  assert.deepEqual(mergeChanges(base, mine, theirs), {
    a: 2,
    b: { x: 2, y: 3 },
    notes: [
      { id: 'n1', text: 'theirs' },
      { id: 'n3', text: 'new' },
      { id: 'n2', text: 'mine' },
    ],
  });
});

test('reloading straight after typing keeps the text', { timeout: 60000 }, async (t) => {
  const { page, store, c } = await browserFixture(t, { source: SOURCE });
  for (const text of ['first', 'first and second']) {
    await note(page).fill(text);
    await page.reload();
    await ready(page);
    assert.equal(await note(page).inputValue(), text);
  }
  await page.waitForTimeout(300);
  assert.equal(draftOf(store, c).general_note, 'first and second');
});

test('an answer typed while the server is down is saved once it is back', { timeout: 90000 }, async (t) => {
  const { page, store, c, server } = await browserFixture(t, { source: SOURCE });
  const port = portOf(server);
  const stop = (daemon: BrowserFixture['server']) =>
    new Promise((resolve) => (daemon.close(resolve), daemon.closeAllConnections()));
  await stop(server);
  await note(page).fill('typed offline');
  await status(page).filter({ hasText: "Can't reach qsheet" }).waitFor();

  let daemon = await startDaemon({ store, port });
  t.after(() => stop(daemon));
  await saved(page); // without another edit
  assert.equal(draftOf(store, c).general_note, 'typed offline');

  // The same, but the page is closed before the server returns.
  await stop(daemon);
  await note(page).fill('typed offline, then left');
  await status(page).filter({ hasText: "Can't reach qsheet" }).waitFor();
  await page.goto('about:blank');
  daemon = await startDaemon({ store, port });
  await page.goto(`http://127.0.0.1:${port}/c/${c.meta.id}`);
  await ready(page);
  assert.equal(await note(page).inputValue(), 'typed offline, then left');
  assert.equal(draftOf(store, c).general_note, 'typed offline, then left');
  assert.equal(
    await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('unsaved'))),
    false,
  );
});

test('two tabs add to each other, and submitting in one closes the other', { timeout: 60000 }, async (t) => {
  const { page, context, store, c, errors } = await browserFixture(t, { source: SOURCE });
  const other = await openTab(context, page);
  await note(page).fill('from the first tab');
  await saved(page);
  await pick(other, 'The park');
  await other.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>('#generalNote')!.value === 'from the first tab',
  );
  assert.equal(draftOf(store, c).general_note, 'from the first tab');
  assert.equal(answerAs<ChoiceAnswer>(draftOf(store, c), 'venue').value, 'park');

  // The first tab hasn't seen the pick. Its text field keeps focus and text while the pick arrives.
  await note(page).fill('from the first tab, longer');
  await page.waitForTimeout(500);
  assert.equal(await note(page).evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Meta+Enter');
  await page.locator('.readonly-banner').waitFor();
  const submission = store.get(c.meta.id).submission!;
  assert.equal(submission.general_note, 'from the first tab, longer');
  assert.equal(answerAs<ChoiceAnswer>(submission, 'venue').value, 'park');

  await other.locator('.readonly-banner').waitFor();
  assert.equal(await note(other).inputValue(), 'from the first tab, longer');
  assert.equal(store.submissions(c.meta.id).length, 1);
  assert.deepEqual(errors, []);
});

test('answers given after a new revision came out carry over to it', { timeout: 60000 }, async (t) => {
  const { page, store, c } = await browserFixture(t, { source: SOURCE });
  await note(page).fill('before');
  await saved(page);
  store.update(c.meta.id, REVISED);
  const load = page.locator('#footerLoadBtn');
  await load.waitFor();
  assert.equal(await load.textContent(), 'Load v2');
  assert.equal(await page.locator('#footerSubmitBtn').isVisible(), false);
  await note(page).fill('before and after');
  await pick(page, 'Town hall');
  await page.waitForTimeout(400);
  assert.equal(await load.isVisible(), true);
  await load.click();
  await page.getByText('Two questions, reworded.').waitFor();
  await ready(page);
  assert.equal(await note(page).inputValue(), 'before and after');
  assert.equal(answerAs<ChoiceAnswer>(draftOf(store, c), 'venue').value, 'hall');
  assert.equal(draftOf(store, c).rev, 2);
});
