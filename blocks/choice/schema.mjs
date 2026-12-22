// Pick one option, or several. `value` is the option's value, or a list of them when `mode: multi`.
import { answerField } from '../../core/answers.mjs';
import { defineBlock, isPick } from '../../core/block.mjs';

const OTHER = 'other';

const isMulti = (block) => block.mode === 'multi';

function allowedValues(block) {
  const values = block.options.map((option) => option.value);
  return block.allow_other ? [...values, OTHER] : values;
}

export default defineBlock({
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

  isValidValue: (block, value) => isPick(value, allowedValues(block), isMulti(block)),

  summarize: (id, answer, summary) => summary.answer(summary.code(id), answer, answer.other_text),
});
