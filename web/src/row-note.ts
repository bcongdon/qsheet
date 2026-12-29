// The note a user can add to one row of a list.
import { setAnswer } from '../../core/answers.ts';
import type { AnswerField } from '../../core/types.ts';
import { textField } from './answer-ui.ts';
import { button, el } from './dom.ts';

export interface RowNote {
  /** The "Add note" link and the field it opens. */
  slot: HTMLElement;
  sync(): void;
  reveal(): void;
  clear(): void;
}

interface NoteOptions {
  /** What screen readers call the field. */
  label: string;
  /** What the link says. */
  linkText?: string;
  placeholder?: string;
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
export function createNote({
  label,
  linkText = 'Add note',
  placeholder = 'Add note...',
  getAnswer,
  locked,
  onChange,
  onDone,
}: NoteOptions): RowNote {
  const slot = el('div', 'row-note');
  const input = textField('note-input', {
    label,
    placeholder,
    value: getAnswer().value || '',
    disabled: locked,
    onInput(text) {
      if (text) setAnswer(getAnswer(), text, undefined);
      else Object.assign(getAnswer(), { value: '', source: 'user_input', untouched: true }); // an emptied note is no note
      onChange();
    },
  });
  const addButton = button(linkText, reveal, 'note-add');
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
