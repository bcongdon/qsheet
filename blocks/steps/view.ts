// A plan to edit in place: each step is a text field that looks like text. web/src/ordered-list.ts does the moving.
import { button, el } from '../../web/src/dom.ts';
import { isModified, setAnswer } from '../../core/answers.ts';
import { insertMissing } from '../../core/order.ts';
import { answerFoot, blockSection, growingField, resetAnswer, reviewHint } from '../../web/src/answer-ui.ts';
import { orderedList, reorderHint, type OrderedRow } from '../../web/src/ordered-list.ts';
import type { ViewContext } from '../../web/src/types.ts';
import schema, {
  separateSteps,
  suggestedSteps,
  type Step,
  type StepsAnswer,
  type StepsBlock,
} from './schema.ts';

interface StepRow {
  row: OrderedRow;
  /** What the step says, or said before it was removed. Empty if the user deleted all of it. */
  text: string;
  /** Taken out with its button. One with no text is out of the plan as well; see `isOut`. */
  isRemoved: boolean;
  /** Null for a step the user added. */
  suggested: Step | null;
  field: ReturnType<typeof growingField> | null;
  change: HTMLElement;
  removeButton: HTMLButtonElement | null;
}

const isOut = (step: StepRow) => step.isRemoved || !step.text.trim();
/** What a step says or, once the user has emptied it, what the agent had written. */
const wording = (step: StepRow) => step.text.trim() || (step.suggested?.text ?? '');

export function mount(block: StepsBlock, answer: StepsAnswer, ctx: ViewContext): HTMLElement {
  const suggested = suggestedSteps(block);
  const canAdd = block.allow_add !== false && !ctx.readonly;
  let steps = new Map<string, StepRow>();

  const list = orderedList({ label: block.prompt, readonly: ctx.readonly, onReorder: record });
  const addButton = button('Add a step', () => addStep(), 'step-add');
  const foot = answerFoot(ctx, { keepLabel: 'Keep this plan', keep: record, reset });
  foot?.append(reorderHint('a step'));

  const section = blockSection(block, 'steps-block');
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(...list.nodes);
  if (canAdd) section.append(addButton);
  if (foot) section.append(foot);
  const syncReview = reviewHint(section, answer);
  Object.assign(answer, separateSteps(answer));
  drawAnswer();
  update();
  return section;

  /** Every row afresh, from the answer. Removed steps go back to where the agent had them. */
  function drawAnswer() {
    steps = new Map();
    list.show([]);
    const removed = answer.removed;
    const everyStep = new Map([...answer.value, ...removed].map((step) => [step.id, step]));
    const listed = [...suggested.map((step) => step.id), ...removed.map((step) => step.id)];
    const order = insertMissing(
      answer.value.map((step) => step.id),
      [...new Set(listed)].filter((id) => everyStep.has(id)),
    );
    for (const id of order) {
      const step = everyStep.get(id);
      if (step) drawStep(step, removed.includes(step));
    }
  }

  function drawStep({ id, text }: Step, isRemoved = false, after?: OrderedRow): StepRow {
    const authored = block.steps.find((step) => step.id === id);
    const change = el('span', 'step-change');
    const field = ctx.readonly ? null : drawField(id, text);
    const body = el('div', 'step-body');
    body.append(field ? field.node : el('div', 'step-text', text));
    if (authored?.description) body.append(el('div', 'step-description', authored.description));
    const removeButton = ctx.readonly ? null : button('', () => toggleRemoved(id), 'step-remove');
    const row = list.add({ id, name: () => nameOf(id), content: [body, change] }, after);
    if (removeButton) row.node.append(removeButton);
    const step: StepRow = {
      row,
      text,
      isRemoved,
      suggested: suggested.find((candidate) => candidate.id === id) ?? null,
      field,
      change,
      removeButton,
    };
    steps.set(id, step);
    return step;
  }

  function nameOf(id: string) {
    const step = steps.get(id);
    return (step && wording(step)) || 'New step';
  }

  function drawField(id: string, text: string) {
    const field = growingField('step-text', {
      label: 'Step',
      // Under a step the user emptied, the agent's words show what is being taken out.
      placeholder: suggested.find((step) => step.id === id)?.text ?? 'What to do',
      value: text,
      onInput(value) {
        const step = steps.get(id);
        if (!step) return;
        step.text = value;
        record();
      },
      onEnter: () => onEnter(id, field.input),
    });
    return field;
  }

  /** As in any list editor, Enter starts another step below, and Enter in an empty one is done with adding. */
  function onEnter(id: string, input: HTMLTextAreaElement) {
    const step = steps.get(id);
    if (!canAdd || !step) input.blur();
    else if (step.text.trim()) addStep(step.row);
    else if (step.suggested) input.blur();
    else {
      dropStep(step);
      addButton.focus();
    }
  }

  function dropStep({ row }: StepRow) {
    steps.delete(row.item.id);
    row.node.remove();
    update();
  }

  /** An empty step the user added stays on screen but out of the plan, and only one is needed at a time. */
  function addStep(after?: OrderedRow) {
    const empty = shownSteps().find((step) => !step.suggested && !step.text.trim());
    if (empty) {
      if (after) after.node.after(empty.row.node);
      update();
      empty.field?.input.focus();
      return;
    }
    const step = drawStep({ id: `added-${crypto.randomUUID().slice(0, 8)}`, text: '' }, false, after);
    update();
    step.field?.input.focus();
  }

  function toggleRemoved(id: string) {
    const step = steps.get(id);
    if (!step) return;
    if (!wording(step)) {
      dropStep(step);
      addButton.focus();
      return;
    }
    if (isOut(step)) {
      step.isRemoved = false;
      step.text = wording(step);
      step.field?.setText(step.text);
    } else step.isRemoved = true;
    record();
    list.announce(`${step.text}, ${step.isRemoved ? 'removed' : 'back in the plan'}`);
  }

  function shownSteps() {
    return list.rows().flatMap(({ item }) => steps.get(item.id) ?? []);
  }

  /** Makes the plan on screen the user's answer. */
  function record() {
    const shown = shownSteps().filter(wording);
    const toStep = (step: StepRow): Step => ({ id: step.row.item.id, text: wording(step) });
    setAnswer(answer, shown.filter((step) => !isOut(step)).map(toStep), suggested);
    answer.removed = shown.filter(isOut).map(toStep);
    answer.needs_review = false;
    update();
    ctx.changed();
  }

  function reset() {
    resetAnswer(answer, schema.initialAnswer(block), !!ctx.review[block.id]);
    answer.removed = [];
    drawAnswer();
    update();
    ctx.changed();
  }

  function update() {
    section.classList.toggle('is-overridden', isModified(answer));
    section.classList.toggle('is-answered', !answer.untouched);
    syncReview();
    for (const step of steps.values()) syncStep(step);
    list.sync();
  }

  function syncStep(step: StepRow) {
    const { row, text, suggested: original, field, change, removeButton } = step;
    const isGone = isOut(step);
    row.skipped = isGone;
    row.node.classList.toggle('is-removed', isGone);
    const isReworded = !!original && !!text.trim() && original.text !== text.trim();
    change.textContent = isReworded ? 'Reworded' : !original && text.trim() ? 'Added' : '';
    change.title = isReworded ? `Was: ${original.text}` : '';
    if (field) field.input.readOnly = step.isRemoved;
    if (!removeButton) return;
    const isUndo = isGone && !!wording(step);
    removeButton.textContent = isUndo ? 'Undo' : 'Remove';
    removeButton.setAttribute('aria-label', `${isUndo ? 'Put back' : 'Remove'} ${nameOf(row.item.id)}`);
  }
}
