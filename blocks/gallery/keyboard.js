// The gallery's shortcuts, on the page and in the lightbox.
/* global document */
import { inputFocus } from '../../web/src/dom.js';
import { notAShortcut } from '../../web/src/answer-ui.js';
import { avoidPinned, stepScreen, stepVariant } from './state.js';
import { DENSITIES } from './toolbar.js';

/** Listens on the document so shortcuts work with nothing focused, and in the lightbox, which is outside the block. */
export function listenForKeys(gallery) {
  const onKeydown = (event) => {
    // Views have no unmount, so the listener removes itself once the page has replaced this block.
    if (!gallery.section.isConnected) {
      document.removeEventListener('keydown', onKeydown);
      gallery.lightbox.remove();
      return;
    }
    handleKey(gallery, event);
  };
  document.addEventListener('keydown', onKeydown);
}

function handleKey(gallery, event) {
  const { lightbox } = gallery;
  const active = document.activeElement;
  const inView = lightbox.isOpen() ? lightbox : gallery.section;
  if (!inView.contains(active) && active !== document.body) return;

  if (lightbox.isOpen() && event.key === 'Escape' && !inputFocus(active)) {
    event.preventDefault();
    event.stopPropagation();
    lightbox.close();
    return;
  }
  if (lightbox.isOpen() && event.key === 'Tab') {
    lightbox.trapTab(event);
    return;
  }
  if (notAShortcut(event, active)) return;

  const run = shortcutFor(gallery, event.key, active);
  if (!run) return;
  event.preventDefault();
  run();
}

/** What a key does right now, or undefined to leave it to the browser. */
function shortcutFor(gallery, key, active) {
  const { state, ctx, lightbox, notes } = gallery;
  const isOpen = lightbox.isOpen();
  const onScreenshot = active?.classList.contains('shot-card');
  // Enter on a button or menu in the lightbox works that control instead of picking.
  const enterPicks = onScreenshot || (isOpen && !['BUTTON', 'SELECT'].includes(active?.tagName));

  switch (key.toLowerCase()) {
    case 'arrowleft':
      return () => moveVariant(gallery, -1);
    case 'arrowright':
      return () => moveVariant(gallery, 1);
    case 'arrowup':
      return () => moveScreen(gallery, -1);
    case 'arrowdown':
      return () => moveScreen(gallery, 1);
    case ' ':
      return onScreenshot ? () => lightbox.open() : undefined;
    case 'enter':
      return enterPicks && !ctx.readonly ? () => gallery.pick() : undefined;
    case 'n':
      if (!gallery.notesAllowed || ctx.readonly) return undefined;
      return isOpen ? lightbox.focusNote : () => notes.edit();
    case 'c':
      return isOpen ? gallery.toggleComparing : () => lightbox.open({ compare: true });
    case 'b':
      return gallery.canToggleBlind ? gallery.toggleBlind : undefined;
    case 'f':
      return isOpen ? gallery.toggleFit : undefined;
    case 't':
      return state.isMatrix && !isOpen ? gallery.transpose : undefined;
    case '1':
    case '2':
    case '3':
      return state.isMatrix && !isOpen ? () => gallery.setDensity(DENSITIES[Number(key) - 1]) : undefined;
    default:
      return undefined;
  }
}

function moveVariant(gallery, step) {
  const { state, lightbox } = gallery;
  stepVariant(state, step);
  if (lightbox.isOpen() && state.comparing) avoidPinned(state, step);
  showCurrent(gallery);
}

function moveScreen(gallery, step) {
  stepScreen(gallery.state, step);
  showCurrent(gallery);
}

function showCurrent({ lightbox, grid }) {
  if (lightbox.isOpen()) lightbox.draw();
  else {
    grid.markCurrent();
    grid.focusCurrent();
  }
}
