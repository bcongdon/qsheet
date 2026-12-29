// A short form: one line per field, with its label beside it. A suggestion is grey until the user types over it or
// confirms it with Enter.
//   control.ts   what each type of field is filled in with
import { el } from '../../web/src/dom.ts';
import { isEmpty, isModified, setAnswer } from '../../core/answers.ts';
import { answerFoot, blockSection, resetAnswer, reviewHint } from '../../web/src/answer-ui.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { drawControl, type Control } from './control.ts';
import schema, { type FieldsAnswer, type FieldsBlock, type FieldValue, type FormField } from './schema.ts';

interface FieldRow {
  node: HTMLElement;
  control: Control;
  sync(): void;
}

export function mount(block: FieldsBlock, answer: FieldsAnswer, ctx: ViewContext): HTMLElement {
  const flags = ctx.review[block.id];
  const isFlagged = (field: FormField) => typeof flags === 'object' && !!flags.rows[field.id];

  const form = el('div', 'fields-form');
  form.setAttribute('role', 'group');
  form.setAttribute('aria-label', block.prompt);
  const rows = block.fields.map(drawRow);
  form.append(...rows.map((row) => row.node));

  const hasSuggestions = block.fields.some((field) => field.default !== undefined);
  const foot = answerFoot(ctx, {
    keepLabel: hasSuggestions ? 'Keep the suggestions' : null,
    keep: keepSuggestions,
    reset,
  });

  const section = blockSection(block, 'fields-block', { marksParts: true });
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(form);
  if (foot) section.append(foot);
  return section;

  function drawRow(field: FormField, index: number): FieldRow {
    // Not the field's ID, which may have a space in it.
    const id = `${block.id}-field-${index}`;
    const node = el('div', 'field-row has-mark');
    node.dataset.fieldId = field.id;
    const label = el('label', 'field-label', field.label);
    label.id = `${id}-label`;
    // A label pointing at Yes would replace the button's own name; the pair is labelled as a group instead.
    if (field.type !== 'boolean') label.htmlFor = id;
    if (field.optional && block.required) label.append(el('span', 'field-optional', ' (optional)'));
    if (field.description) label.append(el('small', 'field-description', field.description));

    const control = drawControl(field, {
      id,
      labelId: label.id,
      readonly: ctx.readonly,
      onChange: (value) => record(field, value),
      onEnter() {
        const { value } = answer.fields[field.id];
        if (!isEmpty(value)) record(field, value);
        rows[index + 1]?.control.focus();
      },
    });
    node.append(label, control.node);
    const needsHint = isFlagged(field) || !!answer.fields[field.id].needs_review;
    const syncReview = needsHint ? reviewHint(node, answer.fields[field.id]) : null;

    const sync = () => {
      const current = answer.fields[field.id];
      node.classList.toggle('is-overridden', isModified(current));
      node.classList.toggle('needs-review', !!current.needs_review);
      node.classList.toggle('is-answered', !current.untouched);
      control.sync(current);
      syncReview?.();
    };
    control.show(answer.fields[field.id]);
    sync();
    return { node, control, sync };
  }

  function record(field: FormField, value: FieldValue) {
    const current = answer.fields[field.id];
    // Emptying a field that came without a suggestion is taking the answer back.
    if (isEmpty(value) && field.default === undefined)
      resetAnswer(current, freshFields()[field.id], !!current.needs_review && isFlagged(field));
    else {
      setAnswer(current, value, field.default);
      current.needs_review = false;
    }
    changed();
  }

  function keepSuggestions() {
    for (const field of block.fields) {
      const current = answer.fields[field.id];
      if (current.source !== 'ai_default') continue;
      setAnswer(current, current.value, field.default);
      current.needs_review = false;
    }
    changed();
  }

  function reset() {
    const fresh = freshFields();
    for (const [index, field] of block.fields.entries()) {
      resetAnswer(answer.fields[field.id], fresh[field.id], isFlagged(field));
      rows[index].control.show(answer.fields[field.id]);
    }
    changed();
  }

  function freshFields() {
    return schema.initialAnswer(block).fields;
  }

  function changed() {
    for (const row of rows) row.sync();
    ctx.changed();
  }
}
