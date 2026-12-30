// What the Markdown summary says about a question with several answers: which the user clicked, and which were only
// suggested. An agent that can't tell them apart acts on its own suggestion as if the user had chosen it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { schemas } from '../blocks/schemas.ts';
import { toggleMulti, type Picked } from '../core/answers.ts';
import type { ActionRowsAnswer } from '../core/action-rows.ts';
import type { Answer, AnswerField } from '../core/types.ts';
import { blockFrom, initialAnswer, openBlock, reviseAnswer, summaryOf } from './block-page.ts';

const suggest = (values: string[] | undefined) => (values ? `default: [${values}]` : '');

interface Kind {
  body(suggested: string[] | undefined): string;
  /** The field the picks are in. */
  field(answer: Answer): AnswerField<Picked>;
  label: string;
}

const KINDS: Record<string, Kind> = {
  choice: {
    body: (suggested) => `id: snacks
prompt: Which snacks?
mode: multi
${suggest(suggested)}
options:
  - { value: figs, label: Figs }
  - { value: nuts, label: Nuts }
  - { value: rice, label: Rice cakes }`,
    field: (answer) => answer as Answer & AnswerField<Picked>,
    label: '`snacks`',
  },
  gallery: {
    body: (suggested) => `id: posters
mode: multi
${suggest(suggested)}
variants:
  - { id: figs, label: Figs, src: figs.png }
  - { id: nuts, label: Nuts, src: nuts.png }
  - { id: rice, label: Rice, src: rice.png }`,
    field: (answer) => answer as Answer & AnswerField<Picked>,
    label: '`posters`',
  },
  triage: {
    body: (suggested) => `id: orders
selection: multi
actions: [figs, nuts, rice]
rows:
  - id: monday
    cells: { day: Monday }
    ${suggest(suggested)}`,
    field: (answer) => (answer as ActionRowsAnswer).rows.monday.action,
    label: '`orders` / `monday`',
  },
};

/** The line for the answer, and the heading it is under. */
function lineFor(kind: Kind, id: string, answer: Answer) {
  let heading = '';
  for (const line of summaryOf(id, answer).split('\n')) {
    if (line.startsWith('### ')) heading = line.slice(4);
    if (line.startsWith(`- ${kind.label}: `)) return { heading, text: line.slice(kind.label.length + 4) };
  }
  throw new Error('The answer has no line');
}

const CHANGED = 'Overrides & User Input';
const DEFAULTS = 'Unchanged AI Defaults';

const CASES: { name: string; suggested?: string[]; clicks: string[]; heading: string; text: string }[] = [
  {
    name: 'added one and left the suggestions alone',
    suggested: ['figs', 'nuts'],
    clicks: ['rice'],
    heading: CHANGED,
    text: '`["figs","nuts","rice"]` — user clicked: `["rice"]`; only suggested, not clicked: `["figs","nuts"]`',
  },
  {
    name: 'clicked one of two suggestions',
    suggested: ['figs', 'nuts'],
    clicks: ['nuts'],
    heading: CHANGED,
    text: '`["figs","nuts"]` — user clicked: `["nuts"]`; only suggested, not clicked: `["figs"]`',
  },
  {
    name: 'clicked every suggestion',
    suggested: ['figs', 'nuts'],
    clicks: ['nuts', 'figs'],
    heading: DEFAULTS,
    text: '`["figs","nuts"]` (confirmed)',
  },
  {
    name: 'clicked every suggestion and added one',
    suggested: ['figs', 'nuts'],
    clicks: ['nuts', 'figs', 'rice'],
    heading: CHANGED,
    text: '`["figs","nuts","rice"]` — user clicked: `["figs","nuts","rice"]`',
  },
  {
    name: 'removed a suggestion', // the first click confirms it, the second clears it
    suggested: ['figs', 'nuts'],
    clicks: ['figs', 'figs'],
    heading: CHANGED,
    text: '`["nuts"]` — user removed: `["figs"]`; only suggested, not clicked: `["nuts"]`',
  },
  {
    name: 'removed every suggestion',
    suggested: ['figs', 'nuts'],
    clicks: ['figs', 'figs', 'nuts', 'nuts'],
    heading: CHANGED,
    text: '`[]` — user removed: `["figs","nuts"]`',
  },
  {
    name: 'removed a suggestion and put it back, which changes the order',
    suggested: ['figs', 'nuts'],
    clicks: ['figs', 'figs', 'figs', 'nuts'],
    heading: DEFAULTS,
    text: '`["nuts","figs"]` (confirmed)',
  },
  {
    name: 'picked one more and changed their mind',
    suggested: ['figs', 'nuts'],
    clicks: ['rice', 'rice'],
    heading: DEFAULTS,
    text: '`["figs","nuts"]` — only suggested, not clicked: `["figs","nuts"]`',
  },
  {
    name: 'touched nothing',
    suggested: ['figs', 'nuts'],
    clicks: [],
    heading: DEFAULTS,
    text: '`["figs","nuts"]` (untouched)',
  },
  {
    name: 'answered where nothing was suggested',
    clicks: ['rice', 'figs'],
    heading: CHANGED,
    text: '`["rice","figs"]`',
  },
];

for (const [type, kind] of Object.entries(KINDS)) {
  /** The answer after `clicks`, as the server stores it. */
  function answerAfter(suggested: string[] | undefined, clicks: string[]) {
    const block = blockFrom(type, kind.body(suggested));
    const answer = initialAnswer(type, kind.body(suggested));
    for (const value of clicks) toggleMulti(kind.field(answer), value, suggested);
    return { id: block.id, answer: schemas[type].acceptAnswer(block, answer) };
  }

  for (const { name, suggested, clicks, heading, text } of CASES)
    test(`${type}: the user ${name}`, () => {
      const { id, answer } = answerAfter(suggested, clicks);
      assert.deepEqual(lineFor(kind, id, answer), { heading, text });
    });

  test(`${type}: a new suggestion isn't something the user removed`, () => {
    const { id, answer } = answerAfter(['figs', 'nuts'], ['nuts']);
    const revised = (suggested: string[] | undefined) =>
      lineFor(
        kind,
        id,
        reviseAnswer(type, kind.body(['figs', 'nuts']), kind.body(suggested), structuredClone(answer)),
      );
    assert.deepEqual(revised(['rice']), {
      heading: CHANGED,
      text: '`["figs","nuts"]` — user clicked: `["nuts"]`; suggested, but not in the answer: `["rice"]`; only suggested, not clicked: `["figs"]`',
    });
    // The agent no longer suggests anything, but the user still never clicked figs.
    assert.deepEqual(revised(undefined), {
      heading: CHANGED,
      text: '`["figs","nuts"]` — user clicked: `["nuts"]`; only suggested, not clicked: `["figs"]`',
    });
  });
}

test('a note stays on the line, and moves it to the changes', () => {
  const answer = initialAnswer('triage', KINDS.triage.body(['figs', 'nuts'])) as ActionRowsAnswer;
  const { action, note } = answer.rows.monday;
  for (const value of ['figs', 'nuts']) toggleMulti(action, value, ['figs', 'nuts']);
  Object.assign(note, { value: 'Before noon', untouched: false });
  assert.deepEqual(lineFor(KINDS.triage, 'orders', answer), {
    heading: CHANGED,
    text: '`["figs","nuts"]` (confirmed) — Note: "Before noon"',
  });
});

test('clicks on a page reach the summary', { timeout: 60000 }, async (t) => {
  const { block, submitted, errors } = await openBlock(t, 'choice', KINDS.choice.body(['figs', 'nuts']));
  await block.getByText('Nuts').click();
  assert.deepEqual(lineFor(KINDS.choice, 'snacks', await submitted()), {
    heading: CHANGED,
    text: '`["figs","nuts"]` — user clicked: `["nuts"]`; only suggested, not clicked: `["figs"]`',
  });
  assert.deepEqual(errors, []);
});
