import { el } from './dom.ts';
import { readSetting, writeSetting } from './settings.ts';

const DEFAULT_WIDTH = 272;
const MIN_WIDTH = 200;
const MAX_WIDTH = 520;
const KEY_STEP = 16;

/**
 * The sidebar's draggable edge. Drag it, or focus it and use the arrow keys; double-click for the default width.
 * The width is remembered. It never takes more than half the window, but a narrow window doesn't change what's
 * remembered. Only for wide screens: on narrow ones the sidebar floats and CSS hides the edge.
 */
export function sidebarEdge(shell: HTMLElement) {
  let width = Number(readSetting('sidebar-width')) || DEFAULT_WIDTH;

  const edge = el('div', 'rail-edge');
  edge.tabIndex = 0;
  edge.setAttribute('role', 'separator');
  edge.setAttribute('aria-orientation', 'vertical');
  edge.setAttribute('aria-label', 'Sidebar width');
  edge.title = 'Drag to resize. Double-click to reset.';

  function show() {
    const widest = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, innerWidth / 2));
    const shown = Math.round(Math.min(width, widest));
    shell.style.setProperty('--rail-width', `${shown}px`);
    edge.setAttribute('aria-valuemin', String(MIN_WIDTH));
    edge.setAttribute('aria-valuemax', String(Math.round(widest)));
    edge.setAttribute('aria-valuenow', String(shown));
    return shown;
  }

  function resize(next: number) {
    width = Math.max(MIN_WIDTH, next);
    width = show();
  }

  const remember = () => writeSetting('sidebar-width', String(width));

  edge.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // Where on the edge it was grabbed, so it doesn't jump to the pointer.
    const grabbedAt = event.clientX - width;
    // Capture keeps the drag going over widgets' frames, which would otherwise swallow the pointer.
    edge.setPointerCapture(event.pointerId);
    shell.classList.add('is-resizing');
    const drag = (move: PointerEvent) => resize(move.clientX - grabbedAt);
    edge.addEventListener('pointermove', drag);
    edge.addEventListener('pointerup', drag); // a busy browser may skip the last move
    edge.addEventListener(
      'lostpointercapture',
      () => {
        edge.removeEventListener('pointermove', drag);
        edge.removeEventListener('pointerup', drag);
        shell.classList.remove('is-resizing');
        remember();
      },
      { once: true },
    );
  });
  edge.addEventListener('dblclick', () => {
    resize(DEFAULT_WIDTH);
    remember();
  });
  edge.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    resize(width + step);
    remember();
  });
  window.addEventListener('resize', show);

  show();
  return edge;
}
