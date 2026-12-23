// The optional parts of a row that open on request: the user's note and the agent's rationale.
import { el, button } from '../../web/src/dom.ts';
import { setAnswer } from '../../core/answers.ts';
import { textField } from '../../web/src/answer-ui.ts';
import type { AnswerField } from '../../core/types.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { inlineMarkdown } from './cells.ts';
import type { TriageBlock, TriageRow } from './schema.ts';

export interface RowNote {
  /** The "Add note" link and the field it opens. */
  slot: HTMLElement;
  sync(): void;
  reveal(): void;
  clear(): void;
}

export interface Rationale {
  link: HTMLElement;
  body: HTMLElement;
  toggle(): void;
}

interface NoteOptions {
  row: TriageRow;
  block: TriageBlock;
  getAnswer(): AnswerField<string>;
  locked: boolean;
  onChange(): void;
  /** Called when the user finishes the note. */
  onDone(): void;
}

/**
 * The note lives under the row's title as a quiet "Add note" link that opens into the field,
 * rather than a full-width box on every row.
 * `getAnswer` returns the row's note answer; it's a function because Reset replaces that object.
 */
export function createNote({ row, block, getAnswer, locked, onChange, onDone }: NoteOptions): RowNote {
  const slot = el('div', 'row-note');
  const input = textField('note-input', {
    label: `Note on ${row.id}`,
    placeholder: row.note_placeholder || block.note_placeholder || 'Add note...',
    value: getAnswer().value || '',
    disabled: locked,
    onInput(text) {
      if (text) setAnswer(getAnswer(), text, undefined);
      else Object.assign(getAnswer(), { value: '', source: 'user_input', untouched: true }); // an emptied note is no note
      onChange();
    },
  });
  const addButton = button('Add note', reveal, 'note-add');
  addButton.disabled = locked;
  slot.append(addButton, input);

  input.addEventListener('blur', sync);
  // Enter (with or without ⌘) finishes the note and returns to the row; it never submits the review.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    input.blur();
    onDone();
  });

  /** The field is open while it has text or focus; otherwise only the link shows. */
  function sync() {
    slot.classList.toggle('open', !!input.value || document.activeElement === input);
  }
  function reveal() {
    if (locked) return;
    slot.classList.add('open');
    input.focus();
  }
  function clear() {
    input.value = '';
  }
  return { slot, sync, reveal, clear };
}

/** The agent's reasoning: a link that shows or hides `body`. */
export function createRationale(text: string, ctx: ViewContext): Rationale {
  const body = inlineMarkdown(text, ctx, 'rationale-body');
  body.hidden = true;
  const link = button('Rationale', toggle, 'rationale-toggle');
  link.setAttribute('aria-expanded', 'false');

  function toggle() {
    body.hidden = !body.hidden;
    link.setAttribute('aria-expanded', String(!body.hidden));
  }
  return { link, body, toggle };
}

/** Rationale and the note keep their places on one line; the rationale's text opens on its own line below. */
export function extrasLine(rationale: Rationale | null, note: RowNote | null): HTMLElement[] {
  const line = el('div', 'row-aux');
  if (rationale) line.append(rationale.link);
  if (note) line.append(note.slot);
  return rationale ? [line, rationale.body] : [line];
}
