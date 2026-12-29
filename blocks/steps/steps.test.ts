import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFrom, initialAnswer, openBlock, reviseAnswer, summaryOf } from '../../test/block-page.ts';
import schema, { type Step, type StepsAnswer, type StepsBlock } from './schema.ts';

const planOf = (...steps: [id: string, text: string][]) =>
  [
    'id: p',
    'prompt: Plan',
    'steps:',
    ...steps.map(([id, text]) => `  - { id: "${id}", text: "${text}" }`),
  ].join('\n');
const PLAN = planOf(['1', 'Back up'], ['2', 'Copy'], ['3', 'Switch over']);
const answered = (value: Step[], removed: Step[] = []): StepsAnswer => ({
  ...initialAnswer<StepsAnswer>('steps', PLAN),
  value,
  removed,
  source: 'user_override',
  untouched: false,
});

test('a plan is its own suggestion, and is checked when it comes back', () => {
  const block = blockFrom<StepsBlock>('steps', PLAN);
  assert.throws(() => blockFrom('steps', `${PLAN}\ndefault: [1]`), /no default/);
  const same = schema.acceptAnswer(block, answered(block.steps.map(({ id, text }) => ({ id, text }))));
  assert.equal(same.source, 'ai_default');
  assert.equal(schema.acceptAnswer(block, answered([])).source, 'user_override');
  const step = { id: '1', text: 'Back up' };
  for (const [value, removed] of [
    [[step, step], []],
    [[{ id: '1', text: ' ' }], []],
    ['1', []],
    [null, []],
  ])
    assert.throws(
      () => schema.acceptAnswer(block, answered(value as Step[], removed as Step[])),
      /Invalid steps/,
    );
});

test('a step reworded in one tab and removed in another stays out, with its wording', () => {
  const block = blockFrom<StepsBlock>('steps', PLAN);
  const merged = answered(
    [
      { id: '1', text: 'Back up at night' },
      { id: 'added-x', text: 'Tell support' },
    ],
    [{ id: '1', text: 'Back up' }],
  );
  const expected = [[{ id: 'added-x', text: 'Tell support' }], [{ id: '1', text: 'Back up at night' }]];
  const accepted = schema.acceptAnswer(block, merged);
  assert.deepEqual([accepted.value, accepted.removed], expected);
  const carried = reviseAnswer('steps', PLAN, PLAN, merged);
  assert.deepEqual(carried.removed, expected[1]);
  assert.ok(carried.value.some((step) => step.text === 'Tell support'));
});

test('a step the user reworded outlives one the agent dropped', () => {
  const answer = answered([
    { id: '1', text: 'Back up' },
    { id: '2', text: 'Copy at night' },
    { id: '3', text: 'Switch over' },
  ]);
  const carried = reviseAnswer('steps', PLAN, planOf(['3', 'Switch over']), answer);
  assert.deepEqual(
    carried.value.map((step) => step.text),
    ['Copy at night', 'Switch over'],
  );
  assert.equal(carried.needs_review, true);
});

test("a revision keeps the user's order, wording, removals and additions", () => {
  const answer = answered(
    [
      { id: '3', text: 'Switch over at night' },
      { id: '1', text: 'Back up' },
      { id: 'added-x', text: 'Tell support' },
      { id: 'added-y', text: 'Send the report' },
    ],
    [{ id: '2', text: 'Copy' }],
  );
  const after = planOf(
    ['1', 'Back up twice'],
    ['new', 'Test'],
    ['2', 'Copy'],
    ['3', 'Switch'],
    ['s', 'Tell support'],
  );
  const carried = reviseAnswer('steps', PLAN, after, answer);
  assert.deepEqual(
    carried.value.map((step) => step.text),
    ['Switch over at night', 'Tell support', 'Back up twice', 'Test', 'Send the report'],
  );
  assert.deepEqual(carried.removed, [{ id: '2', text: 'Copy' }]);
  assert.equal(carried.needs_review, true);

  // Publishing the plan the user made leaves nothing to look at again.
  const adopted = planOf(...answer.value.map((step): [string, string] => [step.id, step.text]));
  const settled = reviseAnswer('steps', PLAN, adopted, { ...answer, removed: [] });
  assert.deepEqual(settled.value, answer.value);
  assert.equal(settled.source, 'ai_default');
});

test('the summary says what changed, not both plans', () => {
  const value = [
    { id: '1', text: 'Back up twice' },
    { id: '3', text: 'Switch over' },
    { id: 'added-x', text: 'Tell support' },
  ];
  const text = summaryOf('p', answered(value, [{ id: '2', text: 'Copy' }]));
  assert.match(text, /`p`: `\["Back up twice","Switch over","Tell support"\]`\n/);
  assert.match(text, /Reworded `1`, was: "Back up"\n {2}- Added: "Tell support"\n {2}- Removed: "Copy"/);
});

test('rewording, adding, removing and moving steps', { timeout: 60000 }, async (t) => {
  const { page, block, saved, submitted, errors } = await openBlock<StepsAnswer>(t, 'steps', PLAN);
  const texts = async () => (await saved()).value.map((step) => step.text);
  const step = (index: number) => block.locator('.order-row').nth(index);
  const field = (index: number) => step(index).locator('textarea');

  await field(1).fill('Copy in batches');
  assert.equal(await step(1).locator('.step-change').innerText(), 'Reworded');
  // Enter starts a step below, and Enter in an empty one is the end of it.
  await field(1).press('Enter');
  await page.keyboard.type('Compare the counts');
  await page.keyboard.press('Enter');
  assert.equal(await block.locator('.order-row').count(), 5);
  await page.keyboard.press('Enter');
  assert.equal(await block.locator('.order-row').count(), 4);
  assert.deepEqual(await texts(), ['Back up', 'Copy in batches', 'Compare the counts', 'Switch over']);

  // Emptying one of the agent's steps removes it, before focus leaves it too, and Undo brings its words back.
  await field(0).fill('');
  assert.deepEqual((await saved()).removed, [{ id: '1', text: 'Back up' }]);
  assert.deepEqual(await texts(), ['Copy in batches', 'Compare the counts', 'Switch over']);
  assert.deepEqual(await block.locator('.order-position').allInnerTexts(), ['–', '1', '2', '3']);
  await block.getByRole('button', { name: 'Put back Back up' }).click();
  await block.getByRole('button', { name: 'Remove Copy in batches' }).click();
  await step(3).locator('.order-grip').focus();
  await page.keyboard.press('Shift+ArrowUp');
  assert.deepEqual(await texts(), ['Back up', 'Switch over', 'Compare the counts']);

  // The removed step keeps the user's wording across a reload.
  await page.reload();
  await block.getByRole('button', { name: 'Put back Copy in batches' }).click();
  assert.equal((await texts()).includes('Copy in batches'), true);
  await block.getByRole('button', { name: 'Reset' }).click();
  assert.deepEqual(await texts(), ['Back up', 'Copy', 'Switch over']);
  assert.equal((await saved()).untouched, true);

  // An empty step moves nothing when focus leaves it, so the click that did it lands.
  await block.getByRole('button', { name: 'Add a step' }).click();
  await block.getByRole('button', { name: 'Keep this plan' }).click();
  assert.equal((await saved()).untouched, false);
  await block.getByRole('button', { name: 'Add a step' }).click();
  assert.equal(await block.locator('.order-row').count(), 4);
  await step(0).locator('.order-grip').focus();
  await page.keyboard.press('Shift+ArrowDown');
  assert.equal(await block.locator('.sr-only').innerText(), 'Back up, 2 of 4');
  await page.keyboard.press('Shift+ArrowUp');

  await field(2).click();
  await page.keyboard.press('End');
  await page.keyboard.type(', then rest');
  const answer = await submitted();
  assert.equal(answer.value[2].text, 'Switch over, then rest');
  assert.deepEqual(answer.removed, []);
  assert.equal(await block.locator('textarea, button').count(), 0);
  assert.deepEqual(errors, []);
});

test('a step is dragged by its grip, and its text can still be selected', { timeout: 60000 }, async (t) => {
  const { page, block, saved } = await openBlock<StepsAnswer>(t, 'steps', `${PLAN}\nallow_add: false`);
  assert.equal(await block.getByRole('button', { name: 'Add a step' }).count(), 0);
  const drag = async (selector: string) => {
    const from = (await block.locator(selector).first().boundingBox())!;
    const to = (await block.locator('.order-row').nth(2).boundingBox())!;
    await page.mouse.move(from.x + 5, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 5, to.y + to.height - 2, { steps: 10 });
    await page.mouse.up();
  };
  await drag('textarea');
  assert.equal(await block.locator('textarea').first().inputValue(), 'Back up');
  await drag('.order-grip');
  assert.deepEqual(
    (await saved()).value.map((step) => step.id),
    ['2', '3', '1'],
  );
});
