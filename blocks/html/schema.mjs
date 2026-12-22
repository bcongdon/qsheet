// The author's own widget, in a sandboxed frame. `value` is whatever JSON it passes to qsheet.setValue().
import { answerField } from '../../core/answers.mjs';
import { acceptValue, defineBlock, fitsAnswerLimit, isAnyJSON } from '../../core/block.mjs';
import { badRequest } from '../../core/errors.mjs';

export default defineBlock({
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
