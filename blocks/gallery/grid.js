// The page view: every screenshot at once, as a row of cards or, with `rows`, a table of variants by screens.
/* global document, CSS */
import { el } from '../../web/src/dom.js';
import { textField } from '../../web/src/answer-ui.js';
import { drawPickButton, syncPicks } from './picks.js';
import { drawTile } from './shot.js';
import { cellKey, variantAt, variantLabel } from './state.js';

export function createGrid(gallery) {
  const { state, section } = gallery;
  const node = el('div', state.isMatrix ? 'matrix-viewport' : 'gallery-1d-grid');
  const cards = new Map(); // cell key → its .shot-card

  /** Rebuilds everything. Pass what `rememberFocus` returned to put focus back afterwards. */
  function draw(focusKey) {
    gallery.notes.close({ returnFocus: false });
    gallery.notes.forgetStrips();
    cards.clear();
    if (state.isMatrix) node.replaceChildren(drawTable(gallery, drawCell));
    else {
      const columns = gallery.block.columns || Math.min(3, state.order.length);
      node.style.gridTemplateColumns = `repeat(${columns}, minmax(0,1fr))`;
      node.replaceChildren(...state.order.map((_id, index) => drawVariantCard(gallery, index, drawCell)));
    }
    syncPicks(gallery);
    markCurrent();
    if (focusKey) findByFocusKey(section, focusKey)?.focus({ preventScroll: true });
  }

  function drawCell(variantIndex, screenIndex) {
    const { tile, card, key } = drawTile(gallery, variantIndex, screenIndex);
    cards.set(key, card);
    return tile;
  }

  function markCurrent() {
    for (const [key, card] of cards) card.classList.toggle('is-focused', key === cellKey(state));
  }

  function focusCurrent() {
    const card = cards.get(cellKey(state));
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** What has focus, by a name that survives a redraw. Falls back to the current screenshot. */
  function rememberFocus() {
    const active = document.activeElement;
    if (active?.dataset.focusKey) return active.dataset.focusKey;
    return section.contains(active) ? `cell:${cellKey(state)}` : null;
  }

  return { node, draw, markCurrent, focusCurrent, rememberFocus, shotCard: (key) => cards.get(key) };
}

export const findByFocusKey = (root, key) => root.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);

/** One variant of a plain gallery: image, heading, then the author's caption and details. */
function drawVariantCard(gallery, variantIndex, drawCell) {
  const { state } = gallery;
  const card = el('div', 'gallery-1d-card');
  card.append(drawCell(variantIndex, 0), drawVariantHead(gallery, variantIndex, 'div', 'variant-col-head'));
  if (state.blind) return card; // captions and details could give the variant away
  const { caption, meta } = variantAt(state, variantIndex);
  if (caption) card.append(el('p', 'variant-spec', caption));
  if (meta) {
    const details = Object.entries(meta).map(([key, value]) => `${key}: ${value}`);
    card.append(el('div', 'variant-spec', details.join(' · ')));
  }
  return card;
}

/** Variants across and screens down, or the other way round when transposed. */
function drawTable(gallery, drawCell) {
  const { state } = gallery;
  const { screens, order, transposed } = state;
  const table = el('table', `matrix-table matrix-size-${state.density}${transposed ? ' transposed' : ''}`);
  const variantHeads = (className) =>
    order.map((_id, index) => drawVariantHead(gallery, index, 'th', className));
  const cell = (variantIndex, screenIndex) => {
    const node = el('td', 'matrix-cell');
    node.append(drawCell(variantIndex, screenIndex));
    return node;
  };

  const headRow = el('tr');
  headRow.append(el('th', 'matrix-corner', `${screens.length} screens × ${order.length} variants`));
  const body = el('tbody');
  if (transposed) {
    headRow.append(...screens.map((screen) => el('th', 'screen-col-head', screen.label)));
    for (const [variantIndex, head] of variantHeads('variant-row-head').entries()) {
      const row = el('tr');
      row.append(head, ...screens.map((_screen, screenIndex) => cell(variantIndex, screenIndex)));
      body.append(row);
    }
  } else {
    headRow.append(...variantHeads('variant-col-head'));
    for (const [screenIndex, screen] of screens.entries()) {
      const row = el('tr');
      row.append(
        drawScreenHead(screen, screenIndex),
        ...order.map((_id, variantIndex) => cell(variantIndex, screenIndex)),
      );
      body.append(row);
    }
  }
  const head = el('thead');
  head.append(headRow);
  table.append(head, body);
  return table;
}

function drawScreenHead(screen, screenIndex) {
  const head = el('th', 'screen-row-head');
  head.append(
    el('span', 'screen-row-idx', String(screenIndex + 1)),
    el('span', 'screen-row-name', screen.label),
  );
  if (screen.description) head.append(el('div', 'section-note', screen.description));
  return head;
}

/** A variant's name, its Select button and the note on it as a whole. */
function drawVariantHead(gallery, variantIndex, tag, className) {
  const { block, answer, ctx, state } = gallery;
  const variant = variantAt(state, variantIndex);
  const label = variantLabel(state, variantIndex);
  const top = el('div', 'variant-head-top');
  top.append(el('span', 'variant-name', label), drawPickButton(gallery, variantIndex));
  const head = el(tag, className);
  head.append(top);
  if (!state.blind && variant.subtitle) head.append(el('div', 'variant-spec', variant.subtitle));
  if (block.allow_variant_notes === false) return head;

  const note = textField('variant-note-input', {
    label: `Note on ${label}`,
    placeholder: `Note on ${label}...`,
    value: answer.variant_notes[variant.id] || '',
    disabled: !!ctx.readonly,
    onInput(text) {
      answer.variant_notes[variant.id] = text;
      ctx.changed();
    },
  });
  note.dataset.focusKey = `variant-note:${variant.id}`;
  head.append(note);
  return head;
}
