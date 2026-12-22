import { canvasCaption, harnessOf, isPending, joinKnown } from './canvas-labels.js';
import { button, el } from './dom.js';

const FILTERS = ['pending', 'all', 'submitted'];
const capitalize = (word) => word[0].toUpperCase() + word.slice(1);
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** The Inbox page: every canvas, filtered by status, harness and text. */
export function mountInbox(canvases, { href }) {
  let status = 'pending';
  const matchesStatus = (canvas, filter) => filter === 'all' || canvas.status === filter;

  const tabs = el('div', 'inbox-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Canvas status');
  const tabFor = {};
  for (const filter of FILTERS) {
    const count = canvases.filter((canvas) => matchesStatus(canvas, filter)).length;
    const choose = () => {
      status = filter;
      render();
    };
    const tab = button(`${capitalize(filter)} (${count})`, choose, 'inbox-tab');
    tab.setAttribute('role', 'tab');
    tabFor[filter] = tab;
    tabs.append(tab);
  }

  const harness = harnessSelect(canvases);
  const search = searchInput();
  harness.onchange = render;
  search.oninput = render;
  const filters = el('div', 'inbox-filters-right');
  // "All harnesses" and one name would be no choice at all.
  if (harness.options.length > 2) filters.append(harness);
  filters.append(search);

  const toolbar = el('div', 'inbox-toolbar');
  toolbar.append(tabs, filters);
  const list = el('ul', 'inbox-list');
  list.setAttribute('aria-label', 'Canvases');

  function render() {
    for (const [filter, tab] of Object.entries(tabFor)) {
      tab.classList.toggle('active', filter === status);
      tab.setAttribute('aria-selected', String(filter === status));
    }
    const shown = canvases.filter(
      (canvas) =>
        matchesStatus(canvas, status) &&
        (!harness.value || harnessOf(canvas) === harness.value) &&
        searchText(canvas).includes(search.value.toLowerCase()),
    );
    list.replaceChildren(
      ...shown.map((canvas) => canvasEntry(canvas, { href, showStatus: status === 'all' })),
    );
    if (!shown.length) list.append(el('li', 'inbox-empty', 'No canvases match these filters.'));
  }

  render();
  const sheet = el('section', 'inbox-sheet');
  sheet.append(inboxHead(canvases, href), toolbar, list);
  return sheet;
}

function inboxHead(canvases, href) {
  const head = el('div', 'inbox-head');
  head.append(el('h1', 'inbox-title', 'Inbox'));
  const firstPending = canvases.find(isPending);
  if (firstPending) {
    const start = () => (location.href = href(firstPending.id));
    head.append(button('Start pending queue →', start, 'btn btn-primary'));
  }
  return head;
}

function harnessSelect(canvases) {
  const select = el('select', 'select-quiet');
  select.setAttribute('aria-label', 'Filter by harness');
  const names = new Set(canvases.map(harnessOf).filter(Boolean));
  for (const name of ['', ...names]) {
    const option = el('option', '', name || 'All harnesses');
    option.value = name;
    select.append(option);
  }
  return select;
}

function searchInput() {
  const search = el('input', 'search-input');
  search.placeholder = 'Filter canvases...';
  search.type = 'search';
  search.setAttribute('aria-label', 'Filter canvases');
  return search;
}

function searchText(canvas) {
  return `${canvas.title} ${canvas.session || ''} ${(canvas.tags || []).join(' ')}`.toLowerCase();
}

function canvasEntry(canvas, { href, showStatus }) {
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
