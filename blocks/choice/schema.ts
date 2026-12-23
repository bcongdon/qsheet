// Pick one option, or several. `value` is the option's value, or a list of them when `mode: multi`.
import { answerField, type Picked } from '../../core/answers.ts';
import { carryValue, defineBlock, isPick, type ValueAnswer } from '../../core/block.ts';
import type { Block } from '../../core/types.ts';

export interface ChoiceOption {
  value: string;
  label: string;
  description?: string;
}

export interface ChoiceBlock extends Block {
  prompt: string;
  options: ChoiceOption[];
  mode?: 'single' | 'multi';
  layout?: 'list' | 'chips';
  default?: Picked;
  /** Adds an "Other" option with a text field. */
  allow_other?: boolean;
  other_placeholder?: string;
}

export interface ChoiceAnswer extends ValueAnswer<Picked> {
  /** What the user typed beside "Other". */
  other_text?: string;
}

const OTHER = 'other';

const isMulti = (block: ChoiceBlock) => block.mode === 'multi';

function allowedValues(block: ChoiceBlock) {
  const values = block.options.map((option) => option.value);
  return block.allow_other ? [...values, OTHER] : values;
}

const isValidValue = (block: ChoiceBlock, value: unknown) =>
  isPick(value, allowedValues(block), isMulti(block));

export default defineBlock<ChoiceBlock, ChoiceAnswer>({
  type: 'choice',

  example: `id: rollout
prompt: How should we roll this out?
options:
  - { value: canary, label: Canary first }
  - { value: all, label: Everyone at once }
default: canary`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'options');
    check.uniqueIds(block.options, 'value', 'option');
    for (const option of block.options) check.text(option, 'label');
    check.oneOf(block, 'mode', ['single', 'multi']);
    check.oneOf(block, 'layout', ['list', 'chips']);
    check.defaultWithin(block, allowedValues(block), isMulti(block));
    block.required ??= !isMulti(block);
  },

  initialAnswer: (block) => answerField(block.default ?? (isMulti(block) ? [] : null), block.default),

  isValidValue,

  carryAnswer(revised) {
    const carried = carryValue(revised, isValidValue);
    // The user's own words stay even when the pick beside them doesn't.
    const { other_text: otherText } = revised.answer;
    return otherText ? { ...carried, other_text: otherText } : carried;
  },

  summarize: (id, answer, summary) => summary.answer(summary.code(id), answer, answer.other_text),
});
