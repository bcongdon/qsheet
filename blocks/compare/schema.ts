// Pick between pieces of text, and edit the one you pick. `value` is the option and `text` what it says, with the
// user's edits.
import { answerField } from '../../core/answers.ts';
import { acceptValue, carryValue, defineBlock, isPick } from '../../core/block.ts';
import type { ValueAnswer } from '../../core/block.ts';
import type { Block } from '../../core/types.ts';

export interface CompareOption {
  value: string;
  label: string;
  text: string;
  description?: string;
}

export interface CompareBlock extends Block {
  prompt: string;
  options: CompareOption[];
  default?: string;
  format?: 'plain' | 'markdown';
  allow_edit?: boolean;
}

export interface CompareAnswer extends ValueAnswer<string | null> {
  /** The text of the picked option as it now reads. */
  text: string | null;
  /** The user's version of each option they changed. */
  edits: Record<string, string>;
}

const isValidValue = (block: CompareBlock, value: unknown) =>
  isPick(
    value,
    block.options.map((option) => option.value),
    false,
  );

/** What an option says: the user's version if there is one. */
export function currentText(block: CompareBlock, edits: Record<string, string>, value: string | null) {
  const option = block.options.find((candidate) => candidate.value === value);
  return option ? (edits[option.value] ?? option.text) : null;
}

/** The edits that are about an option of this block and differ from what it said already. */
function realEdits(block: CompareBlock, edits: Record<string, unknown> | undefined) {
  const entries = block.options.flatMap(({ value, text }) => {
    const edited = edits?.[value];
    return typeof edited === 'string' && edited !== text ? [[value, edited] as const] : [];
  });
  return Object.fromEntries(entries);
}

export default defineBlock<CompareBlock, CompareAnswer>({
  type: 'compare',

  example: `id: reply
prompt: Which reply should I send?
default: short
options:
  - { value: short, label: Short, text: "This is fixed in 2.4, out on Tuesday." }
  - { value: long, label: Detailed, text: "Two saves at once could overwrite each other. 2.4 puts them in a queue." }`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'options');
    check.uniqueIds(block.options, 'value', 'option');
    for (const option of block.options) {
      check.text(option, 'label');
      check.text(option, 'text');
      option.text = option.text.trimEnd();
      if (option.description !== undefined) check.text(option, 'description');
    }
    check.oneOf(block, 'format', ['plain', 'markdown']);
    check.defaultWithin(
      block,
      block.options.map((option) => option.value),
      false,
    );
  },

  initialAnswer: (block) => ({
    ...answerField<string | null>(block.default ?? null, block.default),
    text: currentText(block, {}, block.default ?? null),
    edits: {},
  }),

  isValidValue,

  acceptAnswer(block, answer) {
    const accepted = acceptValue(block, answer, isValidValue);
    const edits = realEdits(block, answer.edits);
    return { ...accepted, edits, text: currentText(block, edits, accepted.value) };
  },

  carryAnswer(revised) {
    const { block, answer } = revised;
    const carried = carryValue(revised, isValidValue);
    const edits = realEdits(block, answer.edits);
    return { ...carried, edits, text: currentText(block, edits, carried.value) };
  },

  summarize(id, answer, summary) {
    const { value, edits } = answer;
    const edited = value === null ? undefined : edits[value];
    // An edited suggestion is no longer what the agent suggested, so it is listed with the changes.
    if (edited === undefined) summary.answer(summary.code(id), answer);
    else summary.answer(summary.code(id), { value, source: 'user_input', untouched: false });
    for (const [option, text] of Object.entries(edits))
      summary.note(
        `Edited ${summary.code(option)}${option === value ? '' : ', not picked'}`,
        text || '(they deleted all of it)',
      );
  },
});
