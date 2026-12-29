// Put a short list in order of priority. `value` lists every item's ID, most important first.
import { answerField } from '../../core/answers.ts';
import { carryField, defineBlock, isPick, type ValueAnswer } from '../../core/block.ts';
import { insertMissing } from '../../core/order.ts';
import type { Block } from '../../core/types.ts';

export interface RankItem {
  id: string;
  label: string;
  description?: string;
}

export interface RankBlock extends Block {
  prompt: string;
  items: RankItem[];
  /** The suggested order. Names every item. */
  default?: string[];
}

export type RankAnswer = ValueAnswer<string[] | null>;

const itemIds = (block: RankBlock) => block.items.map((item) => item.id);

/** Unanswered, or every item exactly once. */
const isValidValue = (block: RankBlock, value: unknown) =>
  value === null ||
  value === undefined ||
  (Array.isArray(value) && isPick(value, itemIds(block), true) && value.length === block.items.length);

export default defineBlock<RankBlock, RankAnswer>({
  type: 'rank',

  example: `id: priorities
prompt: What should we fix first?
items:
  - { id: login, label: Login timeouts }
  - { id: search, label: Slow search }
  - { id: export, label: Broken CSV export }
default: [search, login, export]`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'items');
    check.uniqueIds(block.items, 'id', 'item');
    for (const item of block.items) check.text(item, 'label');
    if (block.default !== undefined && (block.default === null || !isValidValue(block, block.default)))
      check.fail(
        'default',
        'Invalid default order.',
        `List every item ID once, most important first: ${itemIds(block).join(', ')}.`,
      );
  },

  initialAnswer: (block) => answerField<string[] | null>(block.default ?? null, block.default),

  isValidValue,

  // Adding or removing an item would make the old order invalid, so fit it to the new items instead of losing it.
  carryAnswer({ oldBlock, block, answer, fresh, revision }) {
    if (answer.untouched) return oldBlock.sig === block.sig ? fresh : { ...fresh, needs_review: true };
    const value = Array.isArray(answer.value)
      ? insertMissing(
          answer.value.filter((id) => itemIds(block).includes(id)),
          block.default ?? itemIds(block),
        )
      : answer.value;
    return carryField({
      before: oldBlock,
      after: block,
      prior: { ...answer, value },
      fresh,
      isValid: (candidate) => isValidValue(block, candidate),
      revision,
    });
  },
});
