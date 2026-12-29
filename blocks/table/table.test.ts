import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeChanges } from '../../core/merge.ts';
import { blockFrom, initialAnswer, openBlock, reviseAnswer, summaryOf } from '../../test/block-page.ts';
import schema, { cellText, readCell, type TableAnswer, type TableBlock } from './schema.ts';

const RECEIPTS = `id: t
prompt: Receipts
columns:
  - { key: shop, label: Shop }
  - { key: total, label: Total, type: number, decimals: 2 }
rows:
  - { id: r1, cells: { shop: Hardware, total: 38.2 } }
  - { id: r2, cells: { shop: Cafe, total: 71.5 }, unsure: [total] }
  - { id: r3, cells: { shop: Printer } }`;
const block = blockFrom<TableBlock>('table', RECEIPTS);

test('cells and unsure columns have to exist', () => {
  assert.throws(
    () => blockFrom('table', RECEIPTS.replace('unsure: [total]', 'unsure: [tax]')),
    /Use shop, total/,
  );
  assert.throws(
    () => blockFrom('table', RECEIPTS.replace('{ shop: Printer }', '{ tax: 1 }')),
    /without a column/,
  );
  assert.throws(
    () => blockFrom('table', RECEIPTS.replace('decimals: 2', 'decimals: two')),
    /Invalid decimals/,
  );
});

test('what is typed keeps the type of the value it replaces', () => {
  const text = { key: 'a', label: 'A' };
  const number = { key: 'b', label: 'B', type: 'number', decimals: 2 } as const;
  assert.equal(readCell('38.20', number, 38.2), 38.2);
  assert.equal(readCell('1,204.5', number, 38.2), 1204.5);
  assert.equal(readCell('about 5', number, 38.2), 'about 5');
  assert.equal(readCell('7', number, null), 7);
  // A decimal comma, a European number and code aren't read as something they are not.
  for (const typed of ['77,50', '1.234,56', '0x10', '1e3', '12345678901234567890'])
    assert.equal(readCell(typed, number, 71.5), typed);
  assert.equal(readCell(' ', number, 38.2), null);
  assert.equal(readCell('007', text, 'x'), '007');
  assert.equal(readCell('8', text, 7), 8);
  assert.equal(readCell('false', text, true), false);
  assert.deepEqual(
    [cellText(12, number), cellText(38.205, number), cellText(null, number)],
    ['12.00', '38.205', ''],
  );
});

test('the server works out the corrections and what is still unsure', () => {
  const answer = initialAnswer<TableAnswer>('table', RECEIPTS);
  assert.deepEqual(answer.unchecked, [{ row: 'r2', column: 'total' }]);
  answer.value.r1.shop = 'Corner Hardware';
  answer.changes = [];
  const accepted = schema.acceptAnswer(block, { ...answer, checked: { 'r2/total': true, 'r1/shop': true } });
  assert.deepEqual(accepted.changes, [
    { row: 'r1', column: 'shop', from: 'Hardware', to: 'Corner Hardware' },
  ]);
  assert.deepEqual([accepted.checked, accepted.unchecked], [{ 'r2/total': true }, []]);
  for (const value of [{}, { ...answer.value, r4: {} }, { ...answer.value, r1: { shop: 'x', total: [1] } }])
    assert.throws(() => schema.acceptAnswer(block, { ...answer, value } as TableAnswer), /Invalid table/);
  const text = summaryOf('t', answerWith({ r1: { shop: 'Corner Hardware', total: 38.2 } }));
  assert.match(text, /`t` \/ `r1` \/ `shop`: `Corner Hardware` \(overrode AI default `Hardware`\)/);
  assert.match(text, /`t` \/ `r2` \/ `total`, which you were unsure of: `71.5` \(untouched\)/);
});

function answerWith(rows: TableAnswer['value'], checked: TableAnswer['checked'] = {}): TableAnswer {
  const answer = initialAnswer<TableAnswer>('table', RECEIPTS);
  const value = { ...answer.value, ...rows };
  return schema.acceptAnswer(block, { ...answer, value, checked, untouched: false });
}

test('a table too large to send back is refused when it is published', () => {
  const rows = Array.from(
    { length: 600 },
    (_, i) => `  - { id: r${i}, cells: { shop: "${'x'.repeat(1000)}" } }`,
  );
  const large = RECEIPTS.replace(/rows:[^]*/, `rows:\n${rows.join('\n')}`);
  assert.throws(() => blockFrom('table', large), /too large/);
  // One over the usual limit for an answer is fine.
  const medium = blockFrom<TableBlock>(
    'table',
    RECEIPTS.replace(/rows:[^]*/, `rows:\n${rows.slice(0, 100).join('\n')}`),
  );
  assert.doesNotThrow(() => schema.acceptAnswer(medium, { type: 'table', ...schema.initialAnswer(medium) }));
});

test('two tabs can each check a cell', () => {
  const answer = initialAnswer<TableAnswer>('table', RECEIPTS);
  const mine: TableAnswer = { ...answer, checked: { 'r1/shop': true } };
  const theirs: TableAnswer = { ...answer, checked: { 'r2/total': true } };
  assert.deepEqual(mergeChanges(answer, mine, theirs).checked, { 'r1/shop': true, 'r2/total': true });
});

test('a revision keeps corrections and takes the new values everywhere else', () => {
  const answer = answerWith({ r1: { shop: 'Corner Hardware', total: 38.2 } }, { 'r2/total': true });
  const after = RECEIPTS.replace('total: 38.2 ', 'total: 40 ').replace(
    '  - { id: r3, cells: { shop: Printer } }',
    '',
  );
  const carried = reviseAnswer('table', RECEIPTS, after, answer);
  assert.deepEqual(carried.value, {
    r1: { shop: 'Corner Hardware', total: 40 },
    r2: { shop: 'Cafe', total: 71.5 },
  });
  assert.deepEqual([carried.checked, carried.needs_review], [{ 'r2/total': true }, true]);
  // A value the user said was right, and which then changed, is unsure again.
  const reread = reviseAnswer('table', RECEIPTS, RECEIPTS.replace('71.5', '77.5'), answer);
  assert.deepEqual([reread.value.r2.total, reread.checked, reread.unchecked.length], [77.5, {}, 1]);
});

test('correcting and confirming cells without moving the columns', { timeout: 60000 }, async (t) => {
  const { page, block: table, saved, submitted, errors } = await openBlock<TableAnswer>(t, 'table', RECEIPTS);
  const cell = (name: string) => table.getByRole('textbox', { name });
  const columns = () =>
    table.locator('th').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().left));
  const before = await columns();
  assert.equal(await cell('Total, row 1').inputValue(), '38.20');
  await cell('Shop, row 1').fill(
    'Corner Hardware and Garden Supplies, the one behind the station, on the left',
  );
  assert.deepEqual(await columns(), before);
  await cell('Total, row 2, not sure').press('Enter');
  assert.equal(await cell('Total, row 3').evaluate((node) => node === document.activeElement), true);
  await page.keyboard.type('12.5');
  const answer = await saved();
  assert.deepEqual(answer.checked, { 'r2/total': true });
  assert.deepEqual([answer.value.r3.total, answer.unchecked], [12.5, []]);
  assert.equal(await table.locator('.is-unsure').count(), 0);

  await table.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await cell('Shop, row 1').inputValue(), 'Hardware');
  assert.equal(await table.locator('.is-unsure').count(), 1);
  assert.equal((await saved()).untouched, true);
  await table.getByRole('button', { name: 'Keep these values' }).click();
  await cell('Shop, row 3').fill('Print shop\nNorth');
  const final = await submitted();
  assert.deepEqual(final.changes, [{ row: 'r3', column: 'shop', from: 'Printer', to: 'Print shop North' }]);
  assert.deepEqual([final.unchecked, final.source], [[], 'user_override']);
  assert.equal(await table.locator('textarea, button').count(), 0);
  assert.deepEqual(errors, []);
});
