const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ENTITIES[character]);

export function el<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(
  text: string,
  onClick: (event: MouseEvent) => void,
  className = 'btn',
): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Adds the keycaps that show a control's shortcut. */
export function withKeys<Node extends Element>(node: Node, ...keys: string[]): Node {
  for (const key of keys) node.append(el('kbd', '', key));
  return node;
}

/** Replace a list of links, leaving the keyboard on the same one if it is still there. */
export function replaceLinks(list: Element, nodes: Node[]) {
  const focused = list.contains(document.activeElement) && document.activeElement?.getAttribute('href');
  list.replaceChildren(...nodes);
  if (focused)
    list.querySelector<HTMLElement>(`a[href="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

/** The field containing `target`, if it is inside one. */
export const inputFocus = (target: EventTarget | null) =>
  (target as Element | null)?.closest('input,textarea,select,[contenteditable]');
