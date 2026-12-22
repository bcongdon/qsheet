import { el, button } from '../../web/src/dom.js';
import { setAnswer } from '../../core/answers.mjs';
import { renderMarkdown } from '../../web/src/markdown.js';
import { reviewHint } from '../../web/src/answer-ui.js';
export function lineDiff(before, after) {
  const a = before.split('\n'),
    b = after.split('\n'),
    memo = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      memo[i][j] = a[i] === b[j] ? memo[i + 1][j + 1] + 1 : Math.max(memo[i + 1][j], memo[i][j + 1]);
  const result = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length)
    if (i < a.length && j < b.length && a[i] === b[j]) {
      result.push({ type: 'ctx', text: a[i] });
      i++;
      j++;
    } else if (j < b.length && (i === a.length || memo[i][j + 1] > memo[i + 1][j])) {
      result.push({ type: 'add', text: b[j++] });
    } else result.push({ type: 'del', text: a[i++] });
  return result;
}
export function mount(block, answer, ctx) {
  const section = el('section', 'section draft-block');
  section.dataset.blockId = block.id;
  section.append(el('h2', 'section-title', block.label));
  const box = el('div', 'md-box'),
    toolbar = el('div', 'md-toolbar'),
    format = el('div', 'md-fmt-group'),
    tabs = el('div', 'md-mode-tabs'),
    content = el('div', 'md-content');
  tabs.setAttribute('role', 'tablist');
  let mode = 'Write',
    generation = 0;
  const textarea = el('textarea', 'md-textarea');
  textarea.rows = block.rows || 6;
  textarea.value = answer.value || '';
  textarea.placeholder = block.placeholder || '';
  textarea.setAttribute('aria-label', block.label);
  textarea.disabled = !!ctx.readonly;
  const tabButtons = {};
  const edited = () => answer.value !== (block.default ?? '');
  const updateStyle = () => {
    answer.edited = edited();
    box.classList.toggle('is-overridden', edited());
    if (tabButtons.Diff) tabButtons.Diff.hidden = !edited();
  };
  const show = async (next) => {
    mode = next;
    const ticket = ++generation;
    for (const [name, b] of Object.entries(tabButtons)) {
      b.classList.toggle('active', name === mode);
      b.setAttribute('aria-selected', String(name === mode));
    }
    if (mode === 'Write') content.replaceChildren(textarea);
    else if (mode === 'Preview') {
      const node = await renderMarkdown(answer.value || '', ctx.boot);
      if (ticket !== generation) return;
      node.classList.add('md-preview');
      content.replaceChildren(node);
    } else {
      const diff = el('div', 'md-diff');
      for (const line of lineDiff(block.default || '', answer.value || ''))
        diff.append(
          el(
            'div',
            `diff-line ${line.type}`,
            (line.type === 'add' ? '+ ' : line.type === 'del' ? '− ' : '  ') + line.text,
          ),
        );
      content.replaceChildren(diff);
    }
  };
  const change = () => {
    setAnswer(answer, textarea.value, block.default);
    updateStyle();
    ctx.changed();
  };
  textarea.addEventListener('input', change);
  if (block.format === 'markdown') {
    for (const [name, left, right] of [
      ['Bold', '**', '**'],
      ['Italic', '_', '_'],
      ['Code', '`', '`'],
      ['List', '- ', ''],
      ['Link', '[', '](https://)'],
    ]) {
      const b = button(
        name,
        () => {
          const start = textarea.selectionStart,
            end = textarea.selectionEnd,
            value = textarea.value.slice(start, end);
          textarea.setRangeText(left + value + right, start, end, 'select');
          change();
          show('Write');
          textarea.focus();
        },
        'md-fmt-btn',
      );
      b.disabled = !!ctx.readonly;
      format.append(b);
    }
  }
  for (const name of ['Write', 'Preview', 'Diff']) {
    const b = button(name, () => show(name), '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(name === mode));
    tabButtons[name] = b;
    tabs.append(b);
  }
  const reset = button(
    'Reset',
    () => {
      textarea.value = block.default || '';
      change();
      show(mode);
    },
    'md-fmt-btn',
  );
  reset.disabled = !!ctx.readonly;
  format.append(reset);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(answer.value || '');
    } catch {
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
    }
  };
  if (block.copy_button !== false) format.append(button('Copy', copy, 'md-fmt-btn'));
  toolbar.append(format, tabs);
  box.append(toolbar, content);
  section.append(box);
  reviewHint(section, answer);
  section.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      event.stopPropagation();
      show(mode === 'Write' ? 'Preview' : 'Write');
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
      event.preventDefault();
      copy();
    }
  });
  updateStyle();
  show(ctx.readonly ? 'Preview' : 'Write');
  return section;
}
