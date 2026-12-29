// A list of rows, each needing an action. The answer is `{ rows: { [row id]: { action, note } } }`, with
// `action` and `note` both attributed fields; core/action-rows.ts has the rules for it.
import { actionRows, type ActionRow } from '../../core/action-rows.ts';
import type { ActionRowAnswer, ActionRowsAnswer } from '../../core/action-rows.ts';
import { defineBlock, isPick } from '../../core/block.ts';
import type { Check } from '../../core/check.ts';
import type { Block } from '../../core/types.ts';

export interface TriageAction {
  value: string;
  label: string;
  tone?: 'positive' | 'neutral' | 'warn' | 'danger';
  /** Picks this action from the keyboard. Actions are also picked by their number. */
  key?: string;
}

export type CellType = 'text' | 'markdown' | 'link' | 'badge' | 'number' | 'code';

export interface TriageColumn {
  key: string;
  label: string;
  type?: CellType;
}

export interface TriageRow extends ActionRow {
  /** The row's values by column key. */
  cells: Record<string, unknown>;
  /** A subheading to put the row under. */
  group?: string;
  /** Markdown under the row. */
  detail?: string;
  rationale?: string;
  /** Matrix layout: text for an action's column, by action value. */
  options?: Record<string, string>;
  /** Names the row for screen readers, in place of its ID. */
  title?: string;
  note_placeholder?: string;
}

export interface TriageBlock extends Block {
  /** Authors may write an action as plain text; `validate` turns it into an object. */
  actions: TriageAction[];
  rows: TriageRow[];
  columns?: TriageColumn[];
  selection?: 'single' | 'multi';
  layout?: 'list' | 'table' | 'matrix';
  title?: string;
  allow_notes?: boolean;
  note_placeholder?: string;
}

export type TriageRowAnswer = ActionRowAnswer;
export type TriageAnswer = ActionRowsAnswer;

const isMulti = (block: TriageBlock) => block.selection === 'multi';
const actionValues = (block: TriageBlock) => block.actions.map((action) => action.value);
const isValidValue = (block: TriageBlock, value: unknown) =>
  isPick(value, actionValues(block), isMulti(block));

function validateActions(block: TriageBlock, check: Check) {
  for (const action of block.actions) {
    check.text(action, 'label');
    check.oneOf(action, 'tone', ['positive', 'neutral', 'warn', 'danger']);
  }
}

function validateColumns(block: TriageBlock, columns: TriageColumn[], check: Check) {
  check.list(block, 'columns');
  check.uniqueIds(columns, 'key', 'column');
  for (const column of columns) {
    check.text(column, 'label');
    check.oneOf(column, 'type', ['text', 'markdown', 'link', 'badge', 'number', 'code']);
  }
}

function validateRow(row: TriageRow, block: TriageBlock, check: Check) {
  check.mapping(row, 'cells', 'Missing or invalid cells.', 'Add cells: { summary: "..." }.');
  check.defaultWithin(row, actionValues(block), isMulti(block));
  for (const key of ['group', 'detail', 'rationale'] as const) {
    if (row[key] !== undefined && typeof row[key] !== 'string')
      check.fail(key, `Invalid ${key} on row ${row.id}.`, `Set ${key} to a string.`);
  }
  if (row.options !== undefined) validateRowOptions(row, row.options, block, check);
}

function validateRowOptions(
  row: TriageRow,
  options: Record<string, string>,
  block: TriageBlock,
  check: Check,
) {
  check.mapping(
    row,
    'options',
    `Invalid options on row ${row.id}.`,
    'Map action values to cell text, e.g. options: { apply: "Tue 8am" }.',
  );
  const actions = actionValues(block);
  const unknown = Object.keys(options).find((key) => !actions.includes(key));
  if (unknown !== undefined)
    check.fail(
      'options',
      `Unknown action "${unknown}" in options on row ${row.id}.`,
      `Use action values: ${actions.join(', ')}.`,
    );
}

export default defineBlock<TriageBlock, TriageAnswer>({
  type: 'triage',

  example: `id: queue
actions: [merge, hold]
rows:
  - { id: pr-1, cells: { summary: Fix the login redirect }, default: merge }
  - { id: pr-2, cells: { summary: Drop Node 20 } }`,

  validate(block, check) {
    check.list(block, 'actions');
    check.list(block, 'rows');
    block.actions = block.actions.map((action) =>
      typeof action === 'string' ? { value: action, label: action } : action,
    );
    check.uniqueIds(block.actions, 'value', 'action');
    check.uniqueIds(block.rows, 'id', 'row');
    validateActions(block, check);
    check.oneOf(block, 'selection', ['single', 'multi']);
    check.oneOf(block, 'layout', ['list', 'table', 'matrix']);
    if (block.columns !== undefined) validateColumns(block, block.columns, check);
    for (const row of block.rows) validateRow(row, block, check);
    block.allow_notes ??= true;
  },

  signedParts: (block) =>
    block.rows.map((row) => ({
      part: row,
      content: {
        cells: row.cells,
        actions: block.actions,
        selection: block.selection,
        // Left out when absent, so rows keep the signature they had before `options` existed.
        ...(row.options ? { options: row.options } : {}),
      },
    })),

  ...actionRows<TriageBlock>({
    rowsOf: (block) => block.rows,
    isValidAction: isValidValue,
    noAction: (block) => (isMulti(block) ? [] : null),
  }),
});
