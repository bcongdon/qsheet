// A list of items, each needing one of the same few actions, with an optional note per row.
// Rows may carry a `group` (rendered as a subheading; rows cluster by first appearance), a markdown `detail` line
// and a `rationale`. This file puts the block together:
//   row.ts           one row's answer, buttons and note
//   row-extras.ts    the rationale, and the line it shares with the note
//   list-layout.ts   where a row's parts go: `list`
//   table-layout.ts  where a row's parts go: `table` and `matrix`
//   cells.ts         columns and cell types
//   filters.ts       All / Needs input / Modified
import { el, button } from '../../web/src/dom.ts';
import { blockSection, type reviewHint } from '../../web/src/answer-ui.ts';
import type { Picked } from '../../core/answers.ts';
import type { AnswerField } from '../../core/types.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { columnsOf } from './cells.ts';
import { createFilters } from './filters.ts';
import { createRow } from './row.ts';
import { rowShortcuts } from '../../web/src/row-shortcuts.ts';
import type { TriageRowEntry } from './row.ts';
import type { RowNote } from '../../web/src/row-note.ts';
import type { Rationale } from './row-extras.ts';
import type { TriageAction, TriageAnswer, TriageBlock, TriageColumn, TriageRow } from './schema.ts';
import * as listLayout from './list-layout.ts';
import * as tableLayout from './table-layout.ts';

/** What the rows and layouts need to know about the block. Nothing changes it after it is made. */
export interface TriageView {
  block: TriageBlock;
  answer: TriageAnswer;
  ctx: ViewContext;
  layout: 'list' | 'table' | 'matrix';
  multi: boolean;
  columns: TriageColumn[];
  /** Did the agent change this row in this revision, whatever has been answered since? */
  arrivedFlagged(row: TriageRow): boolean;
  /** Call after changing the answer. */
  changed(): void;
}

/** What a layout is given to place for one row. */
export interface RowParts {
  row: TriageRow;
  note: RowNote | null;
  rationale: Rationale | null;
  detail: HTMLElement | null;
  /** Whether to keep a place for the review hint. */
  flagged: boolean;
  actionAnswer: AnswerField<Picked>;
  /** The button for one action. A layout that passes no `text` adds its own contents. */
  optionButton(action: TriageAction, baseClass: string, text: string): HTMLButtonElement;
  /** All the actions as one segmented control. */
  actionGroup(): HTMLElement;
}

/** The row's element and, if it showed a review hint, the function that updates it. */
export interface DrawnRow {
  node: HTMLElement;
  syncReview: ReturnType<typeof reviewHint> | null;
}

/** What list-layout.ts and table-layout.ts both export: where a row's parts go. */
export interface TriageLayout {
  drawContainer(view: TriageView): HTMLElement;
  drawGroupHead(view: TriageView, name: string): HTMLElement;
  drawRow(view: TriageView, parts: RowParts): DrawnRow;
}

const LAYOUTS: Record<TriageView['layout'], TriageLayout> = {
  list: listLayout,
  table: tableLayout,
  matrix: tableLayout,
};

export const questionNote = 'Add note on the whole list';

export function mount(block: TriageBlock, answer: TriageAnswer, ctx: ViewContext): HTMLElement {
  const view: TriageView = {
    block,
    answer,
    ctx,
    layout: block.layout || 'list',
    multi: block.selection === 'multi',
    columns: columnsOf(block),
    arrivedFlagged(row) {
      const flags = ctx.review?.[block.id];
      return typeof flags === 'object' && !!flags.rows?.[row.id];
    },
    changed() {
      update();
      ctx.changed();
    },
  };
  const layout = LAYOUTS[view.layout];

  const container = layout.drawContainer(view);
  const entries: TriageRowEntry[] = []; // every row, in display order
  const groups: { head: HTMLElement; members: TriageRowEntry[] }[] = []; // each subheading and the rows under it
  for (const [name, rows] of groupRows(block.rows)) {
    const members = rows.map((row) => createRow(view, row, layout.drawRow));
    if (name) {
      const head = layout.drawGroupHead(view, name);
      container.append(head);
      groups.push({ head, members });
    }
    container.append(...members.map((entry) => entry.node));
    entries.push(...members);
  }
  const emptyNote = el('p', 'triage-empty');

  const filters = createFilters(update);
  const resetButton = button('Reset', reset, 'btn btn-quiet triage-reset');
  resetButton.disabled = !!ctx.readonly;
  const toolbar = el('div', 'triage-filters');
  toolbar.append(...filters.buttons, resetButton);

  // One frame per block: the title and its filters are the header band of the rows' own frame, not a heading, a toolbar and a box.
  const head = el('div', 'block-head');
  if (block.title) head.append(el('h2', 'section-title', block.title));
  head.append(toolbar);
  const frame = el('div', 'block-frame');
  frame.append(head, container, emptyNote);
  const section = blockSection(block, `triage-block triage-layout-${view.layout}`, {
    wide: true,
    marksParts: true,
  });
  section.append(frame);
  section.addEventListener('keydown', rowShortcuts(entries, block.actions));
  update();
  return section;

  /** Brings every row, subheading and filter in line with the answer. */
  function update() {
    for (const entry of entries) entry.sync(filters.shows(entry.getAnswer()));
    for (const group of groups) group.head.hidden = group.members.every((entry) => entry.node.hidden);
    const { isEmpty, emptyMessage } = filters.sync(entries.map((entry) => entry.getAnswer()));
    container.hidden = isEmpty;
    emptyNote.hidden = !isEmpty;
    emptyNote.textContent = emptyMessage;
  }

  function reset() {
    for (const { row, note } of entries) {
      answer.rows[row.id].action = suggestedAction(row, view);
      answer.rows[row.id].note = { value: '', source: 'user_input', untouched: true };
      note?.clear();
    }
    view.changed();
  }
}

// Reset returns rows to the agent's suggestions; a row the agent changed in this revision stays flagged for review.
function suggestedAction(row: TriageRow, view: TriageView): AnswerField<Picked> {
  const hasSuggestion = row.default !== undefined;
  return {
    value: row.default ?? (view.multi ? [] : null),
    source: hasSuggestion ? 'ai_default' : 'user_input',
    untouched: true,
    ...(hasSuggestion ? { ai_default: row.default } : {}),
    ...(view.arrivedFlagged(row) ? { needs_review: true } : {}),
  };
}

/** [name, rows] pairs in order of first appearance. Rows without a group share the name ''. */
function groupRows(rows: TriageRow[]) {
  const groups = new Map<string, TriageRow[]>();
  for (const row of rows) {
    const name = row.group ?? '';
    let members = groups.get(name);
    if (!members) groups.set(name, (members = []));
    members.push(row);
  }
  return [...groups.entries()];
}
