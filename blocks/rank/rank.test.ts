// The rank block: what authors may write, what survives a revision, and reordering by pointer, keys and buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerAs } from '../../test/answer-as.ts';
import { browserFixture, type Cleanup } from '../../test/browser-helper.ts';
import { parseDocument } from '../../cli/dsl-parser.ts';
import { reviseDraft } from '../../cli/revisions.ts';
import { initialBlocks } from '../../core/form.ts';
import type { AnswerField, CanvasDocument } from '../../core/types.ts';
import schema, { type RankAnswer, type RankBlock } from './schema.ts';

const pageOf = (ids: string[], suggested?: string[]) =>
  parseDocument(
    [
      '```qsheet:rank',
      'id: r',
      'prompt: Which first?',
      'items:',
      ...ids.map((id) => `  - { id: ${id}, label: Item ${id} }`),
      ...(suggested ? [`default: [${suggested.join(', ')}]`] : []),
      '```',
    ].join('\n'),
  );

const initial = (document: CanvasDocument) => answerAs<RankAnswer>({ blocks: initialBlocks(document) }, 'r');

const revise = (oldDocument: CanvasDocument, document: CanvasDocument, changes: Partial<RankAnswer>) => {
  const saved = { blocks: { r: { ...initial(oldDocument), ...changes } } };
  return answerAs<RankAnswer>(reviseDraft({ oldDocument, document, saved, revision: 2 }).draft, 'r');
};
const userOrder = (value: string[]): AnswerField<string[]> => ({
  value,
  source: 'user_override',
  untouched: false,
});

test('a suggested order must name every item once', () => {
  for (const suggested of [['a'], ['a', 'a'], ['a', 'z'], ['a', 'b', 'a']])
    assert.throws(() => pageOf(['a', 'b'], suggested), /every item ID once.*: a, b/, suggested.join());
  assert.throws(() => pageOf(['a', 'a']), /Duplicate item/);
  assert.deepEqual(initial(pageOf(['a', 'b'], ['b', 'a'])).value, ['b', 'a']);
  assert.equal(initial(pageOf(['a', 'b'])).value, null);
});

test('only a complete order is accepted, and the server decides whose it is', () => {
  const block = pageOf(['a', 'b'], ['b', 'a']).blocks[0] as RankBlock;
  for (const value of [['a'], ['a', 'a'], [], 'a', { 0: 'a' }])
    assert.throws(
      () => schema.acceptAnswer(block, { value } as unknown as RankAnswer),
      /Invalid response value/,
    );
  const claimed: RankAnswer = {
    type: 'rank',
    value: ['a', 'b'],
    source: 'ai_default',
    untouched: true,
  };
  assert.equal(schema.acceptAnswer(block, claimed).source, 'user_override');
});

test("a revision keeps the user's order when items come and go", () => {
  const before = pageOf(['a', 'b', 'c'], ['a', 'b', 'c']);
  const after = pageOf(['a', 'c', 'n', 'top'], ['top', 'a', 'n', 'c']);
  const carried = revise(before, after, userOrder(['c', 'b', 'a']));
  assert.deepEqual(carried.value, ['top', 'c', 'a', 'n']);
  assert.equal(carried.needs_review, true);
  assert.equal(carried.untouched, false);

  const untouched = revise(before, after, {});
  assert.deepEqual(untouched.value, ['top', 'a', 'n', 'c']);
  assert.equal(untouched.source, 'ai_default');
  assert.equal(untouched.needs_review, true);
});

/** The example page, with helpers for its first block. `saved` waits for a save and returns the answer. */
async function openExample(t: Cleanup) {
  const fixture = await browserFixture(t, { example: 'roadmap-ranking.md', all: false });
  const { page, store, c } = fixture;
  const block = page.locator('[data-block-id="projects"]');
  return {
    ...fixture,
    block,
    row: (id: string) => block.locator(`[data-item-id="${id}"]`),
    order: () =>
      block
        .locator('.order-row')
        .evaluateAll((rows: HTMLElement[]) => rows.map((row) => row.dataset.itemId).join(' ')),
    status: () => block.locator('.rank-status').innerText(),
    async saved() {
      await page.waitForTimeout(100);
      await page.waitForFunction(() =>
        document.querySelector('.footer-status')!.textContent.startsWith('Saved'),
      );
      return answerAs<RankAnswer>(store.get(c.meta.id).draft!, 'projects');
    },
  };
}

test('keys move focus and items, and reset returns to the suggestion', { timeout: 60000 }, async (t) => {
  const { page, block, row, order, status, errors } = await openExample(t);
  assert.equal(await order(), 'offline import search roles themes');
  assert.equal(await status(), 'Suggested order');
  const boxOf = (name: string) => block.getByRole('button', { name }).boundingBox();
  const resetBox = await boxOf('Reset');
  const labelLeft = () =>
    row('themes')
      .locator('.rank-label')
      .evaluate((n) => n.getBoundingClientRect().left);
  const left = await labelLeft();

  await row('offline').locator('.order-grip').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowUp');
  assert.equal(await order(), 'import offline search roles themes');
  assert.equal(await status(), 'Your order');
  assert.equal(await labelLeft(), left);
  assert.equal(await row('offline').locator('.rank-suggestion').innerText(), 'Suggested 1');
  assert.equal(
    await page.locator('[aria-live="polite"].sr-only').first().innerText(),
    'Spreadsheet import, 1 of 5',
  );
  // Focus stays with the item, so the same key moves it again.
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  assert.equal(await order(), 'offline search import roles themes');
  assert.equal(await block.evaluate((node) => node.classList.contains('is-overridden')), true);

  await block.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await order(), 'offline import search roles themes');
  assert.equal(await status(), 'Suggested order');
  assert.equal(await block.evaluate((node) => node.classList.contains('is-overridden')), false);
  assert.deepEqual(await boxOf('Reset'), resetBox);
  assert.deepEqual(errors, []);
});

test('dragging moves an item past several others; Escape puts it back', { timeout: 60000 }, async (t) => {
  const { page, row, order, saved, errors } = await openExample(t);
  const drag = async (from: string, to: string) => {
    const start = (await row(from).locator('.rank-label').boundingBox())!;
    const end = (await row(to).boundingBox())!;
    await page.mouse.move(start.x + 20, start.y + 10);
    await page.mouse.down();
    await page.mouse.move(start.x + 20, end.y + end.height / 2, { steps: 12 });
  };
  await drag('offline', 'roles');
  assert.equal(await order(), 'import search roles offline themes');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await order(), 'offline import search roles themes');

  await drag('offline', 'roles');
  await page.mouse.up();
  assert.equal(await order(), 'import search roles offline themes');
  assert.equal(await row('offline').getAttribute('style'), '');
  const answer = await saved();
  assert.deepEqual(answer.value, ['import', 'search', 'roles', 'offline', 'themes']);
  assert.equal(answer.source, 'user_override');
  // The dragged item has focus, so keys carry on from there.
  await page.keyboard.press('Shift+ArrowDown');
  assert.equal(await order(), 'import search roles themes offline');
  assert.deepEqual(errors, []);
});

test(
  'a required ranking can be answered by keeping the order, then is read-only',
  { timeout: 60000 },
  async (t) => {
    const { page, store, c, block, errors } = await openExample(t);
    const audiences = page.locator('[data-block-id="audiences"]');
    await page.keyboard.press('Meta+Enter');
    await page.locator('.validation-banner').waitFor();
    assert.equal(
      await audiences
        .locator('.order-grip')
        .first()
        .evaluate((n) => n === document.activeElement),
      true,
    );
    await audiences.getByRole('button', { name: 'Keep this order' }).click();
    await block.getByRole('button', { name: 'Move Dark theme up' }).click();
    await page.keyboard.press('Meta+Enter');
    await page.locator('.sheet.is-readonly').waitFor();
    assert.equal(await page.locator('.rank-block button').count(), 0);
    const response = store.get(c.meta.id).submission!;
    assert.deepEqual(answerAs<RankAnswer>(response, 'audiences').value, ['new', 'daily', 'admins']);
    assert.deepEqual(answerAs<RankAnswer>(response, 'projects').value, [
      'offline',
      'import',
      'search',
      'themes',
      'roles',
    ]);
    assert.deepEqual(errors, []);
  },
);

test('reset keeps the mark on a question this revision changed', { timeout: 60000 }, async (t) => {
  const { page, store, c, block, status } = await openExample(t);
  const blocks = initialBlocks(c.document);
  Object.assign(blocks.projects, userOrder(['themes', 'roles', 'search', 'import', 'offline']));
  store.saveDraft(c.meta.id, { blocks });
  store.update(c.meta.id, c.markdown.replace('matter most?', 'matter most to customers?'));
  await page.reload();
  const hint = block.locator('.review-hint');
  await hint.waitFor();
  assert.equal(await status(), 'Your order');
  await block.getByRole('button', { name: 'Keep this order' }).click();
  assert.equal(await hint.isVisible(), false);
  await block.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await hint.isVisible(), true);
});
