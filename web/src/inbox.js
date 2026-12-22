import { el, button } from './dom.js';
// The harness is named only when the canvas recorded one; "agent" is just the placeholder for not knowing.
const harnessOf = (canvas) => (canvas.harness && canvas.harness !== 'agent' ? canvas.harness : '');
const caption = (canvas) => [harnessOf(canvas), `v${canvas.currentRev}`].filter(Boolean).join(' · ');
// Rail items are two lines: the title, then project · harness (if known) · revision.
const railCaption = (canvas) => [canvas.session, caption(canvas)].filter(Boolean).join(' · ');
export function mountRail(canvases, current, { href, onInbox, onTheme, onCollapse }) {
  const rail = el('aside', 'rail');
  rail.setAttribute('aria-label', 'Canvas inbox');
  const head = el('div', 'rail-head'),
    brand = button('qsheet', onInbox, 'brand');
  const mark = el('span', 'brand-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML =
    '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="2" width="5" height="12" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>';
  brand.prepend(mark);
  head.append(brand);
  rail.append(head);
  const filters = el('div', 'rail-filters'),
    seg = el('div', 'segmented-rail'),
    list = el('nav', 'rail-list');
  let pendingOnly = true;
  const pending = button(
    `Pending (${canvases.filter((c) => c.status === 'pending').length})`,
    () => {
      pendingOnly = true;
      render();
    },
    'active',
  );
  const all = button(
    `All (${canvases.length})`,
    () => {
      pendingOnly = false;
      render();
    },
    '',
  );
  pending.setAttribute('aria-pressed', 'true');
  all.setAttribute('aria-pressed', 'false');
  seg.append(pending, all);
  filters.append(seg, button('All canvases', onInbox, 'rail-queue-link'));
  rail.append(filters, list);
  function render() {
    list.replaceChildren();
    pending.classList.toggle('active', pendingOnly);
    all.classList.toggle('active', !pendingOnly);
    pending.setAttribute('aria-pressed', String(pendingOnly));
    all.setAttribute('aria-pressed', String(!pendingOnly));
    const items = canvases.filter((canvas) => !pendingOnly || canvas.status === 'pending');
    for (const canvas of items) {
      const link = el('a', `rail-item${canvas.id === current ? ' active' : ''}`);
      link.href = href(canvas.id);
      if (canvas.id === current) link.setAttribute('aria-current', 'page');
      const title = el('div', 'rail-item-top');
      if (!pendingOnly) {
        const dot = el('span', `status-dot ${canvas.status}`);
        dot.setAttribute('aria-hidden', 'true');
        title.append(dot);
      }
      title.append(el('span', 'rail-item-title', canvas.title));
      link.setAttribute(
        'aria-label',
        [canvas.title, canvas.session, caption(canvas), canvas.status].filter(Boolean).join(', '),
      );
      link.append(title, el('span', 'rail-item-meta', railCaption(canvas)));
      list.append(link);
    }
    if (!items.length)
      list.append(
        el('p', 'rail-item-meta rail-empty', pendingOnly ? 'No pending canvases' : 'No canvases yet'),
      );
  }
  render();
  return rail;
}
export function mountInbox(canvases, { href }) {
  const sheet = el('section', 'inbox-sheet'),
    head = el('div', 'inbox-head');
  head.append(el('h1', 'inbox-title', 'Inbox'));
  const pending = canvases.filter((c) => c.status === 'pending');
  if (pending.length)
    head.append(
      button('Start pending queue →', () => (location.href = href(pending[0].id)), 'btn btn-primary'),
    );
  const toolbar = el('div', 'inbox-toolbar'),
    tabs = el('div', 'inbox-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Canvas status');
  const filters = el('div', 'inbox-filters-right'),
    harness = el('select', 'select-quiet');
  harness.setAttribute('aria-label', 'Filter by harness');
  for (const name of ['', ...new Set(canvases.map(harnessOf).filter(Boolean))]) {
    const option = el('option', '', name || 'All harnesses');
    option.value = name;
    harness.append(option);
  }
  const search = el('input', 'search-input');
  search.placeholder = 'Filter canvases...';
  search.type = 'search';
  search.setAttribute('aria-label', 'Filter canvases');
  if (harness.options.length > 2) filters.append(harness);
  filters.append(search);
  toolbar.append(tabs, filters);
  const list = el('ul', 'inbox-list');
  list.setAttribute('aria-label', 'Canvases');
  const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  let filter = 'pending';
  const buttons = {};
  for (const value of ['pending', 'all', 'submitted']) {
    const count = value === 'all' ? canvases.length : canvases.filter((c) => c.status === value).length;
    const tab = button(
      `${value[0].toUpperCase() + value.slice(1)} (${count})`,
      () => {
        filter = value;
        render();
      },
      'inbox-tab',
    );
    tab.setAttribute('role', 'tab');
    buttons[value] = tab;
    tabs.append(tab);
  }
  function render() {
    for (const [value, tab] of Object.entries(buttons)) {
      tab.classList.toggle('active', value === filter);
      tab.setAttribute('aria-selected', String(value === filter));
    }
    list.replaceChildren();
    const query = search.value.toLowerCase();
    for (const canvas of canvases.filter(
      (c) =>
        (filter === 'all' || c.status === filter) &&
        (!harness.value || harnessOf(c) === harness.value) &&
        `${c.title} ${c.session || ''} ${(c.tags || []).join(' ')}`.toLowerCase().includes(query),
    )) {
      const item = el('li'),
        link = el('a', 'inbox-entry');
      link.href = href(canvas.id);
      const text = el('span', 'inbox-copy');
      text.append(el('span', 'inbox-canvas-name', canvas.title));
      if (canvas.summary) text.append(el('span', 'inbox-summary', canvas.summary));
      const meta = el('span', 'inbox-byline');
      const status = filter === 'all' ? canvas.status[0].toUpperCase() + canvas.status.slice(1) : '';
      meta.append(el('span', '', [status, canvas.session, caption(canvas)].filter(Boolean).join(' · ')));
      const date = new Date(canvas.updatedAt);
      const time = el('time', '', dateFormat.format(date));
      time.dateTime = date.toISOString();
      meta.append(time);
      link.append(text, meta);
      item.append(link);
      list.append(item);
    }
    if (!list.children.length) list.append(el('li', 'inbox-empty', 'No canvases match these filters.'));
  }
  search.oninput = render;
  harness.onchange = render;
  sheet.append(head, toolbar, list);
  render();
  return sheet;
}
