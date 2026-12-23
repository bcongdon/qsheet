// What the gallery is showing and where the user is in it. No DOM and no answer here, only plain data and the
// functions that read or move it. Variants and screens are addressed by their position on the page, because blind
// order changes which variant is at a position.
import { ONLY_ROW, type Density, type GalleryBlock, type Screen, type Variant } from './schema.ts';

export interface GalleryState {
  block: GalleryBlock;
  isMatrix: boolean;
  screens: Screen[];
  /** Variant IDs as the author wrote them. */
  authorOrder: string[];
  shuffledOrder: string[];
  blind: boolean;
  /** Variant IDs, left to right. */
  order: string[];
  transposed: boolean;
  density: Density;
  variantIndex: number;
  screenIndex: number;
  /** Lightbox only. */
  comparing: boolean;
  /** The left-hand variant while comparing. */
  pinnedIndex: number;
  /** False shows images at 1:1. */
  fit: boolean;
}

export function createState(block: GalleryBlock): GalleryState {
  const authorOrder = block.variants.map((variant) => variant.id);
  const shuffledOrder = block._blindOrder || authorOrder; // set by prepare() in view.ts
  const blind = !!block.blind;
  return {
    block,
    isMatrix: !!block.rows,
    // A plain gallery is treated as a matrix with one unnamed screen.
    screens: block.rows || [{ id: ONLY_ROW, label: 'Image' }],
    authorOrder,
    shuffledOrder,

    blind,
    order: blind ? shuffledOrder : authorOrder,
    transposed: block.default_axis === 'screens_as_columns',
    density: block.density || 'medium',

    variantIndex: 0,
    screenIndex: 0,

    comparing: false,
    pinnedIndex: 0,
    fit: true,
  };
}

// `order` only holds IDs of the block's variants, so the lookup always finds one.
export const variantAt = (state: GalleryState, index: number) =>
  state.block.variants.find(({ id }) => id === state.order[index]) as Variant;

export const optionLetter = (index: number) => String.fromCharCode(65 + index);

/** What to call a variant. Never the author's name while blind. */
export const variantLabel = (state: GalleryState, index: number) =>
  state.blind ? `Option ${optionLetter(index)}` : variantAt(state, index).label;

/** Names one screenshot, on screen and to screen readers. */
export const shotLabel = (state: GalleryState, variantIndex: number, screenIndex: number) =>
  `${variantLabel(state, variantIndex)} · ${state.screens[screenIndex].label}`;

/** Identifies one screenshot whatever the order: the key of `cell_notes` in the answer. */
export const cellKey = (
  state: GalleryState,
  variantIndex = state.variantIndex,
  screenIndex = state.screenIndex,
) => `${variantAt(state, variantIndex).id}:${state.screens[screenIndex].id}`;

export function moveTo(state: GalleryState, variantIndex: number, screenIndex: number) {
  state.variantIndex = variantIndex;
  state.screenIndex = screenIndex;
}

/** Steps to the next or previous variant, wrapping at the ends. */
export function stepVariant(state: GalleryState, step: number) {
  const count = state.order.length;
  state.variantIndex = (state.variantIndex + step + count) % count;
}

/** Steps to the next or previous screen, stopping at the ends. */
export function stepScreen(state: GalleryState, step: number) {
  const last = state.screens.length - 1;
  state.screenIndex = Math.max(0, Math.min(last, state.screenIndex + step));
}

/** Pins the current variant and shows the one after it alongside. */
export function startComparing(state: GalleryState) {
  state.comparing = true;
  state.pinnedIndex = state.variantIndex;
  avoidPinned(state);
}

export function toggleComparing(state: GalleryState) {
  if (state.comparing) state.comparing = false;
  else startComparing(state);
}

/** Comparing a variant with itself is no use, so step off the pinned one, if there is another. */
export function avoidPinned(state: GalleryState, step = 1) {
  if (state.variantIndex === state.pinnedIndex && state.order.length > 1) stepVariant(state, step);
}

/** Switches between author and shuffled order, keeping the same variant current and the same one pinned. */
export function toggleBlind(state: GalleryState) {
  const { id: currentId } = variantAt(state, state.variantIndex);
  const { id: pinnedId } = variantAt(state, state.pinnedIndex);
  state.blind = !state.blind;
  state.order = state.blind ? state.shuffledOrder : state.authorOrder;
  state.variantIndex = state.order.indexOf(currentId);
  state.pinnedIndex = state.order.indexOf(pinnedId);
}
