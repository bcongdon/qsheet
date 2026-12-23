// One screenshot: the image itself, used by the grid and the lightbox, and its tile in the grid.
import { el } from '../../web/src/dom.ts';
import { reserveSpace } from '../../web/src/markdown.ts';
import type { Gallery } from './view.ts';
import { cellKey, moveTo, shotLabel, variantAt } from './state.ts';

/** The image, or "Not captured" if the author gave none for this screen. */
export function drawImage(
  { state, ctx }: Pick<Gallery, 'state' | 'ctx'>,
  variantIndex: number,
  screenIndex: number,
  { lazy }: { lazy: boolean },
) {
  const variant = variantAt(state, variantIndex);
  const screen = state.screens[screenIndex];
  const source = state.isMatrix ? variant.images[screen.id] : variant.src;
  if (!source) return el('span', 'not-captured', 'Not captured');

  const image = el('img');
  if (lazy) image.loading = 'lazy';
  image.decoding = 'async';
  if (lazy) reserveSpace(image, ctx.boot.imageSizes?.[source]);
  image.src = withBasePath(source, ctx.boot.basePath);
  image.alt = shotLabel(state, variantIndex, screenIndex);
  image.dataset.rowId = screen.id;
  image.dataset.variantId = variant.id;
  return image;
}

// Images copied into the store are at /c/…, which moves when qsheet is served under a path.
const withBasePath = (source: string, basePath: string | undefined) =>
  basePath && source.startsWith('/c/') ? basePath + source : source;

/** A screenshot in the grid: focusing it makes it current, clicking it opens the lightbox. */
export function drawTile(gallery: Gallery, variantIndex: number, screenIndex: number) {
  const { state } = gallery;
  const key = cellKey(state, variantIndex, screenIndex);
  const card = el('div', 'shot-card');
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', shotLabel(state, variantIndex, screenIndex));
  card.dataset.cellRow = String(screenIndex);
  card.dataset.cellCol = String(variantIndex);
  card.dataset.cellKey = key;
  card.dataset.focusKey = `cell:${key}`;
  const frame = el('div', 'shot-frame');
  frame.append(drawImage(gallery, variantIndex, screenIndex, { lazy: true }));
  card.append(frame);
  card.addEventListener('focus', () => {
    moveTo(state, variantIndex, screenIndex);
    gallery.grid.markCurrent();
  });
  card.addEventListener('click', () => {
    moveTo(state, variantIndex, screenIndex);
    gallery.lightbox.open();
  });

  const tile = el('div', 'shot-tile');
  tile.append(card);
  if (gallery.notesAllowed) tile.append(...gallery.notes.drawControls(variantIndex, screenIndex));
  return { tile, card, key };
}
