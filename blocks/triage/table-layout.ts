// `layout: table` and `layout: matrix`: real columns under a header row. In a table the last column holds all the
// actions; in a matrix every action is a column of its own, and a row may give text for each in `options`.
import { el } from '../../web/src/dom.ts';
import { reviewHint } from '../../web/src/answer-ui.ts';
import { columnClass, inlineMarkdown, renderCell, withoutMarkdown } from './cells.ts';
import { extrasLine } from './row-extras.ts';
import type { TriageAction } from './schema.ts';
import type { DrawnRow, RowParts, TriageView } from './view.ts';

const isMatrix = (view: TriageView) => view.layout === 'matrix';
const columnCount = (view: TriageView) =>
  view.columns.length + (isMatrix(view) ? view.block.actions.length : 1);

export function drawContainer(view: TriageView) {
  const table = el('table', 'triage-table');
  const head = el('thead');
  const headRow = el('tr');
  for (const column of view.columns) headRow.append(el('th', columnClass(column), column.label));
  if (isMatrix(view))
    for (const action of view.block.actions) headRow.append(el('th', 'col-option', action.label));
  else headRow.append(el('th', 'col-action', view.multi ? 'Actions' : 'Action'));
  head.append(headRow);
  table.append(head);
  // Links inside a matrix option open the link rather than picking the option.
  table.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      if (target.closest('a') && target.closest('.matrix-opt')) event.stopPropagation();
    },
    true,
  );
  return table;
}

export function drawGroupHead(view: TriageView, name: string) {
  const head = el('tbody', 'triage-group');
  const headRow = el('tr');
  const cell = el('th', '', name);
  cell.colSpan = columnCount(view);
  cell.scope = 'colgroup';
  headRow.append(cell);
  head.append(headRow);
  return head;
}

/** A row is its own <tbody>, so its main line and the line under it hide, hover and focus as one. */
export function drawRow(view: TriageView, parts: RowParts): DrawnRow {
  const { row, note, rationale, detail, flagged } = parts;
  const node = el('tbody', 'triage-row');
  const main = el('tr', 'triage-main');
  for (const column of view.columns) {
    const cell = el('td', columnClass(column));
    // Stacked rows on a phone have no header row, so each cell carries its column's name.
    cell.dataset.label = column.label;
    cell.append(renderCell(column, row.cells[column.key], view.ctx));
    main.append(cell);
  }
  if (isMatrix(view))
    main.append(...view.block.actions.map((action) => drawMatrixOption(view, parts, action)));
  else main.append(drawActionCell(parts));
  node.append(main);

  if (detail || rationale || flagged) {
    const { subRow, syncReview } = drawSubRow(view, parts);
    node.append(subRow);
    return { node, syncReview };
  }
  // A matrix row with nothing under it keeps its note under the row's title cell.
  if (note && isMatrix(view)) {
    const titleCell = main.querySelector('td:not(.col-number):not(.col-option)') || main.firstElementChild;
    titleCell?.append(note.slot);
  }
  return { node, syncReview: null };
}

// Table layout: the note sits with the actions it qualifies.
function drawActionCell({ note, actionGroup }: RowParts) {
  const cell = el('td', 'col-action');
  cell.append(actionGroup());
  if (note) cell.append(note.slot);
  return cell;
}

function drawMatrixOption(view: TriageView, { row, optionButton }: RowParts, action: TriageAction) {
  const cell = el('td', 'col-option');
  const option = optionButton(action, 'matrix-opt', '');
  const text = row.options?.[action.value];
  option.setAttribute('aria-label', text ? `${action.label}: ${withoutMarkdown(text)}` : action.label);
  option.append(el('span', view.multi ? 'check-box' : 'radio-dot'));
  option.append(el('span', 'matrix-opt-label', action.label));
  if (text) option.append(inlineMarkdown(text, view.ctx, 'matrix-opt-text'));
  cell.append(option);
  return cell;
}

/** The full-width line under a row, for its detail, review hint and rationale. */
function drawSubRow(view: TriageView, { note, rationale, detail, flagged, actionAnswer }: RowParts) {
  const subRow = el('tr', 'triage-sub-row');
  const cell = el('td');
  const wrap = el('div', 'triage-sub');
  const text = el('div', 'triage-sub-text');
  cell.colSpan = columnCount(view);
  // Under a leading number column, details line up with the title rather than the number.
  if (view.columns.length > 1 && view.columns[0].type === 'number') {
    subRow.append(el('td', 'col-number'));
    cell.colSpan = columnCount(view) - 1;
  }
  if (detail) text.append(detail);
  const syncReview = flagged ? reviewHint(text, actionAnswer) : null;
  // Matrix layout: the note follows the row's description, on one line with the rationale.
  const matrixNote = isMatrix(view) ? note : null;
  if (rationale || matrixNote) text.append(...extrasLine(rationale, matrixNote));
  wrap.append(text);
  cell.append(wrap);
  subRow.append(cell);
  return { subRow, syncReview };
}
