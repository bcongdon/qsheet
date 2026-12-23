// `layout: list` (the default): each row is a title line and a line of details, with the actions at the right.
import { el } from '../../web/src/dom.ts';
import { reviewHint } from '../../web/src/answer-ui.ts';
import { renderCell } from './cells.ts';
import { extrasLine } from './row-extras.ts';
import type { TriageColumn, TriageRow } from './schema.ts';
import type { DrawnRow, RowParts, TriageView } from './view.ts';

export const drawContainer = () => el('div', 'triage-list');

export const drawGroupHead = (_view: TriageView, name: string) => el('div', 'triage-group-head', name);

export function drawRow(view: TriageView, parts: RowParts): DrawnRow {
  const { row, note, rationale, detail, flagged, actionAnswer, actionGroup } = parts;
  const node = el('div', 'triage-row');
  const info = el('div', 'pr-info');
  const { titleLine, metaLine } = drawCells(view, row);

  info.append(titleLine);
  if (metaLine.childNodes.length) info.append(metaLine);
  if (detail) info.append(detail);
  const syncReview = flagged ? reviewHint(info, actionAnswer) : null;
  if (rationale || note) info.append(...extrasLine(rationale, note));

  node.append(info, actionGroup());
  return { node, syncReview };
}

/** Splits the row's cells between the title line and the "a · b · c" line under it. */
function drawCells(view: TriageView, row: TriageRow) {
  const titleLine = el('div', 'pr-title-line');
  const metaLine = el('div', 'pr-meta');
  const cells = Object.entries(row.cells);
  const columnFor = (key: string) => view.columns.find((column) => column.key === key);

  const hasId = startsWithId(cells, columnFor);
  const summaryIndex = cells.findIndex(([key]) => key === 'summary');
  let titleIndices = [0];
  if (summaryIndex > 0) titleIndices = [0, summaryIndex];
  else if (hasId) titleIndices = [0, 1];

  for (const [index, [key, value]] of cells.entries()) {
    if (titleIndices.includes(index)) {
      const className = index === 0 && hasId ? 'pr-num' : 'pr-title';
      titleLine.append(renderCell(columnFor(key), value, view.ctx, className));
      continue;
    }
    if (metaLine.childNodes.length) metaLine.append(' · ');
    metaLine.append(renderCell(columnFor(key), value, view.ctx));
  }
  return { titleLine, metaLine };
}

// A leading ID-like cell (number/code column, or a bare "#123") sits beside the title in small mono.
function startsWithId(cells: [string, unknown][], columnFor: (key: string) => TriageColumn | undefined) {
  if (cells.length < 2) return false;
  const [key, value] = cells[0];
  return ['number', 'code'].includes(columnFor(key)?.type ?? '') || /^#?\d+$/.test(String(value));
}
