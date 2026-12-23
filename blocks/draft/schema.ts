// Text the user can edit. `value` is the whole text and `edited` whether it differs from the suggestion.
import { answerField, equal } from '../../core/answers.ts';
import { acceptValue, defineBlock, type ValueAnswer } from '../../core/block.ts';
import type { Block } from '../../core/types.ts';

export interface DraftBlock extends Block {
  label: string;
  /** The agent's text. */
  default?: string;
  format?: 'plain' | 'markdown';
  preview?: 'none' | 'tabs' | 'split';
  /** How many lines tall the editor starts. */
  rows?: number;
  placeholder?: string;
  copy_button?: boolean;
}

export interface DraftAnswer extends ValueAnswer<string> {
  edited: boolean;
}

const isValidValue = (_block: DraftBlock, value: unknown) =>
  value === null || value === undefined || typeof value === 'string';

export default defineBlock<DraftBlock, DraftAnswer>({
  type: 'draft',

  example: `id: reply
label: Reply to the reporter
---
Thanks for the report. A fix ships on Tuesday.`,

  rawBody: 'default',

  validate(block, check) {
    check.text(block, 'label');
    if (block.default !== undefined && typeof block.default !== 'string')
      check.fail('default', 'Invalid draft default.', 'Use default: | followed by indented text.');
    check.oneOf(block, 'format', ['plain', 'markdown']);
    check.oneOf(block, 'preview', ['none', 'tabs', 'split']);
  },

  initialAnswer: (block) => ({ ...answerField(block.default ?? '', block.default), edited: false }),

  isValidValue,

  acceptAnswer(block, answer) {
    const accepted = acceptValue(block, answer, isValidValue);
    return { ...accepted, edited: !equal(accepted.value, block.default ?? '') };
  },
});
