// Compare pictures and pick a favourite. With `rows` it is a matrix of screens by variants; without, a grid.
// `value` is a variant's ID, or a list of them when `mode: multi`. Notes are kept beside it.
import type { Check } from '../../core/check.ts';
import { answerField, type Picked } from '../../core/answers.ts';
import { carryValue, defineBlock, isPick, type ImageRef, type ValueAnswer } from '../../core/block.ts';
import type { Block } from '../../core/types.ts';

/** A screen: one row of a matrix. */
export interface Screen {
  id: string;
  label: string;
  description?: string;
}

export interface Variant {
  id: string;
  label: string;
  /** The image of a plain gallery. Only there when the block has no `rows`. */
  src: string;
  /** The images of a matrix, by screen ID. Only there when the block has `rows`. */
  images: Record<string, string>;
  subtitle?: string;
  caption?: string;
  meta?: Record<string, unknown>;
}

export type Density = 'compact' | 'medium' | 'large';

export interface GalleryBlock extends Block {
  variants: Variant[];
  /** The screens. Present for a matrix. */
  rows?: Screen[];
  prompt?: string;
  mode?: 'single' | 'multi';
  density?: Density;
  default_axis?: 'variants_as_columns' | 'screens_as_columns';
  default?: Picked;
  /** Plain galleries only: how many cards per row. */
  columns?: number;
  blind?: boolean;
  /** Lets the user switch blind labels off. */
  allow_unblind?: boolean;
  allow_cell_notes?: boolean;
  allow_variant_notes?: boolean;
  allow_overall_note?: boolean;
  /** Set by `prepare` in view.ts: the shuffled variant IDs for a blind gallery. */
  _blindOrder?: string[];
}

export interface GalleryAnswer extends ValueAnswer<Picked> {
  layout: 'matrix' | 'grid';
  /** By variant ID. */
  variant_notes: Record<string, string>;
  /** By `variant:screen`. Matrix galleries, or where the block allows them. */
  cell_notes?: Record<string, string>;
  overall_note: string;
  /** Variant IDs in the order a blind gallery showed them. */
  blind_order?: string[];
}

const isMulti = (block: GalleryBlock) => block.mode === 'multi';
const variantIds = (block: GalleryBlock) => block.variants.map((variant) => variant.id);
const isValidValue = (block: GalleryBlock, value: unknown) =>
  isPick(value, variantIds(block), isMulti(block));

function validateMatrix(block: GalleryBlock, rows: Screen[], check: Check) {
  check.list(block, 'rows');
  check.uniqueIds(rows, 'id', 'row');
  for (const row of rows) check.text(row, 'label');
  const rowIds = rows.map((row) => row.id);
  for (const variant of block.variants) {
    check.mapping(
      variant,
      'images',
      'Missing or invalid images.',
      'Add images: mapping screen IDs to paths.',
    );
    for (const [rowId, src] of Object.entries(variant.images)) {
      if (!rowIds.includes(rowId))
        check.fail('images', `Unknown screenshot row "${rowId}".`, 'Use an ID defined in rows.');
      if (typeof src !== 'string' || !src)
        check.fail('images', 'Invalid image path.', 'Use a nonempty string path.');
    }
  }
}

const keepKeys = (notes: Record<string, string> | undefined, keys: Set<string>) =>
  Object.fromEntries(Object.entries(notes || {}).filter(([key]) => keys.has(key)));

/** Without rows, a variant's one image counts as a row with this ID. */
export const ONLY_ROW = 'image';

/** Cell notes are keyed `variant:row`. */
const cellKeys = (block: GalleryBlock) =>
  block.variants.flatMap((variant) =>
    (block.rows ?? [{ id: ONLY_ROW }]).map((row) => `${variant.id}:${row.id}`),
  );

function imageRef<Key extends string>(object: Record<Key, string>, key: Key): ImageRef {
  return {
    get: () => object[key],
    set: (src) => {
      object[key] = src;
    },
  };
}

export default defineBlock<GalleryBlock, GalleryAnswer>({
  type: 'gallery',

  example: `id: icon
variants:
  - { id: outline, label: Outline, src: outline.png }
  - { id: solid, label: Solid, src: solid.png }`,

  validate(block, check) {
    check.list(block, 'variants');
    check.uniqueIds(block.variants, 'id', 'variant');
    for (const variant of block.variants) check.text(variant, 'label');
    check.oneOf(block, 'mode', ['single', 'multi']);
    check.oneOf(block, 'density', ['compact', 'medium', 'large']);
    check.oneOf(block, 'default_axis', ['variants_as_columns', 'screens_as_columns']);
    if (block.rows !== undefined) validateMatrix(block, block.rows, check);
    else for (const variant of block.variants) check.text(variant, 'src');
    check.defaultWithin(block, variantIds(block), isMulti(block));
    block.allow_cell_notes ??= !!block.rows;
    block.allow_variant_notes ??= true;
    block.allow_overall_note ??= true;
  },

  initialAnswer: (block) => ({
    ...answerField(block.default ?? (isMulti(block) ? [] : null), block.default),
    layout: block.rows ? 'matrix' : 'grid',
    variant_notes: {},
    ...(block.rows ? { cell_notes: {} } : {}),
    overall_note: '',
  }),

  isValidValue,

  carryAnswer(revised) {
    const { block, answer } = revised;
    const carried = carryValue(revised, isValidValue);
    // Notes survive even when the pick doesn't, as long as what they are about is still there.
    carried.variant_notes = keepKeys(answer.variant_notes, new Set(variantIds(block)));
    carried.overall_note = answer.overall_note ?? '';
    if (answer.cell_notes) carried.cell_notes = keepKeys(answer.cell_notes, new Set(cellKeys(block)));
    return carried;
  },

  imageRefs: (block) =>
    block.variants.flatMap((variant) => {
      if (!block.rows) return [imageRef(variant, 'src')];
      return Object.keys(variant.images).map((rowId) => imageRef(variant.images, rowId));
    }),

  summarize(id, answer, summary) {
    const label = summary.code(id) + (answer.layout === 'matrix' ? ' (matrix)' : '');
    summary.answer(label, answer, answer.overall_note);
    for (const [variant, note] of Object.entries(answer.variant_notes || {}))
      summary.note(`Variant ${summary.code(variant)}`, note);
    for (const [cell, note] of Object.entries(answer.cell_notes || {}))
      summary.note(`Cell ${summary.code(cell)}`, note);
  },
});
