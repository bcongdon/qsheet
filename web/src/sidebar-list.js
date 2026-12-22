import { canvasCaption, isPending, joinKnown } from './canvas-labels.js';
import { button, el } from './dom.js';

const MARK_ICON =
  '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="2" width="5" height="12" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>';

/** The sidebar: the way back to the Inbox, then the canvases. Starts with only the pending ones. */
export function sidebarList(canvases, currentId, href) {
  const openInbox = () => (location.href = href());
  const rail = el('aside', 'rail');
  rail.id = 'rail';
  rail.setAttribute('aria-label', 'Canvas inbox');

  const list = el('nav', 'rail-list');
  const pendingTab = button(
    `Pending (${canvases.filter(isPending).length})`,
    () => show('pending'),
    'active',
  );
  const allTab = button(`All (${canvases.length})`, () => show('all'), '');
  const tabs = el('div', 'segmented-rail');
  tabs.append(pendingTab, allTab);

  const filters = el('div', 'rail-filters');
  filters.append(tabs, button('All canvases', openInbox, 'rail-queue-link'));
  rail.append(head(openInbox), filters, list);

  function show(filter) {
    const pendingOnly = filter === 'pending';
    markPressed(pendingTab, pendingOnly);
    markPressed(allTab, !pendingOnly);
    const shown = pendingOnly ? canvases.filter(isPending) : canvases;
    list.replaceChildren(
      ...shown.map((canvas) =>
        canvasLink(canvas, { href, isCurrent: canvas.id === currentId, showStatus: !pendingOnly }),
      ),
    );
    if (!shown.length)
      list.append(
        el('p', 'rail-item-meta rail-empty', pendingOnly ? 'No pending canvases' : 'No canvases yet'),
      );
  }

  show('pending');
  return rail;
}

function head(openInbox) {
  const mark = el('span', 'brand-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = MARK_ICON;
  const brand = button('qsheet', openInbox, 'brand');
  brand.prepend(mark);
  const node = el('div', 'rail-head');
  node.append(brand);
  return node;
}

function markPressed(tab, pressed) {
  tab.classList.toggle('active', pressed);
  tab.setAttribute('aria-pressed', String(pressed));
}

/** Two lines: the title, then project · harness (if known) · revision. */
function canvasLink(canvas, { href, isCurrent, showStatus }) {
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
