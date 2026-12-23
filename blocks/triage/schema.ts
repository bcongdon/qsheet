// A list of rows, each needing an action. The answer is `{ rows: { [row id]: { action, note } } }`, with
// `action` and `note` both attributed fields. Rows are signed one by one, so editing one leaves the other
// answers alone.
import { answerField, isEmpty, type Picked } from '../../core/answers.ts';
import { acceptField, carryField, defineBlock, isPick } from '../../core/block.ts';
import type { Check } from '../../core/check.ts';
import { badRequest } from '../../core/errors.ts';
import type { Answer, AnswerField, Block } from '../../core/types.ts';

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

export interface TriageRow {
  id: string;
  /** The row's values by column key. */
  cells: Record<string, unknown>;
  /** Changes when the row does. See cli/signature.ts. */
  sig?: string;
  default?: Picked;
  disabled?: boolean;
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

export interface TriageRowAnswer {
  action: AnswerField<Picked>;
  note: AnswerField<string>;
}

export interface TriageAnswer extends Answer {
  rows: Record<string, TriageRowAnswer>;
}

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

// What a missing action amounts to: `acceptField` works the rest out afresh.
const MISSING_ACTION: AnswerField<Picked> = { value: null, source: 'user_input', untouched: false };

function acceptRow(block: TriageBlock, row: TriageRow, submitted: TriageRowAnswer | undefined) {
  const name = `${block.id}/${row.id}`;
  if (!submitted || !isValidValue(block, submitted.action?.value))
    throw badRequest(`Invalid action for ${name}`);
  if (!submitted.note || typeof submitted.note.value !== 'string')
    throw badRequest(`Invalid note for ${name}`);
  return {
    ...submitted,
    action: acceptField(submitted.action ?? MISSING_ACTION, row.default),
    note: acceptField(submitted.note, undefined),
  };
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

  initialAnswer(block) {
    const initialRow = (row: TriageRow): TriageRowAnswer => ({
      action: answerField(row.default ?? (isMulti(block) ? [] : null), row.default),
      note: answerField('', undefined),
    });
    return { rows: Object.fromEntries(block.rows.map((row) => [row.id, initialRow(row)])) };
  },

  isValidValue,

  isAnswered: (block, answer) =>
    block.rows.every((row) => row.disabled || !isEmpty(answer?.rows[row.id]?.action.value)),

  acceptAnswer(block, answer) {
    const rows = { ...answer.rows };
    for (const row of block.rows) rows[row.id] = acceptRow(block, row, rows[row.id]);
    if (Object.keys(rows).length > block.rows.length) throw badRequest(`Unknown response row in ${block.id}`);
    return { ...answer, rows };
  },

  carryAnswer({ oldBlock, block, answer, fresh, revision }) {
    const rows = { ...fresh.rows };
    for (const row of block.rows) {
      const oldRow = oldBlock.rows.find((candidate) => candidate.id === row.id);
      const prior = answer.rows?.[row.id];
      if (!oldRow || !prior) continue;
      rows[row.id] = {
        action: carryField({
          before: oldRow,
          after: row,
          prior: prior.action,
          fresh: fresh.rows[row.id].action,
          isValid: (value) => isValidValue(block, value),
          revision,
        }),
        // A note is the user's own words, so it stays whatever happens to the row.
        note: { ...fresh.rows[row.id].note, ...prior.note },
      };
    }
    return { ...fresh, rows };
  },

  fields: (answer) => Object.values(answer.rows).flatMap((row) => [row.action, row.note]),

  reviewedParts: (answer) =>
    Object.fromEntries(Object.entries(answer.rows).map(([id, row]) => [id, row.action])),

  summarize(id, answer, summary) {
    for (const [rowId, row] of Object.entries(answer.rows))
      summary.answer(`${summary.code(id)} / ${summary.code(rowId)}`, row.action, row.note?.value);
  },
});
