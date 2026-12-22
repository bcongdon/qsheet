const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ENTITIES[character]);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, onClick, className = 'btn') {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Adds the keycaps that show a control's shortcut. */
export function withKeys(node, ...keys) {
  for (const key of keys) node.append(el('kbd', '', key));
  return node;
}

/** The field containing `target`, if it is inside one. */
export const inputFocus = (target) => target?.closest('input,textarea,select,[contenteditable]');
