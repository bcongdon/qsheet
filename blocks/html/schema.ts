// The author's own widget, in a sandboxed frame. `value` is whatever JSON it passes to qsheet.setValue().
import { answerField } from '../../core/answers.ts';
import { acceptValue, defineBlock, fitsAnswerLimit, isAnyJSON, type ValueAnswer } from '../../core/block.ts';
import { badRequest } from '../../core/errors.ts';
import type { Block, JSONValue } from '../../core/types.ts';

export interface HtmlBlock extends Block {
  label?: string;
  /** The widget's starting value. */
  default?: JSONValue;
  /** The author's HTML. Taken from `default` when it is a string and there is no body. */
  body?: string;
  /** The frame's starting height in pixels. */
  height?: number;
}

export interface HtmlAnswer extends ValueAnswer<JSONValue> {
  /** What the widget passed to qsheet.setValue() as its second argument. */
  meta?: JSONValue;
}

export default defineBlock<HtmlBlock, HtmlAnswer>({
  type: 'html',

  example: `id: threshold
default: 50
---
<input type="range" oninput="qsheet.setValue(Number(this.value))">`,

  rawBody: 'body',

  validate(block, check) {
    if (block.body === undefined) block.body = typeof block.default === 'string' ? block.default : '';
    if (typeof block.body !== 'string')
      check.fail('body', 'Invalid HTML body.', 'Put raw HTML below a --- separator.');
    if (block.height !== undefined && (!Number.isFinite(block.height) || block.height < 1))
      check.fail('height', 'Invalid iframe height.', 'Use a positive number.');
  },

  initialAnswer: (block) => answerField(block.default ?? null, block.default),

  acceptAnswer(block, answer) {
    const accepted = acceptValue(block, answer, isAnyJSON);
    // The widget can also send `meta`, so limit the whole answer and not only its value.
    if (!fitsAnswerLimit(accepted)) throw badRequest('HTML payload exceeds 64 KB');
    return accepted;
  },
});
