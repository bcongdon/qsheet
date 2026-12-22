// Pick between images: a row of variants or, with `rows`, a matrix of variants by screens. Click one for the lightbox.
// This file puts the block together and holds the actions that touch more than one part:
//   state.js        what's showing and where the user is; plain data
//   picks.js        which variants are chosen, and the Select buttons
//   grid.js         the page view: cards or matrix
//   shot.js         one screenshot
//   cell-notes.js   notes on single screenshots
//   lightbox.js     the full-window view, single or 2-up
//   toolbar.js      view controls and keyboard hints
//   keyboard.js     shortcuts
//   blind-order.js  the shuffle for blind galleries
import { setAnswer, toggleMulti } from '../../core/answers.mjs';
import { blockSection, reviewHint, textField } from '../../web/src/answer-ui.js';
import { el } from '../../web/src/dom.js';
import { blindOrder } from './blind-order.js';
import { createCellNotes } from './cell-notes.js';
import { createGrid } from './grid.js';
import { listenForKeys } from './keyboard.js';
import { createLightbox } from './lightbox.js';
import { syncPicks } from './picks.js';
import { createState, toggleBlind, toggleComparing, variantAt } from './state.js';
import { createToolbar, drawKeyHints } from './toolbar.js';

// Hashing the seed is asynchronous and mount() isn't, so the shuffles are worked out before the page is drawn.
export async function prepare(boot) {
  for (const block of boot.document?.blocks || [])
    if (block.type === 'gallery') block._blindOrder = await blindOrder(boot, block);
}

export const fillsPage = (block) => !!block.rows;

export function mount(block, answer, ctx) {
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
  const gallery = {
    block,
    answer,
    ctx,
    state,
    section,
    notesAllowed: block.allow_cell_notes ?? state.isMatrix,
    canToggleBlind: !!block.allow_unblind,

    /** Picks a variant; by default, the current one. */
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
  };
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

function drawOverallNote(answer, ctx) {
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
