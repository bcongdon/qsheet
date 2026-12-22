// One row's behaviour: picking an action, its note and its rationale. How it looks is up to the layout.
import { el, button } from '../../web/src/dom.js';
import { pickOption, syncOption } from '../../web/src/answer-ui.js';
import { inlineMarkdown, withoutMarkdown } from './cells.js';
import { createNote, createRationale } from './row-extras.js';
import { isRowModified } from './filters.js';

/**
 * `view` is the object made in view.js. `drawRow(view, parts)` is the layout's: it places the parts and returns
 * the row's element and, if it showed a review hint, the function that updates it.
 */
export function createRow(view, row, drawRow) {
  const { block, ctx, multi } = view;
  const locked = !!ctx.readonly || !!row.disabled;
  // Looked up each time because Reset replaces the action and note objects.
  const getAnswer = () => view.answer.rows[row.id];
  const optionButtons = [];

  const note =
    block.allow_notes === false
      ? null
      : createNote({
          row,
          block,
          locked,
          getAnswer: () => getAnswer().note,
          onChange: view.changed,
          onDone: () => node.focus(),
        });
  const rationale = row.rationale ? createRationale(row.rationale, ctx) : null;

  const { node, syncReview } = drawRow(view, {
    row,
    note,
    rationale,
    detail: row.detail ? inlineMarkdown(row.detail, ctx, 'triage-detail') : null,
    // Rows that arrived flagged keep a place for the hint even after an answer, because Reset brings it back.
    flagged: !!getAnswer().action.needs_review || view.arrivedFlagged(row),
    actionAnswer: getAnswer().action,
    optionButton,
    actionGroup,
  });
  node.dataset.rowId = row.id;
  node.tabIndex = 0;
  note?.sync();

  function pick(value) {
    if (locked) return;
    pickOption(getAnswer().action, value, { multi, suggestion: row.default });
    view.changed();
  }

  /** The button for one action. Layouts add their own contents when `text` is empty. */
  function optionButton(action, baseClass, text) {
    const node = button(text, () => pick(action.value), baseClass);
    node.setAttribute('role', multi ? 'checkbox' : 'radio');
    node.dataset.base = baseClass;
    node.dataset.action = action.value;
    node.disabled = locked;
    optionButtons.push({ node, baseClass, value: action.value });
    return node;
  }

  /** All the actions as one segmented control. */
  function actionGroup() {
    const group = el('div', 'seg-group');
    group.setAttribute('role', multi ? 'group' : 'radiogroup');
    group.setAttribute('aria-label', `Action for ${withoutMarkdown(row.title || row.id)}`);
    group.append(...block.actions.map((action) => optionButton(action, 'seg-btn', action.label)));
    return group;
  }

  function sync(isShown) {
    const { action } = getAnswer();
    note?.sync();
    node.classList.toggle('is-overridden', isRowModified(getAnswer()));
    node.classList.toggle('needs-review', !!action.needs_review);
    node.hidden = !isShown;
    syncReview?.(action);
    for (const option of optionButtons)
      syncOption(option.node, option.baseClass, action, option.value, ctx.readonly);
  }

  return { row, node, note, rationale, getAnswer, pick, sync };
}
