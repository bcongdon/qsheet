// Edits to accept or reject, each shown as the lines it takes out and puts in.
import { button, el } from '../../web/src/dom.ts';
import { isModified, setAnswer } from '../../core/answers.ts';
import { blockSection, pickOption, resetAnswer, reviewHint, syncOption } from '../../web/src/answer-ui.ts';
import { lineDiff } from '../../web/src/line-diff.ts';
import { createNote } from '../../web/src/row-note.ts';
import { rowShortcuts } from '../../web/src/row-shortcuts.ts';
import type { ViewContext } from '../../web/src/types.ts';
import schema, { ACTIONS, type DiffAnswer, type DiffBlock, type DiffEdit } from './schema.ts';

const MARKS = { add: '+', del: '−', ctx: ' ' };

export function mount(block: DiffBlock, answer: DiffAnswer, ctx: ViewContext): HTMLElement {
  const flags = ctx.review[block.id];
  const isFlagged = (edit: DiffEdit) => typeof flags === 'object' && !!flags.rows[edit.id];
  const entries = block.edits.map(drawEdit);
  const list = el('div', 'diff-list');
  list.append(...entries.map((entry) => entry.node));

  const section = blockSection(block, 'diff-block', { wide: true, marksParts: true });
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(list);
  if (!ctx.readonly) section.append(drawFoot());
  section.addEventListener('keydown', rowShortcuts(entries, ACTIONS));
  update();
  return section;

  function drawEdit(edit: DiffEdit) {
    const getAnswer = () => answer.rows[edit.id];
    const where = edit.line === undefined ? edit.file : `${edit.file}, line ${edit.line}`;

    const actions = el('div', 'seg-group');
    actions.setAttribute('role', 'radiogroup');
    actions.setAttribute('aria-label', `Edit to ${where}`);
    const buttons = ACTIONS.map(({ value, label }) => {
      const node = button(label, () => pick(value), 'seg-btn');
      node.setAttribute('role', 'radio');
      node.disabled = ctx.readonly;
      return { node, value };
    });
    actions.append(...buttons.map((option) => option.node));

    const head = el('div', 'diff-head');
    const place = el('div', 'diff-place');
    place.append(el('code', 'diff-file', edit.file));
    if (edit.line !== undefined) place.append(el('span', 'diff-line-number', `line ${edit.line}`));
    head.append(place, actions);

    const note =
      block.allow_notes === false
        ? null
        : createNote({
            label: `Comment on ${where}`,
            linkText: 'Add comment',
            placeholder: 'Add comment...',
            getAnswer: () => getAnswer().note,
            locked: ctx.readonly,
            onChange: changed,
            onDone: () => node.focus(),
          });

    const box = el('div', 'diff-box');
    box.append(head);
    if (edit.rationale) box.append(el('p', 'diff-rationale', edit.rationale));
    box.append(drawLines(edit));
    const node = el('div', 'diff-edit has-mark');
    node.dataset.rowId = edit.id;
    node.tabIndex = 0;
    node.append(box);
    // A comment that isn't there takes no space on a page nobody can add one to.
    if (note && !(ctx.readonly && !getAnswer().note.value)) node.append(note.slot);
    const needsHint = isFlagged(edit) || !!getAnswer().action.needs_review;
    const syncReview = needsHint ? reviewHint(node, getAnswer().action) : null;

    function pick(value: string) {
      if (ctx.readonly) return;
      pickOption(getAnswer().action, value, { multi: false, suggestion: edit.default });
      changed();
    }

    function sync() {
      const { action, note: comment } = getAnswer();
      node.classList.toggle('is-overridden', isModified(action) || !!comment.value);
      node.classList.toggle('needs-review', !!action.needs_review);
      node.classList.toggle('is-rejected', action.value === 'reject');
      for (const option of buttons) syncOption(option.node, 'seg-btn', action, option.value, ctx.readonly);
      syncReview?.();
      note?.sync();
    }
    return { edit, node, note, pick, sync };
  }

  function drawFoot() {
    const foot = el('div', 'answer-foot');
    if (block.edits.length > 1)
      foot.append(
        button('Accept all', () => pickAll('accept'), 'btn-text'),
        button('Reject all', () => pickAll('reject'), 'btn-text'),
      );
    foot.append(button('Reset', reset, 'btn-text'));
    return foot;
  }

  function pickAll(value: string) {
    for (const edit of block.edits) {
      const { action } = answer.rows[edit.id];
      setAnswer(action, value, edit.default);
      action.needs_review = false;
    }
    changed();
  }

  function reset() {
    const fresh = schema.initialAnswer(block).rows;
    for (const { edit, note } of entries) {
      resetAnswer(answer.rows[edit.id].action, fresh[edit.id].action, isFlagged(edit));
      Object.assign(answer.rows[edit.id].note, fresh[edit.id].note);
      note?.clear();
    }
    changed();
  }

  function changed() {
    update();
    ctx.changed();
  }

  function update() {
    for (const entry of entries) entry.sync();
  }
}

function drawLines({ before, after }: DiffEdit) {
  const lines = el('div', 'diff-lines');
  // An empty side means nothing was there, not that there was one blank line.
  const diff = lineDiff(before, after).filter(
    ({ type, text }) => text || !((type === 'del' && !before) || (type === 'add' && !after)),
  );
  for (const { type, text } of diff) {
    const line = el('div', `diff-line ${type}`);
    line.append(el('span', 'diff-mark', MARKS[type]), el('span', 'diff-text', text));
    lines.append(line);
  }
  return lines;
}
