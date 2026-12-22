export const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function button(text, fn, className = 'btn') {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
export const inputFocus = (target) => target?.closest('input,textarea,select,[contenteditable]');
