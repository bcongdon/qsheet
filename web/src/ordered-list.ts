// A numbered list the user can put in order: by dragging, with the arrow keys, or with the arrows on each row.
//   drag-row.ts   moving a row with the pointer
import { button, el, withKeys } from './dom.ts';
import { notAShortcut } from './answer-ui.ts';
import { makeDraggable } from './drag-row.ts';

/** What the caller puts in a row, between its number and its arrows. */
export interface OrderedItem {
  id: string;
  /** What screen readers call it. */
  name(): string;
  content: HTMLElement[];
}

export interface OrderedRow {
  item: OrderedItem;
  node: HTMLElement;
  /** A row that is out of the running keeps its place in the list but has no number. */
  skipped: boolean;
  position: HTMLElement;
  /** Missing on a read-only page. */
  controls?: { grip: HTMLButtonElement; up: HTMLButtonElement; down: HTMLButtonElement };
}

export interface OrderedList {
  /** The list, and an unseen line that tells screen readers where a moved row went. */
  nodes: HTMLElement[];
  rows(): OrderedRow[];
  order(): string[];
  /** Adds a row under another, or at the end. */
  add(item: OrderedItem, after?: OrderedRow): OrderedRow;
  /** Puts the rows in this order, and drops those it leaves out. */
  show(order: string[]): void;
  /** Brings numbers and arrows in line with the rows. Moving a row does this too. */
  sync(): void;
  announce(text: string): void;
}

interface OrderedListOptions {
  label: string;
  readonly: boolean;
  /** The user put the rows in another order. */
  onReorder(): void;
  /** The number of a row changed; `index` counts from 0. */
  onPosition?(row: OrderedRow, index: number): void;
}

/** The keycaps under a list, for the caller to place. */
export function reorderHint(what: string) {
  const keys = withKeys(el('span', 'order-keys'), '⇧', '↑', '↓');
  keys.append(` to move ${what}`);
  return keys;
}

export function orderedList({ label, readonly, onReorder, onPosition }: OrderedListOptions): OrderedList {
  const list = el('ol', 'order-list');
  list.setAttribute('aria-label', label);
  const announcement = el('span', 'sr-only');
  announcement.setAttribute('aria-live', 'polite');
  const byNode = new Map<Element, OrderedRow>();
  if (!readonly) {
    list.addEventListener('keydown', onKeydown);
    makeDraggable(list, { onMove: sync, onDrop: onReorder });
  }
  return { nodes: [list, announcement], rows, order, add, show, sync, announce };

  function rows() {
    return [...list.children].flatMap((node) => byNode.get(node) ?? []);
  }

  function order() {
    return rows().map((row) => row.item.id);
  }

  function add(item: OrderedItem, after?: OrderedRow) {
    const row = drawRow(item);
    byNode.set(row.node, row);
    if (after) after.node.after(row.node);
    else list.append(row.node);
    return row;
  }

  function show(ids: string[]) {
    const byId = new Map(rows().map((row) => [row.item.id, row.node]));
    list.replaceChildren(...ids.flatMap((id) => byId.get(id) ?? []));
  }

  function drawRow(item: OrderedItem): OrderedRow {
    const node = el('li', 'order-row');
    node.dataset.itemId = item.id;
    const position = el('span', 'order-position');
    if (readonly) {
      node.append(position, ...item.content);
      return { item, node, position, skipped: false };
    }
    // The grip takes the row's keys. The arrows are for the mouse, touch and screen readers.
    const grip = button('', () => {}, 'order-grip');
    const up = drawArrow(item, -1);
    const down = drawArrow(item, 1);
    node.append(grip, position, ...item.content, up, down);
    return { item, node, position, skipped: false, controls: { grip, up, down } };
  }

  function drawArrow(item: OrderedItem, step: -1 | 1) {
    const arrow = button(step < 0 ? '↑' : '↓', () => move(item.id, step), 'order-arrow');
    arrow.tabIndex = -1;
    return arrow;
  }

  function move(id: string, step: number) {
    const row = rows().find((candidate) => candidate.item.id === id);
    const neighbour = step < 0 ? row?.node.previousElementSibling : row?.node.nextElementSibling;
    if (!row || !neighbour) return;
    // The neighbour is the one that moves, because moving a node takes focus away from it.
    if (step < 0) row.node.after(neighbour);
    else row.node.before(neighbour);
    sync();
    onReorder();
    announce(`${row.item.name()}, ${order().indexOf(id) + 1} of ${order().length}`);
  }

  function announce(text: string) {
    announcement.textContent = text;
  }

  /** Runs in the middle of a drag too, so the numbers are always those on screen. */
  function sync() {
    const shown = rows();
    const numbered = shown.filter((row) => !row.skipped);
    for (const [index, row] of shown.entries()) {
      const { item, position, skipped, controls } = row;
      position.textContent = skipped ? '–' : String(numbered.indexOf(row) + 1);
      onPosition?.(row, index);
      if (!controls) continue;
      const name = item.name();
      controls.grip.setAttribute('aria-label', `${name}, ${index + 1} of ${shown.length}`);
      controls.up.setAttribute('aria-label', `Move ${name} up`);
      controls.down.setAttribute('aria-label', `Move ${name} down`);
      controls.up.disabled = index === 0;
      controls.down.disabled = index === shown.length - 1;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (notAShortcut(event) || !step) return;
    const shown = rows();
    const current = shown.findIndex((row) => row.node.contains(document.activeElement));
    if (current < 0) return;
    event.preventDefault();
    if (event.shiftKey) move(shown[current].item.id, step);
    else shown[(current + step + shown.length) % shown.length].controls?.grip.focus();
  }
}
