import type { CanvasMeta } from '../../core/types.ts';
import { art } from './art.ts';
import { canvasCaption, harnessOf, isPending, joinKnown } from './canvas-labels.ts';
import { button, el, replaceLinks } from './dom.ts';
import type { Wire } from './types.ts';

const FILTERS = ['pending', 'all', 'submitted'];
const capitalize = (word: string) => word[0].toUpperCase() + word.slice(1);
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * The Inbox page: every canvas, filtered by status, harness and text. Call `show` with each new list; the page keeps
 * the user's tab, filters and typing, because canvases change while they are using it.
 */
export function createInbox({ href }: { href: Wire['href'] }) {
  let canvases: CanvasMeta[] = [];
  let status = 'pending';
  const matchesStatus = (canvas: CanvasMeta, filter: string) => filter === 'all' || canvas.status === filter;

  const tabs = el('div', 'inbox-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Canvas status');
  const tabFor: Record<string, HTMLButtonElement> = {};
  for (const filter of FILTERS) {
    const choose = () => {
      status = filter;
      render();
    };
    const tab = button('', choose, 'inbox-tab');
    tab.setAttribute('role', 'tab');
    tabFor[filter] = tab;
    tabs.append(tab);
  }

  const harness = el('select', 'select-quiet');
  harness.setAttribute('aria-label', 'Filter by harness');
  const search = searchInput();
  harness.onchange = render;
  search.oninput = render;
  const filters = el('div', 'inbox-filters-right');
  filters.append(search);

  const toolbar = el('div', 'inbox-toolbar');
  toolbar.append(tabs, filters);
  const list = el('ul', 'inbox-list');
  list.setAttribute('aria-label', 'Canvases');

  function render() {
    for (const [filter, tab] of Object.entries(tabFor)) {
      const count = canvases.filter((canvas) => matchesStatus(canvas, filter)).length;
      tab.textContent = `${capitalize(filter)} (${count})`;
      tab.classList.toggle('active', filter === status);
      tab.setAttribute('aria-selected', String(filter === status));
    }
    const shown = canvases.filter(
      (canvas) =>
        matchesStatus(canvas, status) &&
        (!harness.value || harnessOf(canvas) === harness.value) &&
        searchText(canvas).includes(search.value.toLowerCase()),
    );
    replaceLinks(
      list,
      shown.map((canvas) => canvasEntry(canvas, { href, showStatus: status === 'all' })),
    );
    if (shown.length) return;
    const isUnfiltered = status === 'pending' && !harness.value && !search.value;
    list.append(
      isUnfiltered ? nothingPending() : el('li', 'inbox-empty', 'No canvases match these filters.'),
    );
  }

  let head = el('div');
  const node = el('section', 'inbox-sheet');
  node.append(head, toolbar, list);

  function show(latest: CanvasMeta[]) {
    canvases = latest;
    const newHead = inboxHead(canvases, href);
    head.replaceWith(newHead);
    head = newHead;
    listHarnesses(harness, canvases);
    // "All harnesses" and one name would be no choice at all.
    if (harness.options.length > 2) {
      if (!harness.isConnected) filters.prepend(harness);
    } else harness.remove();
    render();
  }

  return { node, show };
}

function nothingPending() {
  const item = el('li', 'inbox-clear');
  item.append(
    art('asleep'),
    el('h2', '', 'Nothing needs you'),
    el('p', '', 'When an agent has something to decide, it will show up here.'),
  );
  return item;
}

function inboxHead(canvases: CanvasMeta[], href: Wire['href']) {
  const head = el('div', 'inbox-head');
  head.append(el('h1', 'inbox-title', 'Inbox'));
  const firstPending = canvases.find(isPending);
  if (firstPending) {
    const start = () => (location.href = href(firstPending.id));
    head.append(button('Start pending queue →', start, 'btn btn-primary'));
  }
  return head;
}

/** Offers every harness in use, keeping the current choice if it is still one of them. */
function listHarnesses(select: HTMLSelectElement, canvases: CanvasMeta[]) {
  const chosen = select.value;
  const names = ['', ...new Set(canvases.map(harnessOf).filter(Boolean))];
  select.replaceChildren(
    ...names.map((name) => {
      const option = el('option', '', name || 'All harnesses');
      option.value = name;
      return option;
    }),
  );
  select.value = names.includes(chosen) ? chosen : '';
}

function searchInput() {
  const search = el('input', 'search-input');
  search.placeholder = 'Filter canvases...';
  search.type = 'search';
  search.setAttribute('aria-label', 'Filter canvases');
  return search;
}

function searchText(canvas: CanvasMeta) {
  const tags = [canvas.tags ?? []].flat(); // older versions could save them as text
  return `${canvas.title} ${canvas.session || ''} ${tags.join(' ')}`.toLowerCase();
}

function canvasEntry(canvas: CanvasMeta, { href, showStatus }: { href: Wire['href']; showStatus: boolean }) {
  const copy = el('span', 'inbox-copy');
  copy.append(el('span', 'inbox-canvas-name', canvas.title));
  if (canvas.summary) copy.append(el('span', 'inbox-summary', canvas.summary));

  const status = showStatus ? capitalize(canvas.status) : '';
  const updated = new Date(canvas.updatedAt);
  const time = el('time', '', dateFormat.format(updated));
  time.dateTime = updated.toISOString();
  const byline = el('span', 'inbox-byline');
  byline.append(el('span', '', joinKnown([status, canvas.session, canvasCaption(canvas)])), time);

  const link = el('a', 'inbox-entry');
  link.href = href(canvas.id);
  link.append(copy, byline);
  const item = el('li');
  item.append(link);
  return item;
}
