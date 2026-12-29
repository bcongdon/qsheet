// One row's behaviour: picking an action, its note and its rationale. How it looks is up to the layout.
import { el, button } from '../../web/src/dom.ts';
import { pickOption, syncOption } from '../../web/src/answer-ui.ts';
import { inlineMarkdown, withoutMarkdown } from './cells.ts';
import { createNote, type RowNote } from '../../web/src/row-note.ts';
import { createRationale } from './row-extras.ts';
import { isRowModified } from './filters.ts';
import type { Rationale } from './row-extras.ts';
import type { TriageAction, TriageRow, TriageRowAnswer } from './schema.ts';
import type { TriageLayout, TriageView } from './view.ts';

export interface TriageRowEntry {
  row: TriageRow;
  node: HTMLElement;
  note: RowNote | null;
  rationale: Rationale | null;
  getAnswer(): TriageRowAnswer;
  pick(value: string): void;
  /** Brings the row in line with its answer; `isShown` is whether the filter lets it show. */
  sync(isShown: boolean): void;
}

/**
 * `view` is the object made in view.ts. `drawRow(view, parts)` is the layout's: it places the parts and returns
 * the row's element and, if it showed a review hint, the function that updates it.
 */
export function createRow(
  view: TriageView,
  row: TriageRow,
  drawRow: TriageLayout['drawRow'],
): TriageRowEntry {
  const { block, ctx, multi } = view;
  const locked = !!ctx.readonly || !!row.disabled;
  // Looked up each time because Reset replaces the action and note objects.
  const getAnswer = () => view.answer.rows[row.id];
  const optionButtons: { node: HTMLButtonElement; baseClass: string; value: string }[] = [];

  const note =
    block.allow_notes === false
      ? null
      : createNote({
          label: `Note on ${row.id}`,
          placeholder: row.note_placeholder || block.note_placeholder,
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

  function pick(value: string) {
    if (locked) return;
    pickOption(getAnswer().action, value, { multi, suggestion: row.default });
    view.changed();
  }

  /** The button for one action. Layouts add their own contents when `text` is empty. */
  function optionButton(action: TriageAction, baseClass: string, text: string) {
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

  function sync(isShown: boolean) {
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
