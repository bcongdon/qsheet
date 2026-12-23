// The full-window view of one screenshot, or of two side by side. Every change redraws the whole box, so controls
// carry a `data-focus-key` and focus goes back to the one that had it.
import { el, button } from '../../web/src/dom.ts';
import { textField } from '../../web/src/answer-ui.ts';
import { findByFocusKey } from './grid.ts';
import { showsAsPicked } from './picks.ts';
import { drawImage } from './shot.ts';
import {
  avoidPinned,
  cellKey,
  optionLetter,
  shotLabel,
  startComparing,
  variantAt,
  variantLabel,
} from './state.ts';
import { withKey } from './toolbar.ts';

export function createLightbox(gallery) {
  const { state } = gallery;
  let backdrop = null; // in the page only while open

  /** Shows the current screenshot, or with `compare`, it and the next variant's. */
  function open({ compare = false } = {}) {
    gallery.notes.close({ returnFocus: false });
    state.comparing = false;
    if (compare) startComparing(state);
    if (!backdrop) {
      backdrop = drawBackdrop(close);
      document.body.append(backdrop);
    }
    draw();
    focusClose();
  }

  function close() {
    remove();
    gallery.grid.markCurrent();
    gallery.grid.focusCurrent();
  }

  function remove() {
    backdrop?.remove();
    backdrop = null;
  }

  /** Redraws if open. */
  function draw() {
    if (!backdrop) return;
    const focusKey = document.activeElement?.dataset.focusKey;
    const box = el('div', 'lightbox-modal');
    box.append(drawTopBar(gallery), drawStage(gallery), drawFilmstrip(gallery));
    backdrop.replaceChildren(box);
    if (focusKey) findByFocusKey(backdrop, focusKey)?.focus({ preventScroll: true });
    gallery.grid.markCurrent();
  }

  function focusClose() {
    backdrop?.querySelector('[data-lb-close]')?.focus();
  }

  /** Focuses the note on the active screenshot. */
  function focusNote() {
    backdrop?.querySelector('[data-lb-active]')?.focus();
  }

  /** Copies a note written elsewhere into its field here, unless that field is where it's being typed. */
  function showNote(key, text) {
    for (const input of backdrop?.querySelectorAll('.lb-note-input') || [])
      if (input.dataset.cellKey === key && input !== document.activeElement) input.value = text;
  }

  /** Keeps Tab inside the lightbox by wrapping at its first and last control. */
  function trapTab(event) {
    const controls = [
      ...backdrop.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)'),
    ];
    const [from, to] = event.shiftKey ? [controls[0], controls.at(-1)] : [controls.at(-1), controls[0]];
    if (document.activeElement !== from) return;
    event.preventDefault();
    to.focus();
  }

  return {
    isOpen: () => !!backdrop,
    contains: (node) => !!backdrop?.contains(node),
    open,
    close,
    remove,
    draw,
    focusClose,
    focusNote,
    showNote,
    trapTab,
  };
}

function drawBackdrop(onClose) {
  const backdrop = el('div', 'lightbox-backdrop open');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Screenshot comparison lightbox');
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) onClose();
  });
  return backdrop;
}

function drawTopBar(gallery) {
  const { state } = gallery;
  const screen = state.screens[state.screenIndex];
  const current = variantLabel(state, state.variantIndex);
  const shown = state.comparing ? `${variantLabel(state, state.pinnedIndex)} vs ${current}` : current;
  const title = el('div', 'lb-title-group');
  title.append(
    el('span', 'lb-screen-label', `${screen.label} (${state.screenIndex + 1}/${state.screens.length})`),
    el('span', 'lb-variant-label', shown),
  );

  const actions = el('div', 'lb-actions');
  if (state.comparing) actions.append(drawPinnedSelect(gallery));
  actions.append(...drawActions(gallery));
  const bar = el('div', 'lb-topbar');
  bar.append(title, actions);
  return bar;
}

/** Chooses the variant that stays put on the left while arrows move the other. */
function drawPinnedSelect({ state, lightbox }) {
  const select = el('select', 'select-quiet');
  select.setAttribute('aria-label', 'Pinned baseline variant');
  select.dataset.focusKey = 'pin';
  for (const [index, id] of state.order.entries()) {
    const option = el('option', '', variantLabel(state, index));
    option.value = id;
    option.selected = index === state.pinnedIndex;
    select.append(option);
  }
  select.addEventListener('change', () => {
    state.pinnedIndex = state.order.indexOf(select.value);
    avoidPinned(state);
    lightbox.draw();
  });
  return select;
}

function drawActions(gallery) {
  const { state, ctx, lightbox } = gallery;
  const compareButton = button('Compare 2-Up', gallery.toggleComparing, 'btn btn-quiet');
  withKey(compareButton, 'C');
  compareButton.dataset.focusKey = 'compare';
  compareButton.setAttribute('aria-pressed', String(state.comparing));

  const fitButton = button(state.fit ? 'Fit' : '1:1', gallery.toggleFit, 'btn btn-quiet');
  fitButton.dataset.focusKey = 'fit';
  fitButton.setAttribute('aria-label', 'Toggle Fit or 1:1');
  fitButton.setAttribute('aria-pressed', String(!state.fit));

  const selectButton = button('Select', () => gallery.pick(), 'btn btn-primary');
  if (!ctx.readonly) withKey(selectButton, '↵');
  selectButton.dataset.focusKey = 'select';
  selectButton.disabled = !!ctx.readonly;

  const closeButton = withKey(button('Close', lightbox.close, 'btn btn-quiet'), 'Esc');
  closeButton.dataset.focusKey = 'close';
  closeButton.dataset.lbClose = '';
  return [compareButton, fitButton, selectButton, closeButton];
}

function drawStage(gallery) {
  const { comparing, pinnedIndex, variantIndex } = gallery.state;
  const shown = comparing ? [pinnedIndex, variantIndex] : [variantIndex];
  const stage = el('div', 'lb-stage');
  stage.append(...shown.map((index) => drawPane(gallery, index)));
  return stage;
}

/** One screenshot with its own Select button and note. */
function drawPane(gallery, index) {
  const { state } = gallery;
  const isPinned = state.comparing && index === state.pinnedIndex;
  const head = el('div', 'lb-pane-head');
  head.append(
    el('span', 'lb-pane-title', variantLabel(state, index)),
    el('span', 'lb-pane-role', isPinned ? 'Pinned' : 'Active'),
    drawPanePickButton(gallery, index),
  );

  const imageWrap = el('div', state.fit ? 'lb-svg-wrap' : 'lb-image-full');
  imageWrap.append(drawImage(gallery, index, state.screenIndex, { lazy: false }));
  const canvas = el('div', 'lb-pane-canvas');
  canvas.append(imageWrap);

  const pane = el('div', 'lb-pane');
  pane.classList.toggle('is-active-pane', index === state.variantIndex);
  pane.append(head, canvas);
  if (gallery.notesAllowed) pane.append(drawPaneNote(gallery, index));
  return pane;
}

function drawPanePickButton(gallery, index) {
  const picked = showsAsPicked(gallery, variantAt(gallery.state, index).id);
  const pickButton = button(picked ? 'Selected' : 'Select', () => gallery.pick(index), 'pick-btn');
  pickButton.setAttribute('aria-label', `${pickButton.textContent} ${variantLabel(gallery.state, index)}`);
  pickButton.dataset.focusKey = `pane-pick:${index}`;
  pickButton.classList.toggle('selected', picked);
  pickButton.setAttribute('aria-pressed', String(picked));
  pickButton.disabled = !!gallery.ctx.readonly;
  return pickButton;
}

function drawPaneNote({ state, ctx, notes, lightbox }, index) {
  const key = cellKey(state, index);
  const label = `Note on ${shotLabel(state, index, state.screenIndex)}`;
  const input = textField('lb-note-input', {
    label,
    placeholder: 'Add screenshot note...',
    value: notes.noteText(key),
    disabled: !!ctx.readonly,
    onInput: (text) => notes.write(key, text),
  });
  input.dataset.cellKey = key;
  input.dataset.focusKey = `lb-note:${key}`;
  if (index === state.variantIndex) input.dataset.lbActive = '';
  // Escape leaves the field first; a second press then closes the lightbox.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    input.blur();
    lightbox.focusClose();
  });
  const row = el('div', 'lb-pane-note');
  row.append(el('label', 'lb-note-label', label), input);
  return row;
}

/** Along the bottom: jump to any screen or variant. */
function drawFilmstrip({ state, lightbox }) {
  const jumpButton = (text, className, focusKey, field, index) => {
    const isCurrent = index === state[field];
    const goThere = () => {
      state[field] = index;
      lightbox.draw();
    };
    const node = button(text, goThere, className + (isCurrent ? ' active' : ''));
    node.dataset.focusKey = `${focusKey}:${index}`;
    node.setAttribute('aria-pressed', String(isCurrent));
    return node;
  };
  const screens = el('div', 'lb-screen-pills');
  for (const [index, screen] of state.screens.entries())
    screens.append(jumpButton(`${index + 1} ${screen.label}`, 'lb-pill', 'screen', 'screenIndex', index));
  const variants = el('div', 'lb-variant-tabs');
  for (const index of state.order.keys()) {
    const text = state.blind ? optionLetter(index) : variantLabel(state, index);
    variants.append(jumpButton(text, 'lb-vtab', 'variant', 'variantIndex', index));
  }
  const strip = el('div', 'lb-filmstrip');
  strip.append(screens, variants);
  return strip;
}
