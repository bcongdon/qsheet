// A table whose every cell is a text field that looks like text. A cell the agent wasn't sure of is marked until the
// user changes it or says it is right with Enter.
import { el } from '../../web/src/dom.ts';
import { setAnswer } from '../../core/answers.ts';
import { answerFoot, blockSection, growingField, resetAnswer, reviewHint } from '../../web/src/answer-ui.ts';
import type { ViewContext } from '../../web/src/types.ts';
import schema, { cellKey, cellText, checkUnsure, describeTable, readCell, suggestedTable } from './schema.ts';
import type { CellValue, TableAnswer, TableBlock, TableColumn, TableRow } from './schema.ts';

interface Cell {
  row: TableRow;
  column: TableColumn;
  suggested: CellValue;
  isUnsure: boolean;
  node: HTMLElement;
  field: ReturnType<typeof growingField> | null;
  sync(): void;
}

export function mount(block: TableBlock, answer: TableAnswer, ctx: ViewContext): HTMLElement {
  const suggested = suggestedTable(block);
  const rowNodes = block.rows.map(() => el('tr'));
  const cells = block.rows.map((row, index) => block.columns.map((column) => drawCell(row, column, index)));

  const foot = answerFoot(ctx, { keepLabel: 'Keep these values', keep, reset });
  const section = blockSection(block, 'table-block', { wide: true });
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(drawTable());
  if (foot) section.append(foot);
  const syncReview = reviewHint(section, answer);
  // Another tab's answers may have been merged into this one, so don't go by what it says about itself.
  Object.assign(answer, describeTable(block, answer.value, answer.checked));
  update();
  return section;

  function drawTable() {
    const table = el('table', 'values-table');
    table.setAttribute('aria-label', block.prompt);
    const columns = el('colgroup');
    // Set once from the agent's values, so that typing never moves a column.
    const widths = block.columns.map((column) => {
      const lengths = block.rows.map((row) => cellText(row.cells[column.key] ?? null, column).length);
      return Math.min(40, Math.max(6, column.label.length, ...lengths) + 3);
    });
    const total = widths.reduce((sum, width) => sum + width, 0);
    for (const width of widths) {
      const node = el('col');
      node.style.width = `${(100 * width) / total}%`;
      columns.append(node);
    }
    const headRow = el('tr');
    for (const column of block.columns) {
      const head = el('th', columnClass(column), column.label);
      head.scope = 'col';
      headRow.append(head);
    }
    const head = el('thead');
    head.append(headRow);
    const body = el('tbody');
    for (const [index, row] of rowNodes.entries()) {
      row.append(...cells[index].map((cell) => cell.node));
      body.append(row);
    }
    table.append(columns, head, body);
    table.style.setProperty('--table-width', `${Math.min(110, total)}ch`);
    const scroller = el('div', 'values-scroller');
    scroller.append(table);
    return scroller;
  }

  function drawCell(row: TableRow, column: TableColumn, rowIndex: number): Cell {
    const before = suggested[row.id][column.key];
    const isUnsure = !!row.unsure?.includes(column.key);
    const node = el('td', columnClass(column));
    node.dataset.label = column.label;
    node.classList.toggle('was-unsure', isUnsure);
    const value = cellText(answer.value[row.id][column.key], column);
    const label = `${column.label}, row ${rowIndex + 1}`;
    const field = ctx.readonly
      ? null
      : growingField('cell-field', {
          label,
          placeholder: '',
          value,
          onInput: (text) => record(row, column, readCell(text, column, before)),
          onEnter() {
            confirm(row, column);
            cells[rowIndex + 1]?.[block.columns.indexOf(column)].field?.input.focus();
          },
        });
    node.append(field ? field.node : el('div', 'cell-field cell-text', value));

    function sync() {
      const current = answer.value[row.id][column.key];
      const isChanged = current !== before;
      const isOpen = isUnsure && !isChanged && !answer.checked[cellKey(row.id, column.key)];
      node.classList.toggle('is-changed', isChanged);
      node.classList.toggle('is-unsure', isOpen);
      node.title = isChanged ? `Was: ${cellText(before, column) || 'blank'}` : '';
      if (isOpen) node.title = 'The agent isn’t sure of this one. Change it, or press Enter if it’s right.';
      field?.input.setAttribute('aria-label', isOpen ? `${label}, not sure` : label);
    }
    return { row, column, suggested: before, isUnsure, node, field, sync };
  }

  function record(row: TableRow, column: TableColumn, value: CellValue) {
    const next = structuredClone(answer.value);
    next[row.id][column.key] = value;
    changed(next);
  }

  function confirm(row: TableRow, column: TableColumn) {
    if (row.unsure?.includes(column.key)) answer.checked[cellKey(row.id, column.key)] = true;
    changed();
  }

  /** The table is right as it stands, with the cells the agent wasn't sure of. */
  function keep() {
    answer.checked = checkUnsure(block);
    changed();
  }

  function reset() {
    const fresh = schema.initialAnswer(block);
    resetAnswer(answer, fresh, !!ctx.review[block.id]);
    for (const cell of cells.flat()) cell.field?.setText(cellText(cell.suggested, cell.column));
    update();
    ctx.changed();
  }

  function changed(value = answer.value) {
    setAnswer(answer, value, suggested);
    Object.assign(answer, describeTable(block, value, answer.checked));
    answer.needs_review = false;
    update();
    ctx.changed();
  }

  function update() {
    for (const cell of cells.flat()) cell.sync();
    section.classList.toggle('is-overridden', answer.changes.length > 0);
    syncReview();
  }
}

const columnClass = (column: TableColumn) => (column.type === 'number' ? 'is-number' : '');
