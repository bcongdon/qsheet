import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFrom, initialAnswer, openBlock, reviseAnswer, summaryOf } from '../../test/block-page.ts';
import schema, { type CompareAnswer, type CompareBlock } from './schema.ts';

const REPLIES = `id: r
prompt: Which reply?
default: short
options:
  - { value: short, label: Short, text: "Fixed in 2.4." }
  - { value: long, label: Detailed, text: "It is fixed in 2.4, out on Tuesday." }`;

test('the answer carries the text to use, worked out by the server', () => {
  const block = blockFrom<CompareBlock>('compare', REPLIES);
  const answer = initialAnswer<CompareAnswer>('compare', REPLIES);
  assert.equal(answer.text, 'Fixed in 2.4.');
  const edits = { short: 'Fixed in 2.4.', long: 'It is fixed.', gone: 'x' };
  const accepted = schema.acceptAnswer(block, { ...answer, value: 'long', edits, text: 'made up' });
  assert.equal(accepted.text, 'It is fixed.');
  assert.deepEqual(accepted.edits, { long: 'It is fixed.' });
  assert.throws(() => schema.acceptAnswer(block, { ...answer, value: 'gone' }), /Invalid response value/);
  assert.throws(() => blockFrom('compare', REPLIES.replace(', text: "Fixed in 2.4."', '')), /text/);
});

test('an edited suggestion is listed with the changes', () => {
  const answer: CompareAnswer = {
    ...initialAnswer<CompareAnswer>('compare', REPLIES),
    edits: { short: 'Fixed!' },
    text: 'Fixed!',
  };
  assert.match(summaryOf('r', answer), /Input\n- `r`: `short`\n {2}- Edited `short`: "Fixed!"/);
  const emptied: CompareAnswer = { ...answer, edits: { short: '' }, text: '' };
  assert.match(summaryOf('r', emptied), /deleted all of it/);
});

test("a revision keeps the user's version of an option that is still there", () => {
  const answer: CompareAnswer = {
    ...initialAnswer<CompareAnswer>('compare', REPLIES),
    value: 'long',
    untouched: false,
    edits: { long: 'It is fixed.' },
  };
  const carried = reviseAnswer('compare', REPLIES, REPLIES.replace('on Tuesday', 'on Friday'), answer);
  assert.equal(carried.text, 'It is fixed.');
  assert.equal(carried.needs_review, true);
  const gone = reviseAnswer('compare', REPLIES, REPLIES.replace('value: long', 'value: other'), answer);
  assert.deepEqual([gone.value, gone.text, gone.edits], [null, null, {}]);
});

test('picking by card, editing in place and undoing', { timeout: 60000 }, async (t) => {
  const { page, block, saved, submitted, errors } = await openBlock<CompareAnswer>(t, 'compare', REPLIES);
  const card = (value: string) => block.locator(`[data-value="${value}"]`);
  const radio = (name: string) => block.getByRole('radio', { name });
  await card('long').locator('.compare-text').click();
  assert.equal(await radio('Detailed').getAttribute('aria-checked'), 'true');
  // A second click on the card doesn't clear it, and the keyboard moves between options.
  await card('long').locator('.compare-text').click();
  assert.equal((await saved()).value, 'long');

  const textAt = async (selector: string) => {
    const { x, y, height } = (await card('short').locator(selector).boundingBox())!;
    return { x, y, height };
  };
  const plain = await textAt('.compare-text');
  await block.getByRole('button', { name: 'Edit Short' }).click();
  const field = await textAt('textarea');
  // One pixel of border and the padding outside the text; the text itself hasn't moved.
  assert.deepEqual([field.x + 9, field.y + 5, field.height - 10], [plain.x, plain.y, plain.height]);
  await page.keyboard.press('End');
  await page.keyboard.type(' Thanks!');
  let answer = await saved();
  assert.deepEqual([answer.value, answer.text], ['short', 'Fixed in 2.4. Thanks!']);
  await block.getByRole('button', { name: 'Finish editing Short' }).click();
  assert.equal(await card('short').locator('.compare-text').innerText(), 'Fixed in 2.4. Thanks!');
  await block.getByRole('button', { name: 'Undo edits to Short' }).click();
  answer = await saved();
  assert.deepEqual([answer.text, answer.edits], ['Fixed in 2.4.', {}]);

  await radio('Short').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  answer = await submitted();
  assert.deepEqual([answer.value, answer.source], ['long', 'user_override']);
  assert.equal(await block.getByRole('button', { name: /Edit/ }).count(), 0);
  assert.deepEqual(errors, []);
});
