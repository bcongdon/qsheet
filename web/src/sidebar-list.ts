import type { CanvasMeta } from '../../core/types.ts';
import { art } from './art.ts';
import { canvasCaption, isPending, joinKnown } from './canvas-labels.ts';
import { button, el, replaceLinks } from './dom.ts';
import type { Wire } from './types.ts';

/**
 * The sidebar: the way back to the Inbox, then the canvases. Starts with only the pending ones. Call `show` with each
 * new list; the chosen tab stays.
 */
export function createSidebarList({
  currentId,
  href,
}: {
  currentId: string | undefined;
  href: Wire['href'];
}) {
  let canvases: CanvasMeta[] = [];
  let pendingOnly = true;
  const openInbox = () => (location.href = href());
  const rail = el('aside', 'rail');
  rail.id = 'rail';
  rail.setAttribute('aria-label', 'Canvas inbox');

  const list = el('nav', 'rail-list');
  const choose = (onlyPending: boolean) => {
    pendingOnly = onlyPending;
    render();
  };
  const pendingTab = button('', () => choose(true), 'active');
  const allTab = button('', () => choose(false), '');
  const tabs = el('div', 'segmented-rail');
  tabs.append(pendingTab, allTab);

  const filters = el('div', 'rail-filters');
  filters.append(tabs, button('All canvases', openInbox, 'rail-queue-link'));
  rail.append(head(openInbox), filters, list);

  function render() {
    pendingTab.textContent = `Pending (${canvases.filter(isPending).length})`;
    allTab.textContent = `All (${canvases.length})`;
    markPressed(pendingTab, pendingOnly);
    markPressed(allTab, !pendingOnly);
    const shown = pendingOnly ? canvases.filter(isPending) : canvases;
    replaceLinks(
      list,
      shown.map((canvas) =>
        canvasLink(canvas, { href, isCurrent: canvas.id === currentId, showStatus: !pendingOnly }),
      ),
    );
    if (!shown.length)
      list.append(
        el('p', 'rail-item-meta rail-empty', pendingOnly ? 'No pending canvases' : 'No canvases yet'),
      );
  }

  function show(latest: CanvasMeta[]) {
    canvases = latest;
    render();
  }

  return { node: rail, show };
}

function head(openInbox: () => void) {
  const mark = el('span', 'brand-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.append(art('icon'));
  const brand = button('qsheet', openInbox, 'brand');
  brand.prepend(mark);
  const node = el('div', 'rail-head');
  node.append(brand);
  return node;
}

function markPressed(tab: HTMLElement, pressed: boolean) {
  tab.classList.toggle('active', pressed);
  tab.setAttribute('aria-pressed', String(pressed));
}

/** Two lines: the title, then project · harness (if known) · revision. */
function canvasLink(
  canvas: CanvasMeta,
  { href, isCurrent, showStatus }: { href: Wire['href']; isCurrent: boolean; showStatus: boolean },
) {
  const link = el('a', `rail-item${isCurrent ? ' active' : ''}`);
  link.href = href(canvas.id);
  if (isCurrent) link.setAttribute('aria-current', 'page');
  link.setAttribute(
    'aria-label',
    joinKnown([canvas.title, canvas.session, canvasCaption(canvas), canvas.status], ', '),
  );

  const title = el('div', 'rail-item-top');
  if (showStatus) {
    const dot = el('span', `status-dot ${canvas.status}`);
    dot.setAttribute('aria-hidden', 'true');
    title.append(dot);
  }
  title.append(el('span', 'rail-item-title', canvas.title));
  link.append(title, el('span', 'rail-item-meta', joinKnown([canvas.session, canvasCaption(canvas)])));
  return link;
}
