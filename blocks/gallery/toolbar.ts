// Above the grid: the question, the view controls and, for a matrix, a line of keyboard hints.
import { el, button } from '../../web/src/dom.ts';
import type { Density } from './schema.ts';
import type { Gallery } from './view.ts';

export interface Toolbar {
  node: HTMLElement;
  /** Brings the buttons in line with the state. */
  sync(): void;
}

export const DENSITIES: Density[] = ['compact', 'medium', 'large'];

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

export function withKey<Node extends Element>(node: Node, key: string): Node {
  node.append(el('kbd', '', key));
  return node;
}

export function createToolbar(gallery: Gallery): Toolbar {
  const { block, state } = gallery;
  const densityButtons = DENSITIES.map((density) => {
    const node = button(capitalize(density), () => gallery.setDensity(density), '');
    node.dataset.density = density;
    node.dataset.focusKey = `density:${density}`;
    return node;
  });
  const densityGroup = el('div', 'size-seg');
  densityGroup.append(...densityButtons);
  const transposeButton = withKey(button('Transpose', gallery.transpose, 'btn btn-quiet'), 'T');
  transposeButton.dataset.focusKey = 'transpose';
  const blindButton = withKey(button('Blind labels', gallery.toggleBlind, 'btn btn-quiet'), 'B');
  blindButton.dataset.focusKey = 'blind';
  const compareButton = button(
    'Compare 2-Up',
    () => gallery.lightbox.open({ compare: true }),
    'btn btn-quiet',
  );

  const controls = el('div', 'matrix-controls');
  if (state.isMatrix) controls.append(densityGroup, transposeButton);
  if (gallery.canToggleBlind) controls.append(blindButton);
  controls.append(withKey(compareButton, 'C'));

  const heading = el('div', 'matrix-toolbar-left');
  heading.append(el('h2', 'matrix-heading', block.prompt || 'Compare variants'));
  if (state.isMatrix) {
    const count = state.screens.length * block.variants.length;
    heading.append(el('span', 'matrix-sub', `${count} screenshots`));
  }
  const node = el('div', 'matrix-toolbar');
  node.append(heading, controls);

  function sync() {
    for (const densityButton of densityButtons) {
      const isCurrent = densityButton.dataset.density === state.density;
      densityButton.classList.toggle('active', isCurrent);
      densityButton.setAttribute('aria-pressed', String(isCurrent));
    }
    transposeButton.setAttribute('aria-pressed', String(state.transposed));
    blindButton.setAttribute('aria-pressed', String(state.blind));
  }
  sync();
  return { node, sync };
}

/** Lists only the shortcuts that work here: a read-only canvas can't be picked from or noted. */
export function drawKeyHints({ notesAllowed, ctx }: Pick<Gallery, 'notesAllowed' | 'ctx'>) {
  const hints: [string[], string][] = [
    [['←', '→'], 'variant'],
    [['↑', '↓'], 'screen'],
    [['Space'], 'zoom'],
  ];
  if (notesAllowed && !ctx.readonly) hints.push([['N'], 'note']);
  if (!ctx.readonly) hints.push([['Enter'], 'pick']);

  const bar = el('div', 'matrix-kbd-bar');
  for (const [keys, meaning] of hints) {
    const item = el('span', 'kbd-item');
    item.append(...keys.map((key) => el('kbd', '', key)), meaning);
    bar.append(item);
  }
  return bar;
}
