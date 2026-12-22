import { el, button, inputFocus } from '../../web/src/dom.js';
import { setAnswer, toggleMulti, isModified } from '../../core/answers.mjs';
import { activeClass, reviewHint } from '../../web/src/answer-ui.js';
import { renderInline, linkOut } from '../../web/src/markdown.js';

// Layouts: `list` (default; title line + meta line per row), `table` (real columns under a header row),
// `matrix` (each action is a column; rows may give per-action text in `options`). Rows may carry a
// `group` (rendered as a subheading; rows cluster by first appearance) and a markdown `detail` line.
const columnsOf = (block) =>
  block.columns ||
  [...new Set(block.rows.flatMap((row) => Object.keys(row.cells)))].map((key) => ({
    key,
    label: key[0].toUpperCase() + key.slice(1),
  }));
function grouped(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.group ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()];
}
function renderCell(column, value, ctx, className = '') {
  const type = column?.type || 'text',
    cell = el('span', `cell cell-${type} ${className}`.trim());
  if (value === undefined || value === null || value === '') return cell;
  const text = String(value);
  if (type === 'link') {
    const link = el('a', '', text);
    link.href = text;
    cell.append(linkOut(link));
  } else if (type === 'code') cell.append(el('code', '', text));
  else if (type === 'number') cell.textContent = text;
  else if (type === 'badge')
    cell.textContent = text; // the cell itself carries .cell-badge
  else renderInline(text, ctx.boot).then((node) => cell.append(...node.childNodes));
  return cell;
}
const inline = (text, ctx, className) => {
  const node = el('div', className);
  renderInline(text, ctx.boot).then((content) => node.append(...content.childNodes));
  return node;
};

export function mount(block, answer, ctx) {
  const layout = block.layout || 'list',
    multi = block.selection === 'multi',
    columns = columnsOf(block);
  const section = el('section', `section triage-block triage-layout-${layout}`);
  section.dataset.blockId = block.id;
  const toolbar = el('div', 'triage-filters');
  let filter = 'All';
  const rows = [],
    groups = [];
  const span = columns.length + (layout === 'matrix' ? block.actions.length : 1);
  let container;
  if (layout === 'list') container = el('div', 'triage-list');
  else {
    container = el('table', 'triage-table');
    const head = el('thead'),
      tr = el('tr');
    for (const column of columns) tr.append(el('th', `col-${column.type || 'text'}`, column.label));
    if (layout === 'matrix')
      for (const action of block.actions) tr.append(el('th', 'col-option', action.label));
    else tr.append(el('th', 'col-action', multi ? 'Actions' : 'Action'));
    head.append(tr);
    container.append(head);
  }
  // One definition per filter, shared by the row bar, the filter counts and the visible rows.
  const matches = {
    All: () => true,
    'Needs input': (a) => a.action.untouched || !!a.action.needs_review,
    Modified: (a) => isModified(a.action) || !!a.note.value,
  };
  const empty = el('p', 'triage-empty');
  empty.hidden = true;
  const update = () => {
    for (const { row, node, buttons, syncReview, syncNote } of rows) {
      syncNote?.();
      const a = answer.rows[row.id];
      node.classList.toggle('is-overridden', matches.Modified(a));
      node.classList.toggle('needs-review', !!a.action.needs_review);
      node.hidden = !matches[filter](a);
      syncReview?.(a.action);
      for (const [value, b] of buttons) {
        const state = activeClass(a.action, value);
        b.className = `${b.dataset.base} ${state}`.trim();
        b.setAttribute('aria-checked', String(!!state));
        b.title =
          ctx.readonly || !state
            ? ''
            : state === 'active-ai'
              ? 'Suggested. Click to confirm'
              : 'Click to clear';
      }
    }
    for (const { node, members } of groups) node.hidden = members.every((entry) => entry.node.hidden);
    // Filters say how many rows they hold; an empty one is disabled, and if it empties while active it says so.
    const count = (name) => rows.filter(({ row }) => matches[name](answer.rows[row.id])).length;
    for (const b of toolbar.querySelectorAll('[data-filter]')) {
      const name = b.dataset.filter,
        n = count(name),
        active = name === filter;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
      b.querySelector('.filter-count').textContent = name === 'All' ? '' : String(n);
      b.disabled = !active && n === 0;
    }
    const none = filter !== 'All' && count(filter) === 0;
    container.hidden = none;
    empty.hidden = !none;
    empty.textContent = filter === 'Modified' ? 'No rows changed yet.' : 'Every row has an answer.';
  };
  for (const name of Object.keys(matches)) {
    const b = button(
      '',
      () => {
        filter = name;
        update();
      },
      'btn btn-quiet triage-filter',
    );
    b.dataset.filter = name;
    b.append(el('span', '', name), el('span', 'filter-count'));
    toolbar.append(b);
  }
  // Reset returns rows to the agent's suggestions; a row the agent changed in this revision stays flagged for review.
  const reset = button(
    'Reset',
    () => {
      for (const { row, note } of rows) {
        answer.rows[row.id].action = {
          value: row.default ?? (multi ? [] : null),
          source: row.default === undefined ? 'user_input' : 'ai_default',
          untouched: true,
          ...(row.default !== undefined ? { ai_default: row.default } : {}),
          ...(ctx.review?.[block.id]?.rows?.[row.id] ? { needs_review: true } : {}),
        };
        answer.rows[row.id].note = { value: '', source: 'user_input', untouched: true };
        if (note) note.value = '';
      }
      update();
      ctx.changed();
    },
    'btn btn-quiet triage-reset',
  );
  reset.disabled = !!ctx.readonly;
  toolbar.append(reset);
  // One frame per block: the title and its filters are the header band of the rows' own frame, not a heading, a toolbar and a box.
  const head = el('div', 'block-head');
  if (block.title) head.append(el('h2', 'section-title', block.title));
  head.append(toolbar);
  const frame = el('div', 'block-frame');
  frame.append(head, container, empty);
  section.append(frame);

  function mountRow(row) {
    const buttons = new Map(),
      locked = !!ctx.readonly || !!row.disabled;
    const select = (value) => {
      if (locked) return;
      const field = answer.rows[row.id].action;
      if (multi) toggleMulti(field, value, row.default);
      else setAnswer(field, field.value === value && !field.untouched ? null : value, row.default);
      field.needs_review = false;
      update();
      ctx.changed();
    };
    const control = (action, base, label) => {
      const b = button(label ?? action.label, () => select(action.value), base);
      b.dataset.base = base;
      b.setAttribute('role', multi ? 'checkbox' : 'radio');
      b.dataset.action = action.value;
      b.disabled = locked;
      buttons.set(action.value, b);
      return b;
    };
    const segGroup = () => {
      const group = el('div', 'seg-group');
      group.setAttribute('role', multi ? 'group' : 'radiogroup');
      group.setAttribute('aria-label', `${row.id} action`);
      for (const action of block.actions) group.append(control(action, 'seg-btn'));
      return group;
    };
    let note, noteSlot, rationale, syncReview;
    const syncNote = () =>
      noteSlot?.classList.toggle('open', !!note.value || document.activeElement === note);
    const revealNote = () => {
      if (!note || note.disabled) return;
      noteSlot.classList.add('open');
      note.focus();
    };
    const flagged = !!answer.rows[row.id].action.needs_review || !!ctx.review?.[block.id]?.rows?.[row.id];
    if (block.allow_notes !== false) {
      note = el('input', 'note-input');
      note.type = 'text';
      note.placeholder = row.note_placeholder || block.note_placeholder || 'Add note...';
      note.setAttribute('aria-label', `Note on ${row.id}`);
      note.value = answer.rows[row.id].note.value || '';
      note.disabled = locked;
      // The note lives under the row's title as a quiet "Add note" link that opens into the field,
      // rather than a full-width box on every row.
      noteSlot = el('div', 'row-note');
      const add = button('Add note', () => revealNote(), 'note-add');
      add.disabled = locked;
      noteSlot.append(add, note);
      note.addEventListener('blur', () => syncNote());
      // Enter (with or without ⌘) finishes the note and returns to the row; it never submits the review.
      note.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          note.blur();
          node.focus();
        }
      });
      note.addEventListener('input', () => {
        const field = answer.rows[row.id].note;
        if (note.value) setAnswer(field, note.value, undefined);
        else Object.assign(field, { value: '', source: 'user_input', untouched: true });
        update();
        ctx.changed();
      }); // an emptied note is no note
    }
    if (row.rationale) {
      const body = inline(row.rationale, ctx, 'rationale-body'),
        flip = () => {
          body.hidden = !body.hidden;
          toggle.setAttribute('aria-expanded', String(!body.hidden));
        },
        toggle = button('Rationale', flip, 'rationale-toggle');
      body.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      rationale = { toggle, body, flip };
    }
    // Rationale and the note keep their places on one line; the rationale's text opens on its own line below.
    const auxLine = (withNote) => {
      const aux = el('div', 'row-aux');
      if (rationale) aux.append(rationale.toggle);
      if (withNote) aux.append(noteSlot);
      return rationale ? [aux, rationale.body] : [aux];
    };
    const detail = row.detail ? inline(row.detail, ctx, 'triage-detail') : null;
    let node;
    if (layout === 'list') {
      node = el('div', 'triage-row');
      const info = el('div', 'pr-info'),
        titleLine = el('div', 'pr-title-line'),
        metaLine = el('div', 'pr-meta');
      const cells = Object.entries(row.cells),
        summaryIndex = cells.findIndex(([key]) => key === 'summary');
      // A leading ID-like cell (number/code column, or a bare "#123") sits beside the title in small mono.
      const idLike =
        cells.length > 1 &&
        (['number', 'code'].includes(columns.find((c) => c.key === cells[0][0])?.type) ||
          /^#?\d+$/.test(String(cells[0][1])));
      const titleIndices = summaryIndex > 0 ? [0, summaryIndex] : idLike ? [0, 1] : [0];
      for (const [index, [key, value]] of cells.entries()) {
        const title = titleIndices.includes(index),
          cell = renderCell(
            columns.find((c) => c.key === key),
            value,
            ctx,
            title ? (index === 0 && idLike ? 'pr-num' : 'pr-title') : '',
          );
        if (title) titleLine.append(cell);
        else {
          if (metaLine.childNodes.length) metaLine.append(document.createTextNode(' · '));
          metaLine.append(cell);
        }
      }
      info.append(titleLine);
      if (metaLine.childNodes.length) info.append(metaLine);
      if (detail) info.append(detail);
      if (flagged) syncReview = reviewHint(info, answer.rows[row.id].action);
      if (rationale || noteSlot) info.append(...auxLine(!!noteSlot));
      node.append(info, segGroup());
    } else {
      node = el('tbody', 'triage-row');
      const main = el('tr', 'triage-main');
      for (const column of columns) {
        const td = el('td', `col-${column.type || 'text'}`);
        td.append(renderCell(column, row.cells[column.key], ctx));
        main.append(td);
      }
      if (layout === 'matrix')
        for (const action of block.actions) {
          const td = el('td', 'col-option'),
            b = control(action, 'matrix-opt', ''),
            text = row.options?.[action.value];
          b.setAttribute(
            'aria-label',
            text
              ? `${action.label}: ${String(text)
                  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
                  .replace(/[*_`~]/g, '')}`
              : action.label,
          );
          b.append(el('span', multi ? 'check-box' : 'radio-dot'));
          if (text) b.append(inline(text, ctx, 'matrix-opt-text'));
          td.append(b);
          main.append(td);
        }
      // Table layout: the note sits with the actions it qualifies.
      else {
        const td = el('td', 'col-action');
        td.append(segGroup());
        if (noteSlot) td.append(noteSlot);
        main.append(td);
      }
      node.append(main);
      if (detail || rationale || flagged) {
        const sub = el('tr', 'triage-sub-row'),
          td = el('td'),
          wrap = el('div', 'triage-sub'),
          left = el('div', 'triage-sub-text');
        td.colSpan = span;
        // Under a leading number column, details line up with the title rather than the number.
        if (columns.length > 1 && columns[0].type === 'number') {
          sub.append(el('td', 'col-number'));
          td.colSpan = span - 1;
        }
        if (detail) left.append(detail);
        if (flagged) syncReview = reviewHint(left, answer.rows[row.id].action);
        // Matrix layout: the note follows the row's description, on one line with the rationale.
        const matrixNote = noteSlot && layout === 'matrix';
        if (rationale || matrixNote) left.append(...auxLine(matrixNote));
        wrap.append(left);
        td.append(wrap);
        sub.append(td);
        node.append(sub);
      }
      // A matrix row with nothing under it keeps its note under the row's title cell.
      if (noteSlot && !noteSlot.isConnected && !noteSlot.parentNode)
        (main.querySelector('td:not(.col-number):not(.col-option)') || main.firstChild).append(noteSlot);
    }
    node.dataset.rowId = row.id;
    node.tabIndex = 0;
    syncNote();
    return { row, node, buttons, note, rationale, select, syncReview, syncNote, revealNote };
  }

  for (const [name, members] of grouped(block.rows)) {
    let head;
    if (name) {
      if (layout === 'list') head = el('div', 'triage-group-head', name);
      else {
        head = el('tbody', 'triage-group');
        const tr = el('tr'),
          th = el('th', '', name);
        th.colSpan = span;
        th.scope = 'colgroup';
        tr.append(th);
        head.append(tr);
      }
      container.append(head);
    }
    const entries = members.map(mountRow);
    rows.push(...entries);
    container.append(...entries.map((entry) => entry.node));
    if (head) groups.push({ node: head, members: entries });
  }
  // Links inside a matrix option open the link rather than picking the option.
  container.addEventListener(
    'click',
    (event) => {
      if (event.target.closest('a') && event.target.closest('.matrix-opt')) event.stopPropagation();
    },
    true,
  );

  section.addEventListener('keydown', (event) => {
    if (inputFocus(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    const entry = rows.find((r) => r.node.contains(event.target));
    if (!entry) return;
    const index = rows.indexOf(entry),
      visible = rows.filter((r) => !r.node.hidden),
      indexVisible = visible.indexOf(entry);
    if (['j', 'k', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      visible[
        Math.max(
          0,
          Math.min(visible.length - 1, indexVisible + (['j', 'ArrowDown'].includes(event.key) ? 1 : -1)),
        )
      ].node.focus();
    } else if (event.key === 'n' && entry.note) {
      event.preventDefault();
      entry.revealNote();
    } else if (event.key === 'r' && entry.rationale) {
      event.preventDefault();
      entry.rationale.flip();
    } else {
      const action = block.actions.find((a, i) => a.key === event.key || String(i + 1) === event.key);
      if (action) {
        event.preventDefault();
        entry.select(action.value);
        (
          rows.slice(index + 1).find((r) => !r.node.hidden) || [...rows].reverse().find((r) => !r.node.hidden)
        )?.node.focus();
      }
    }
  });
  update();
  return section;
}
