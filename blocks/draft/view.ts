// Text the agent wrote for the user to edit, with a Markdown preview and a diff against the original.
import { el, button } from '../../web/src/dom.ts';
import { answerField, setAnswer } from '../../core/answers.ts';
import { renderMarkdown } from '../../web/src/markdown.ts';
import { enhanceRich } from '../../web/src/rich-content.ts';
import { blockSection, reviewHint } from '../../web/src/answer-ui.ts';
import type { ViewContext } from '../../web/src/types.ts';
import type { DraftAnswer, DraftBlock } from './schema.ts';
import { lineDiff, type DiffType } from '../../web/src/line-diff.ts';

const MODES = ['Write', 'Preview', 'Diff'] as const;
type Mode = (typeof MODES)[number];
// [button name, text put before the selection, text put after it]
const FORMATS: [name: string, before: string, after: string][] = [
  ['Bold', '**', '**'],
  ['Italic', '_', '_'],
  ['Code', '`', '`'],
  ['List', '- ', ''],
  ['Link', '[', '](https://)'],
];
const DIFF_MARKS: Record<DiffType, string> = { add: '+ ', del: '− ', ctx: '  ' };

export function mount(block: DraftBlock, answer: DraftAnswer, ctx: ViewContext): HTMLElement {
  let mode: Mode = 'Write';
  let latestShow = 0;

  const textarea = el('textarea', 'md-textarea');
  textarea.rows = block.rows || 6;
  textarea.value = answer.value || '';
  textarea.placeholder = block.placeholder || '';
  textarea.setAttribute('aria-label', block.label);
  textarea.disabled = !!ctx.readonly;
  textarea.addEventListener('input', recordEdit);

  const formatGroup = el('div', 'md-fmt-group');
  if (block.format === 'markdown')
    for (const [name, before, after] of FORMATS)
      formatGroup.append(editButton(name, () => wrapSelection(before, after)));
  formatGroup.append(editButton('Reset', reset));
  if (block.copy_button !== false) formatGroup.append(button('Copy', copy, 'md-fmt-btn'));

  const tabs = Object.fromEntries(MODES.map((name) => [name, drawTab(name)]));
  const tabList = el('div', 'md-mode-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.append(...Object.values(tabs));

  const toolbar = el('div', 'md-toolbar');
  toolbar.append(formatGroup, tabList);
  const content = el('div', 'md-content');
  const box = el('div', 'md-box');
  box.append(toolbar, content);

  const section = blockSection(block, 'draft-block');
  section.append(el('h2', 'section-title', block.label));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(box);
  const syncReview = reviewHint(section, answer);
  section.addEventListener('keydown', onKeydown);
  syncEdited();
  show(ctx.readonly ? 'Preview' : 'Write');
  return section;

  function editButton(name: string, onClick: () => void) {
    const node = button(name, onClick, 'md-fmt-btn');
    node.disabled = !!ctx.readonly;
    return node;
  }

  function drawTab(name: Mode) {
    const tab = button(name, () => show(name), '');
    tab.setAttribute('role', 'tab');
    return tab;
  }

  async function show(nextMode: Mode) {
    mode = nextMode;
    const thisShow = ++latestShow;
    for (const [name, tab] of Object.entries(tabs)) {
      tab.classList.toggle('active', name === mode);
      tab.setAttribute('aria-selected', String(name === mode));
    }
    if (mode === 'Write') content.replaceChildren(textarea);
    else if (mode === 'Diff') content.replaceChildren(drawDiff(block.default || '', answer.value || ''));
    else {
      const preview = await renderMarkdown(answer.value || '', ctx.boot);
      await enhanceRich(preview, ctx.boot);
      // Rendering takes a moment; by now the user may have switched tabs again.
      if (thisShow !== latestShow) return;
      preview.classList.add('md-preview');
      content.replaceChildren(preview);
    }
  }

  function recordEdit() {
    setAnswer(answer, textarea.value, block.default);
    answer.needs_review = false;
    update();
  }

  function update() {
    syncEdited();
    syncReview();
    ctx.changed();
  }

  /** There is a diff to see only once the text differs from the agent's. */
  function syncEdited() {
    const edited = answer.value !== (block.default ?? '');
    answer.edited = edited;
    box.classList.toggle('is-overridden', edited);
    tabs.Diff.hidden = !edited;
  }

  function wrapSelection(before: string, after: string) {
    const { selectionStart: start, selectionEnd: end } = textarea;
    const selected = textarea.value.slice(start, end);
    textarea.setRangeText(before + selected + after, start, end, 'select');
    recordEdit();
    show('Write');
    textarea.focus();
  }

  /** Back to how the draft arrived: the agent's text, untouched, and flagged if this revision changed it. */
  function reset() {
    textarea.value = block.default || '';
    Object.assign(answer, answerField(textarea.value, block.default));
    answer.needs_review = !!ctx.review?.[block.id];
    update();
    show(mode);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(answer.value || '');
    } catch {
      // The clipboard API needs HTTPS or localhost; over plain HTTP, copy the old way.
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (!event.metaKey && !event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 'p') {
      event.preventDefault();
      event.stopPropagation();
      show(mode === 'Write' ? 'Preview' : 'Write');
    }
    if (key === 'c' && event.shiftKey) {
      event.preventDefault();
      copy();
    }
  }
}

function drawDiff(before: string, after: string) {
  const diff = el('div', 'md-diff');
  for (const { type, text } of lineDiff(before, after))
    diff.append(el('div', `diff-line ${type}`, DIFF_MARKS[type] + text));
  return diff;
}
