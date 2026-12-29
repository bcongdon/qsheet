// The note a user can add to any question.
import test from 'node:test';
import assert from 'node:assert/strict';
import { schemas } from '../blocks/schemas.ts';
import { parseDocument } from '../cli/dsl-parser.ts';
import { reviseDraft } from '../cli/revisions.ts';
import { acceptSubmission } from '../cli/submission.ts';
import { initialBlocks } from '../core/form.ts';
import type { Answer, Canvas } from '../core/types.ts';
import { answerAs } from './answer-as.ts';
import { openBlock, pageWith, summaryOf } from './block-page.ts';
import { browserFixture } from './browser-helper.ts';

const CHOICE = `id: venue
prompt: Where should we meet?
options:
  - { value: park, label: The park }
  - { value: cafe, label: The cafe }`;
const PLAN = `id: plan
prompt: The plan
steps:
  - { id: a, text: Buy bread }
  - { id: b, text: Make lunch }`;
const EVERY_TYPE = Object.values(schemas)
  .filter((schema) => schema.type !== 'gallery') // it has its own overall note
  .map((schema) => pageWith(schema.type, schema.example.replace(/^id: .*/, `id: a-${schema.type}`)))
  .join('\n');

const revise = (before: string, after: string, blocks: Record<string, Answer>) =>
  reviseDraft({
    oldDocument: parseDocument(before),
    document: parseDocument(after),
    saved: { blocks },
    revision: 2,
  }).draft;

test('every type of question takes a note', { timeout: 90000 }, async (t) => {
  const { page, store, c, errors } = await browserFixture(t, { source: EVERY_TYPE });
  page.setDefaultTimeout(8000);
  const noted = c.document.blocks;
  assert.equal(await page.locator('.question-note').count(), noted.length);
  const tops = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.sheet > *')].map((n) => (n as HTMLElement).offsetTop),
    );
  for (const { id, type } of noted) {
    const note = page.locator(`[data-block-id="${id}"] .question-note`);
    const before = await tops();
    await note.locator('.note-add').click();
    assert.deepEqual(await tops(), before, `opening the note on a ${type} moved something`);
    await page.keyboard.type(`Why ${type}?`);
    await page.keyboard.press('Meta+Enter'); // finishes the note; it doesn't submit
    assert.deepEqual(await tops(), before);
  }
  assert.equal(await page.locator('.readonly-banner').count(), 0);
  await page.reload();
  await page.locator('.question-note').first().waitFor();
  assert.match((await page.locator('.footer-status').textContent())!, new RegExp(`${noted.length} notes`));
  await page.keyboard.press('Meta+Enter');
  const anyway = page.getByRole('button', { name: 'Submit anyway' });
  await page.locator('.readonly-banner').or(anyway).first().waitFor();
  if (await anyway.isVisible()) await anyway.click();
  await page.locator('.readonly-banner').waitFor();
  const submission = store.get(c.meta.id).submission!;
  for (const { id, type } of noted) assert.equal(answerAs<Answer>(submission, id).note, `Why ${type}?`);
  assert.equal(submission.summary_stats.question_notes, noted.length);
  assert.equal(await page.locator('.question-note textarea:disabled').count(), noted.length);
  assert.deepEqual(errors, []);
});

test('a note does not answer a required question', { timeout: 60000 }, async (t) => {
  const { page, block, saved } = await openBlock(t, 'choice', CHOICE);
  await block.getByRole('radio', { name: 'The park' }).focus();
  await page.keyboard.press('m');
  await page.keyboard.type('What is the difference?');
  await page.keyboard.press('Enter');
  assert.equal((await saved()).note, 'What is the difference?');
  await page.keyboard.press('Meta+Enter');
  await page.locator('.validation-banner').waitFor();
  assert.equal(await block.evaluate((node) => node.classList.contains('missing-field')), true);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), 'The park');
});

test(
  'an emptied note is gone, and an empty one shows nothing once submitted',
  { timeout: 60000 },
  async (t) => {
    const { page, block, saved, submitted } = await openBlock(t, 'choice', CHOICE + '\ndefault: park');
    await block.getByRole('button', { name: 'Add note' }).click();
    await page.keyboard.type('Hm');
    assert.equal((await saved()).note, 'Hm');
    await block.locator('.question-note textarea').fill('');
    await page.keyboard.press('Enter');
    assert.equal('note' in (await saved()), false);
    await block.getByRole('button', { name: 'Add note' }).waitFor();
    assert.equal('note' in (await submitted()), false);
    assert.equal(await page.locator('.question-note').count(), 0);
  },
);

test("a question's own Reset keeps the note, and the page's clears it", { timeout: 60000 }, async (t) => {
  const { page, block, saved } = await openBlock(t, 'steps', PLAN);
  await block.getByRole('button', { name: 'Add note' }).click();
  await page.keyboard.type('Add a drink');
  await block.getByRole('button', { name: 'Reset' }).click();
  assert.equal((await saved()).note, 'Add a drink');
  await page.locator('.sticky-footer').getByRole('button', { name: 'Reset' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Reset', exact: true }).click();
  assert.equal('note' in (await saved()), false);
});

test('a note in one tab and an answer in another are both kept', { timeout: 60000 }, async (t) => {
  const { page, context, block, saved } = await openBlock(t, 'choice', CHOICE);
  const other = await context.newPage();
  await other.goto(page.url());
  await block.getByRole('button', { name: 'Add note' }).click();
  await page.keyboard.type('Is it far?');
  await saved();
  await other.getByRole('radio', { name: 'The cafe' }).click();
  await other.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>('.question-note textarea')?.value === 'Is it far?',
  );
  await page.keyboard.press('Enter');
  const answer = (await saved()) as Answer & { value: string };
  assert.deepEqual([answer.note, answer.value], ['Is it far?', 'cafe']);
});

test('a note stays through a revision, whatever happens to the question', () => {
  const page = pageWith('choice', CHOICE);
  const fresh = initialBlocks(parseDocument(page));
  const untouched = { venue: { ...fresh.venue, note: 'Is it far?' } };
  const changes = {
    'the same question': page,
    'another prompt': page.replace('meet', 'eat'),
    'another type': pageWith('draft', 'id: venue\nlabel: Where should we meet?'),
  };
  for (const [change, after] of Object.entries(changes))
    assert.equal(revise(page, after, untouched).blocks!.venue.note, 'Is it far?', change);
  const gone = revise(page, page.replace('id: venue', 'id: place'), untouched).blocks!;
  assert.equal('note' in gone.place, false);
});

test('the server checks the note, and the agent reads it beside the answers', () => {
  const document = parseDocument(pageWith('choice', CHOICE + '\ndefault: park'));
  const canvas = { meta: { id: 'g_test', currentRev: 1 }, document } as unknown as Canvas;
  const submit = (note: unknown) =>
    acceptSubmission(
      canvas,
      { blocks: { venue: { ...initialBlocks(document).venue, note } as Answer } },
      '2026-01-02T03:04:05.678Z',
    ).blocks.venue;
  assert.throws(() => submit(['no']), /Invalid note on venue/);
  assert.equal('note' in submit(''), false);
  const summary = summaryOf('venue', submit('Is it "far"?'));
  assert.match(summary, /### Overrides & User Input\n- Note on `venue`: "Is it \\"far\\"\?"\n/);
  assert.match(summary, /### Unchanged AI Defaults\n- `venue`: `park` \(untouched\)/);
});
