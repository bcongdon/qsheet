// The author's data for a row: which columns there are, and how one cell of each type is drawn.
import { el } from '../../web/src/dom.ts';
import { linkOut, renderInline } from '../../web/src/markdown.ts';
import type { ViewContext } from '../../web/src/types.ts';
import type { TriageBlock, TriageColumn } from './schema.ts';

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The author's columns, or one per key found in the rows if they didn't list any. */
export function columnsOf(block: TriageBlock): TriageColumn[] {
  if (block.columns) return block.columns;
  const keys = new Set(block.rows.flatMap((row) => Object.keys(row.cells)));
  return [...keys].map((key) => ({ key, label: capitalize(key) }));
}

export const columnClass = (column: TriageColumn) => `col-${column.type || 'text'}`;

/** `column` may be undefined: a row can hold a cell the author gave no column for. */
export function renderCell(
  column: TriageColumn | undefined,
  value: unknown,
  ctx: ViewContext,
  className = '',
): HTMLElement {
  const type = column?.type || 'text';
  const cell = el('span', `cell cell-${type} ${className}`.trim());
  if (value === undefined || value === null || value === '') return cell;
  const text = String(value);
  switch (type) {
    case 'link': {
      const link = el('a', '', text);
      link.href = text;
      cell.append(linkOut(link));
      break;
    }
    case 'code':
      cell.append(el('code', '', text));
      break;
    case 'number':
    case 'badge': // the cell itself carries .cell-badge
      cell.textContent = text;
      break;
    default:
      appendInline(cell, text, ctx);
  }
  return cell;
}

/** A div of inline Markdown. */
export function inlineMarkdown(text: string, ctx: ViewContext, className: string): HTMLElement {
  const node = el('div', className);
  appendInline(node, text, ctx);
  return node;
}

// Rendering is asynchronous (code and math engines load on demand), so the text arrives shortly after the node.
function appendInline(node: HTMLElement, text: string, ctx: ViewContext) {
  renderInline(text, ctx.boot).then((rendered) => node.append(...rendered.childNodes));
}

/** Keeps a link's text and drops emphasis and code marks, for screen readers. */
export const withoutMarkdown = (text: unknown) =>
  String(text)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '');
