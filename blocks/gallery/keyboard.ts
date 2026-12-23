// The gallery's shortcuts, on the page and in the lightbox.
import { inputFocus } from '../../web/src/dom.ts';
import { notAShortcut } from '../../web/src/answer-ui.ts';
import { avoidPinned, stepScreen, stepVariant } from './state.ts';
import { DENSITIES } from './toolbar.ts';
import type { Gallery } from './view.ts';

// The galleries on the page, in order. They share one listener so that a key press reaches only one of them.
const galleries = new Set<Gallery>();
let lastFocused: Gallery | null = null;

/** Listens on the document so shortcuts work with nothing focused, and in the lightbox, which is outside the block. */
export function listenForKeys(gallery: Gallery) {
  galleries.add(gallery);
  gallery.section.addEventListener('focusin', () => {
    lastFocused = gallery;
  });
  document.addEventListener('keydown', onKeydown); // adding the same listener again does nothing
}

function onKeydown(event: KeyboardEvent) {
  forgetReplaced();
  const gallery = galleryInUse();
  if (gallery) handleKey(gallery, event);
}

/** Views have no unmount, so galleries the page has replaced are dropped at the next key press. */
function forgetReplaced() {
  for (const gallery of galleries) {
    if (gallery.section.isConnected) continue;
    galleries.delete(gallery);
    gallery.lightbox.remove();
  }
}

/** The gallery with focus. With nothing focused: an open lightbox's, else the last one focused, else the first in view. */
function galleryInUse() {
  const all = [...galleries];
  const active = document.activeElement;
  const focused = all.find(({ section, lightbox }) =>
    (lightbox.isOpen() ? lightbox : section).contains(active),
  );
  if (focused || active !== document.body) return focused;
  return (
    all.find(({ lightbox }) => lightbox.isOpen()) ??
    all.find((gallery) => gallery === lastFocused) ??
    all.find(isInView)
  );
}

/** Whether any of its images show between the page's top bar and footer. */
function isInView({ section, grid }: Gallery) {
  const images = grid.node.getBoundingClientRect();
  const page = (section.closest('.workspace-scroll') as Element).getBoundingClientRect();
  return images.bottom > page.top && images.top < page.bottom;
}

function handleKey(gallery: Gallery, event: KeyboardEvent) {
  const { lightbox } = gallery;
  const active = document.activeElement;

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
function shortcutFor(gallery: Gallery, key: string, active: Element | null) {
  const { state, ctx, lightbox, notes } = gallery;
  const isOpen = lightbox.isOpen();
  const onScreenshot = active?.classList.contains('shot-card');
  // Enter on a button or menu in the lightbox works that control instead of picking.
  const controlTags: (string | undefined)[] = ['BUTTON', 'SELECT'];
  const enterPicks = onScreenshot || (isOpen && !controlTags.includes(active?.tagName));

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

function moveVariant(gallery: Gallery, step: number) {
  const { state, lightbox } = gallery;
  stepVariant(state, step);
  if (lightbox.isOpen() && state.comparing) avoidPinned(state, step);
  showCurrent(gallery);
}

function moveScreen(gallery: Gallery, step: number) {
  stepScreen(gallery.state, step);
  showCurrent(gallery);
}

function showCurrent({ lightbox, grid }: Gallery) {
  if (lightbox.isOpen()) lightbox.draw();
  else {
    grid.markCurrent();
    grid.focusCurrent();
  }
}
