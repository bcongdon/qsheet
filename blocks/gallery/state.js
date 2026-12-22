// What the gallery is showing and where the user is in it. No DOM and no answer here, only plain data and the
// functions that read or move it. Variants and screens are addressed by their position on the page, because blind
// order changes which variant is at a position.
import { ONLY_ROW } from './schema.mjs';

export function createState(block) {
  const authorOrder = block.variants.map((variant) => variant.id);
  const shuffledOrder = block._blindOrder || authorOrder; // set by prepare() in view.js
  const blind = !!block.blind;
  return {
    block,
    isMatrix: !!block.rows,
    // A plain gallery is treated as a matrix with one unnamed screen.
    screens: block.rows || [{ id: ONLY_ROW, label: 'Image' }],
    authorOrder,
    shuffledOrder,

    blind,
    order: blind ? shuffledOrder : authorOrder, // variant IDs, left to right
    transposed: block.default_axis === 'screens_as_columns',
    density: block.density || 'medium',

    variantIndex: 0,
    screenIndex: 0,

    // Lightbox only.
    comparing: false,
    pinnedIndex: 0, // the left-hand variant while comparing
    fit: true, // false shows images at 1:1
  };
}

export const variantAt = (state, index) => state.block.variants.find(({ id }) => id === state.order[index]);

export const optionLetter = (index) => String.fromCharCode(65 + index);

/** What to call a variant. Never the author's name while blind. */
export const variantLabel = (state, index) =>
  state.blind ? `Option ${optionLetter(index)}` : variantAt(state, index).label;

/** Names one screenshot, on screen and to screen readers. */
export const shotLabel = (state, variantIndex, screenIndex) =>
  `${variantLabel(state, variantIndex)} · ${state.screens[screenIndex].label}`;

/** Identifies one screenshot whatever the order: the key of `cell_notes` in the answer. */
export const cellKey = (state, variantIndex = state.variantIndex, screenIndex = state.screenIndex) =>
  `${variantAt(state, variantIndex).id}:${state.screens[screenIndex].id}`;

export function moveTo(state, variantIndex, screenIndex) {
  state.variantIndex = variantIndex;
  state.screenIndex = screenIndex;
}

/** Steps to the next or previous variant, wrapping at the ends. */
export function stepVariant(state, step) {
  const count = state.order.length;
  state.variantIndex = (state.variantIndex + step + count) % count;
}

/** Steps to the next or previous screen, stopping at the ends. */
export function stepScreen(state, step) {
  const last = state.screens.length - 1;
  state.screenIndex = Math.max(0, Math.min(last, state.screenIndex + step));
}

/** Pins the current variant and shows the one after it alongside. */
export function startComparing(state) {
  state.comparing = true;
  state.pinnedIndex = state.variantIndex;
  avoidPinned(state);
}

export function toggleComparing(state) {
  if (state.comparing) state.comparing = false;
  else startComparing(state);
}

/** Comparing a variant with itself is no use, so step off the pinned one, if there is another. */
export function avoidPinned(state, step = 1) {
  if (state.variantIndex === state.pinnedIndex && state.order.length > 1) stepVariant(state, step);
}

/** Switches between author and shuffled order, keeping the same variant current and the same one pinned. */
export function toggleBlind(state) {
  const { id: currentId } = variantAt(state, state.variantIndex);
  const { id: pinnedId } = variantAt(state, state.pinnedIndex);
  state.blind = !state.blind;
  state.order = state.blind ? state.shuffledOrder : state.authorOrder;
  state.variantIndex = state.order.indexOf(currentId);
  state.pinnedIndex = state.order.indexOf(pinnedId);
}
