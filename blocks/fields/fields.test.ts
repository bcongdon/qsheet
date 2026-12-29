import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFrom, initialAnswer, openBlock, reviseAnswer } from '../../test/block-page.ts';
import schema, { type FieldsAnswer, type FieldsBlock } from './schema.ts';

const FORM = `id: f
prompt: Details
required: true
fields:
  - { id: size, label: Party size, type: number, unit: people, default: 4 }
  - { id: date, label: Date, type: date, default: 2027-01-15 }
  - { id: name, label: Name }
  - { id: outdoors, label: Outdoors, type: boolean }
  - { id: notes, label: Notes, optional: true }`;

test('a suggestion has to be of the type of its field', () => {
  const withDefault = (type: string, value: string) =>
    blockFrom('fields', `id: f\nprompt: P\nfields: [{id: a, label: A, type: ${type}, default: ${value}}]`);
  for (const [type, value] of [
    ['number', '"4"'],
    ['date', '2027-02-30'],
    ['date', 'Friday'],
    ['boolean', '"yes"'],
    ['text', '4'],
  ])
    assert.throws(() => withDefault(type, value), /Invalid default on field a/, `${type} ${value}`);
  assert.throws(() => withDefault('email', 'a'), /Choose text or number or date or boolean/);
  assert.doesNotThrow(() => withDefault('boolean', 'false'));
});

test('a required form needs every field that is not optional; false and 0 are answers', () => {
  const block = blockFrom<FieldsBlock>('fields', FORM);
  const answer = initialAnswer<FieldsAnswer>('fields', FORM);
  assert.equal(schema.isAnswered(block, answer), false);
  answer.fields.name.value = 'Robin';
  answer.fields.outdoors.value = false;
  answer.fields.size.value = 0;
  assert.equal(schema.isAnswered(block, answer), true);
});

test('submitted values are checked and attributed by the server', () => {
  const block = blockFrom<FieldsBlock>('fields', FORM);
  const answer = initialAnswer<FieldsAnswer>('fields', FORM);
  answer.fields.size.value = 6;
  assert.equal(schema.acceptAnswer(block, answer).fields.size.source, 'user_override');
  // What the user typed counts, but only as text.
  for (const value of [NaN, [6], true]) {
    const wrong = structuredClone(answer);
    Object.assign(wrong.fields.size, { value });
    assert.throws(() => schema.acceptAnswer(block, wrong), /Invalid value for f\/size/);
  }
  const extra = { ...answer, fields: { ...answer.fields, more: answer.fields.size } };
  assert.throws(() => schema.acceptAnswer(block, extra), /Unknown field/);
});

test('a revision flags only the fields it changed', () => {
  const answer = initialAnswer<FieldsAnswer>('fields', FORM);
  Object.assign(answer.fields.name, { value: 'Robin', untouched: false });
  Object.assign(answer.fields.size, { value: 6, untouched: false });
  const after = FORM.replace('label: Name', 'label: Name for the table').replace('default: 4', 'default: 5');
  const { fields } = reviseAnswer('fields', FORM, after, answer);
  assert.equal(fields.name.value, 'Robin');
  assert.equal(fields.name.needs_review, true);
  assert.equal(fields.size.value, 6);
  assert.equal(fields.size.ai_default, 5);
  assert.equal(!!fields.size.needs_review, false);
  const retyped = FORM.replace('type: number, unit: people, default: 4', 'type: date');
  assert.equal(reviseAnswer('fields', FORM, retyped, answer).fields.size.value, null);
});

test('filling in, confirming with Enter, clearing and reset', { timeout: 60000 }, async (t) => {
  const { page, block, saved, submitted, errors } = await openBlock<FieldsAnswer>(t, 'fields', FORM);
  const boxes = () =>
    block.locator('.field-control').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().top));
  const before = await boxes();
  // The missing one is where the page takes you.
  await page.keyboard.press('Meta+Enter');
  await page.locator('.validation-banner').waitFor();

  await block.getByLabel('Party size').press('Enter');
  assert.equal(await block.getByLabel('Date').evaluate((node) => node === document.activeElement), true);
  await block.getByLabel('Name').fill('Robin');
  await block.getByRole('radio', { name: 'No' }).click();
  const top = before[0] - (await boxes())[0];
  assert.deepEqual(
    (await boxes()).map((y) => y + top),
    before,
  );
  let { fields } = await saved();
  assert.deepEqual([fields.size.value, fields.size.source, fields.size.untouched], [4, 'ai_default', false]);
  assert.deepEqual([fields.date.value, fields.date.untouched], ['2027-01-15', true]);
  assert.deepEqual([fields.outdoors.value, fields.name.value], [false, 'Robin']);

  await block.getByLabel('Name').fill('');
  await block.getByRole('radio', { name: 'No' }).click();
  ({ fields } = await saved());
  assert.deepEqual([fields.outdoors.value, fields.outdoors.untouched], [null, true]);
  assert.deepEqual([fields.name.value, fields.name.untouched], [null, true]);

  await block.getByLabel('Party size').fill('6–8');
  assert.equal((await saved()).fields.size.value, '6–8');
  await block.getByLabel('Party size').fill('1,200');
  assert.equal((await saved()).fields.size.value, 1200);
  await block.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await block.getByLabel('Party size').inputValue(), '4');
  await block.getByLabel('Name').fill('Sam');
  await block.getByRole('radio', { name: 'Yes' }).click();
  await block.getByRole('button', { name: 'Keep the suggestions' }).click();
  fields = (await submitted()).fields;
  assert.equal(fields.date.untouched, false);
  assert.deepEqual([fields.outdoors.value, fields.name.value, fields.notes.value], [true, 'Sam', null]);
  assert.equal(await block.locator('input:enabled, button:enabled').count(), 0);
  assert.deepEqual(errors, []);
});

test('answers from another tab wait until the user is done with a field', { timeout: 60000 }, async (t) => {
  const { page, context, block, saved } = await openBlock<FieldsAnswer>(t, 'fields', FORM);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel('Name').fill('Robin');
  await other.waitForTimeout(500);
  await page.bringToFront();
  const size = block.getByLabel('Party size');
  await size.fill('12');
  await page.waitForTimeout(700);
  await page.keyboard.type('50');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const { fields } = await saved();
  assert.deepEqual([fields.size.value, fields.name.value], [1250, 'Robin']);
});
