// Pick between images: a row of variants or, with `rows`, a matrix of variants by screens. Click one for the lightbox.
// This file puts the block together and holds the actions that touch more than one part:
//   state.ts        what's showing and where the user is; plain data
//   picks.ts        which variants are chosen, and the Select buttons
//   grid.ts         the page view: cards or matrix
//   shot.ts         one screenshot
//   cell-notes.ts   notes on single screenshots
//   lightbox.ts     the full-window view, single or 2-up
//   toolbar.ts      view controls and keyboard hints
//   keyboard.ts     shortcuts
//   blind-order.ts  the shuffle for blind galleries
import { setAnswer, toggleMulti } from '../../core/answers.ts';
import type { Block, CanvasBoot } from '../../core/types.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { blockSection, reviewHint, textField } from '../../web/src/answer-ui.ts';
import { el } from '../../web/src/dom.ts';
import { blindOrder } from './blind-order.ts';
import { createCellNotes, type CellNotes } from './cell-notes.ts';
import { createGrid, type Grid } from './grid.ts';
import { listenForKeys } from './keyboard.ts';
import { createLightbox, type Lightbox } from './lightbox.ts';
import { syncPicks } from './picks.ts';
import type { Density, GalleryAnswer, GalleryBlock } from './schema.ts';
import { createState, toggleBlind, toggleComparing, variantAt, type GalleryState } from './state.ts';
import { createToolbar, drawKeyHints, type Toolbar } from './toolbar.ts';

/** What the parts of the gallery share. */
export interface Gallery {
  block: GalleryBlock;
  answer: GalleryAnswer;
  ctx: ViewContext;
  state: GalleryState;
  section: HTMLElement;
  notesAllowed: boolean;
  canToggleBlind: boolean;
  /** Picks a variant; by default, the current one. */
  pick(variantIndex?: number): void;
  toggleBlind(): void;
  transpose(): void;
  setDensity(density: Density): void;
  toggleComparing(): void;
  toggleFit(): void;
  notes: CellNotes;
  lightbox: Lightbox;
  grid: Grid;
  toolbar: Toolbar;
}

const isGallery = (block: Block): block is GalleryBlock => block.type === 'gallery';

// Hashing the seed is asynchronous and mount() isn't, so the shuffles are worked out before the page is drawn.
export async function prepare(boot: CanvasBoot) {
  for (const block of boot.document.blocks)
    if (isGallery(block)) block._blindOrder = await blindOrder(boot, block);
}

export const fillsPage = (block: GalleryBlock) => !!block.rows;

/** It has an overall note, which the author can turn off. */
export const questionNote = false;

export function mount(block: GalleryBlock, answer: GalleryAnswer, ctx: ViewContext) {
  const state = createState(block);
  answer.variant_notes ||= {};
  if (block.allow_cell_notes || state.isMatrix) answer.cell_notes ||= {};
  answer.overall_note ||= '';
  // The agent needs the order to know which variant "Option B" in a note means.
  if (state.blind) answer.blind_order = [...state.shuffledOrder];

  const section = blockSection(block, `gallery-block${state.isMatrix ? ' matrix-block' : ''}`, {
    wide: true,
  });

  // Every part gets this one object. The parts call each other through it, but only in response to events,
  // so the order they're created in doesn't matter.
  // The cast is only for notes, lightbox, grid and toolbar: each is made from `gallery` and so can't be in the
  // literal. They are all set below, before anything runs.
  const gallery = {
    block,
    answer,
    ctx,
    state,
    section,
    notesAllowed: block.allow_cell_notes ?? state.isMatrix,
    canToggleBlind: !!block.allow_unblind,

    pick(variantIndex = state.variantIndex) {
      if (ctx.readonly) return;
      const { id } = variantAt(state, variantIndex);
      // Unlike a choice, picking the selected variant again keeps it.
      if (block.mode === 'multi') toggleMulti(answer, id, block.default);
      else setAnswer(answer, id, block.default);
      answer.needs_review = false;
      syncReview();
      syncPicks(gallery);
      gallery.lightbox.draw();
      ctx.changed();
    },
    toggleBlind() {
      const focusKey = gallery.grid.rememberFocus();
      toggleBlind(state);
      if (state.blind) answer.blind_order = [...state.shuffledOrder];
      gallery.toolbar.sync();
      gallery.grid.draw(focusKey);
      gallery.lightbox.draw();
      ctx.changed();
    },
    transpose() {
      const focusKey = gallery.grid.rememberFocus();
      state.transposed = !state.transposed;
      gallery.toolbar.sync();
      gallery.grid.draw(focusKey);
    },
    setDensity(density) {
      const focusKey = gallery.grid.rememberFocus();
      state.density = density;
      gallery.toolbar.sync();
      gallery.grid.draw(focusKey);
    },
    toggleComparing() {
      toggleComparing(state);
      gallery.lightbox.draw();
    },
    toggleFit() {
      state.fit = !state.fit;
      gallery.lightbox.draw();
    },
  } as Gallery;
  gallery.notes = createCellNotes(gallery);
  gallery.lightbox = createLightbox(gallery);
  gallery.grid = createGrid(gallery);
  gallery.toolbar = createToolbar(gallery);

  section.append(gallery.toolbar.node);
  if (block.rationale) section.append(el('p', 'section-note gallery-rationale', block.rationale));
  if (state.isMatrix) section.append(drawKeyHints(gallery));
  section.append(gallery.grid.node);
  if (block.allow_overall_note !== false) section.append(drawOverallNote(answer, ctx));
  const syncReview = reviewHint(section, answer);
  listenForKeys(gallery);
  gallery.grid.draw();
  return section;
}

function drawOverallNote(answer: GalleryAnswer, ctx: ViewContext) {
  return textField('note-input gallery-overall-note', {
    label: 'Overall gallery note',
    placeholder: 'Overall note...',
    value: answer.overall_note,
    disabled: !!ctx.readonly,
    onInput(text) {
      answer.overall_note = text;
      ctx.changed();
    },
  });
}
