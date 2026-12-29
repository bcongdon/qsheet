// A table of values to check and correct. `value` is the whole table as it now stands; `changes` lists what the user
// corrected and `unchecked` the cells the agent was unsure of that they left alone.
import { answerField, equal } from '../../core/answers.ts';
import { acceptField, carryField, defineBlock, type ValueAnswer } from '../../core/block.ts';
import type { Check } from '../../core/check.ts';
import { badRequest } from '../../core/errors.ts';
import { readNumber } from '../../core/numbers.ts';
import type { Block } from '../../core/types.ts';

/** What a table's values may come to as JSON. An answer holds them twice, and a request may be 4 MB. */
const MAX_TABLE_CHARACTERS = 500_000;

export type CellValue = string | number | boolean | null;
/** `{ [row id]: { [column key]: value } }` */
export type TableValue = Record<string, Record<string, CellValue>>;

export interface TableColumn {
  key: string;
  label: string;
  type?: 'text' | 'number';
  /** Numbers only: how many decimals to show at least, as in 71.50. */
  decimals?: number;
}

export interface TableRow {
  id: string;
  cells: Record<string, CellValue>;
  /** Columns the agent isn't sure it read right. */
  unsure?: string[];
}

export interface TableBlock extends Block {
  prompt: string;
  columns: TableColumn[];
  rows: TableRow[];
}

export interface CellPlace {
  row: string;
  column: string;
}

export interface TableAnswer extends ValueAnswer<TableValue> {
  /** The unsure cells the user said are right, by `cellKey`. A mapping, so that two tabs' answers can be merged. */
  checked: Record<string, true>;
  changes: (CellPlace & { from: CellValue; to: CellValue })[];
  unchecked: CellPlace[];
}

export const cellKey = (row: string, column: string) => `${row}/${column}`;

/** The table as the agent read it. */
export const suggestedTable = (block: TableBlock): TableValue =>
  Object.fromEntries(
    block.rows.map((row) => [
      row.id,
      Object.fromEntries(block.columns.map(({ key }) => [key, row.cells[key] ?? null])),
    ]),
  );

/** Every cell with the agent's value. */
const cellsOf = (block: TableBlock) =>
  block.rows.flatMap((row) =>
    block.columns.map((column) => ({
      row: row.id,
      column: column.key,
      from: row.cells[column.key] ?? null,
      isUnsure: !!row.unsure?.includes(column.key),
    })),
  );

/** What follows from the value: the corrections, and which unsure cells are still open. */
export function describeTable(block: TableBlock, value: TableValue, checked: TableAnswer['checked']) {
  const cells = cellsOf(block).map((cell) => ({ ...cell, to: value[cell.row][cell.column] }));
  const isChanged = ({ from, to }: (typeof cells)[number]) => from !== to;
  return {
    changes: cells.filter(isChanged).map(({ row, column, from, to }) => ({ row, column, from, to })),
    unchecked: cells
      .filter((cell) => cell.isUnsure && !isChanged(cell))
      .filter(({ row, column }) => !checked[cellKey(row, column)])
      .map(({ row, column }) => ({ row, column })),
  };
}

/** `checked` for every unsure cell that passes `test`. */
export const checkUnsure = (
  block: TableBlock,
  test: (key: string, place: CellPlace) => boolean = () => true,
): TableAnswer['checked'] =>
  Object.fromEntries(
    cellsOf(block)
      .filter((cell) => cell.isUnsure && test(cellKey(cell.row, cell.column), cell))
      .map(({ row, column }) => [cellKey(row, column), true]),
  );

/** A value as the table shows it. Never rounds: a decimal the agent read is there to be checked. */
export function cellText(value: CellValue, { decimals = 0 }: TableColumn): string {
  const text = String(value ?? '');
  if (typeof value !== 'number' || !decimals || text.includes('e')) return text;
  const [whole, fraction = ''] = text.split('.');
  return `${whole}.${fraction.padEnd(decimals, '0')}`;
}

/** The value of a cell the user typed in: a number where the agent had one or the column says so, if it reads as one. */
export function readCell(text: string, column: TableColumn, before: CellValue): CellValue {
  const trimmed = text.trim();
  if (trimmed === cellText(before, column).trim()) return before;
  if (!trimmed) return null;
  if (column.type === 'number' || typeof before === 'number') return readNumber(trimmed) ?? trimmed;
  if (typeof before === 'boolean' && ['true', 'false'].includes(trimmed)) return trimmed === 'true';
  return trimmed;
}

const isCell = (value: unknown): value is CellValue =>
  value === null ||
  ['string', 'boolean'].includes(typeof value) ||
  (typeof value === 'number' && Number.isFinite(value));

/** Exactly the block's rows and columns, each with a plain value. */
function isTable(block: TableBlock, value: unknown): value is TableValue {
  const suggested = suggestedTable(block);
  const sameKeys = (a: object, b: unknown) =>
    !!b && typeof b === 'object' && equal(Object.keys(a).sort(), Object.keys(b).sort());
  if (!sameKeys(suggested, value)) return false;
  return Object.entries(value as TableValue).every(
    ([id, cells]) => sameKeys(suggested[id], cells) && Object.values(cells).every(isCell),
  );
}

function validateRow(row: TableRow, block: TableBlock, check: Check) {
  check.mapping(row, 'cells', 'Missing or invalid cells.', 'Add cells: { total: 38.20 }.');
  const keys = block.columns.map((column) => column.key);
  for (const [key, value] of Object.entries(row.cells)) {
    if (!keys.includes(key))
      check.fail('cells', `Row ${row.id} has a cell without a column: ${key}.`, `Use ${keys.join(', ')}.`);
    if (!isCell(value))
      check.fail('cells', `Invalid cell ${key} on row ${row.id}.`, 'Use text, a number, or true or false.');
  }
  if (row.unsure === undefined) return;
  check.list(row, 'unsure');
  if (!row.unsure.every((key) => keys.includes(key)))
    check.fail('unsure', `Unknown column in unsure on row ${row.id}.`, `Use ${keys.join(', ')}.`);
}

/** The new table with the corrections the user made to the old one. */
function applyChanges(oldBlock: TableBlock, block: TableBlock, answer: TableAnswer): TableValue {
  const value = suggestedTable(block);
  const before = suggestedTable(oldBlock);
  for (const { row, column } of cellsOf(block)) {
    const corrected = answer.value?.[row]?.[column];
    if (corrected !== undefined && before[row] && corrected !== before[row][column])
      value[row][column] = corrected;
  }
  return value;
}

export default defineBlock<TableBlock, TableAnswer>({
  type: 'table',

  example: `id: receipts
prompt: What I read from your receipts
columns:
  - { key: shop, label: Shop }
  - { key: total, label: Total, type: number, decimals: 2 }
rows:
  - { id: r1, cells: { shop: Corner Hardware, total: 38.20 } }
  - { id: r2, cells: { shop: Blue Door Cafe, total: 71.50 }, unsure: [total] }`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'columns');
    check.uniqueIds(block.columns, 'key', 'column');
    for (const column of block.columns) {
      check.text(column, 'label');
      check.oneOf(column, 'type', ['text', 'number']);
      const { decimals = 0 } = column;
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10)
        check.fail('decimals', `Invalid decimals on column ${column.key}.`, 'Use a whole number, such as 2.');
    }
    check.list(block, 'rows');
    check.uniqueIds(block.rows, 'id', 'row');
    for (const row of block.rows) validateRow(row, block, check);
    if (JSON.stringify(suggestedTable(block)).length > MAX_TABLE_CHARACTERS)
      check.fail(
        'rows',
        'The table is too large to send back.',
        'Split it, or leave out what needs no checking.',
      );
    if (block.default !== undefined)
      check.fail('default', 'A table has no default.', 'Put the values you read in the cells.');
  },

  initialAnswer(block) {
    const value = suggestedTable(block);
    return {
      ...answerField(value, suggestedTable(block)),
      checked: {},
      ...describeTable(block, value, {}),
    };
  },

  isValidValue: isTable,

  isAnswered: (_block, answer) => !!answer && (!answer.untouched || !answer.unchecked?.length),

  acceptAnswer(block, answer) {
    if (!isTable(block, answer.value)) throw badRequest(`Invalid table for ${block.id}`);
    const checked = checkUnsure(block, (key) => answer.checked?.[key] === true);
    const accepted = acceptField(answer, suggestedTable(block));
    return { ...accepted, checked, ...describeTable(block, accepted.value, checked) };
  },

  carryAnswer({ oldBlock, block, answer, fresh, revision }) {
    const suggested = suggestedTable(block);
    const value = applyChanges(oldBlock, block, answer);
    const carried = carryField({
      before: oldBlock,
      after: { sig: block.sig, default: suggested },
      prior: { ...answer, value },
      fresh,
      isValid: () => true,
      revision,
    });
    // Saying a value is right doesn't cover the value that replaced it.
    const before = suggestedTable(oldBlock);
    const checked = checkUnsure(
      block,
      (key, { row, column }) => !!answer.checked?.[key] && before[row]?.[column] === suggested[row][column],
    );
    return { ...carried, checked, ...describeTable(block, carried.value, checked) };
  },

  summarize(id, answer, summary) {
    const place = ({ row, column }: CellPlace) => [id, row, column].map(summary.code).join(' / ');
    if (!answer.changes.length) summary.answer(summary.code(id), { ...answer, value: 'no corrections' });
    for (const change of answer.changes)
      summary.answer(place(change), {
        value: change.to,
        source: 'user_override',
        untouched: false,
        ai_default: change.from,
      });
    for (const cell of answer.unchecked)
      summary.answer(`${place(cell)}, which you were unsure of`, {
        value: answer.value[cell.row][cell.column],
        source: 'ai_default',
        untouched: true,
      });
  },
});
