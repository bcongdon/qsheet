// A block's tests live beside it. Rules need no browser; the view gets one page, written here.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChoiceAnswer, ChoiceBlock } from './schema.ts';
import { answerAs } from '../../test/answer-as.ts';
import { parseDocument } from '../../cli/dsl-parser.ts';
import { browserFixture } from '../../test/browser-helper.ts';

const page = (fields = '') => `---
title: Lunch
---
\`\`\`qsheet:choice
id: lunch
prompt: Where to?
options:
  - { value: soup, label: Soup place }
  - { value: noodles, label: Noodle bar }
${fields}\`\`\`
`;

test('a suggestion has to be one of the options', () => {
  assert.throws(() => parseDocument(page('default: pizza\n')), /Line 10: .*default/);
  assert.equal((parseDocument(page('default: soup\n')).blocks[0] as ChoiceBlock).default, 'soup');
  assert.equal(
    (parseDocument(page('default: other\nallow_other: true\n')).blocks[0] as ChoiceBlock).default,
    'other',
  );
});

test('picking changes the answer, and picking it again clears it', { timeout: 60000 }, async (t) => {
  const { page: browser, store, c, errors } = await browserFixture(t, { source: page('default: soup\n') });
  const option = (name: string) => browser.getByRole('radio', { name });
  const saved = async () => {
    await browser.getByText(/^Saved/).waitFor();
    return answerAs<ChoiceAnswer>({ blocks: store.get(c.meta.id).draft!.blocks! }, 'lunch');
  };
  assert.equal(await option('Soup place').getAttribute('aria-checked'), 'true');

  await option('Noodle bar').click();
  assert.equal(await option('Soup place').getAttribute('aria-checked'), 'false');
  const { value, source, ai_default } = await saved();
  assert.deepEqual(
    { value, source, ai_default },
    { value: 'noodles', source: 'user_override', ai_default: 'soup' },
  );

  await option('Noodle bar').click();
  assert.equal((await saved()).value, null);
  assert.deepEqual(errors, []);
});
