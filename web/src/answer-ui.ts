// What block views share, so every kind of question looks and behaves alike.
import { button, el, inputFocus } from './dom.ts';
import { confirmedValues, setAnswer, toggleMulti, type Picked } from '../../core/answers.ts';
import type { AnswerField } from '../../core/types.ts';
import type { ViewContext } from './types.ts';

/**
 * The outer element every block starts with. The page finds a block by its `data-block-id`.
 *   wide        takes the full column rather than ending where prose ends
 *   marksParts  its parts carry the changed and needs-review marks, so the block has none in the margin
 */
export function blockSection(
  block: { id: string },
  className: string,
  { wide = false, marksParts = false } = {},
): HTMLElement {
  const section = el('section', `section ${className}`);
  section.classList.toggle('is-narrow', !wide);
  section.classList.toggle('has-mark', !marksParts);
  section.dataset.blockId = block.id;
  return section;
}

/** How one option stands: '' (not picked), 'active-ai' (the agent's suggestion) or 'active-user' (the user's pick). */
export function activeClass(answer: AnswerField, value: string): '' | 'active-ai' | 'active-user' {
  if (Array.isArray(answer.value)) {
    if (!answer.value.includes(value)) return '';
    return confirmedValues(answer).includes(value) ? 'active-user' : 'active-ai';
  }
  if (answer.value !== value) return '';
  return answer.source === 'ai_default' && answer.untouched ? 'active-ai' : 'active-user';
}

/**
 * Records a click on one option. Clicking a suggestion confirms it; clicking the user's own pick clears it.
 * `suggestion` is the author's default, or undefined if there is none.
 */
export function pickOption(
  answer: AnswerField<Picked>,
  value: string,
  { multi, suggestion }: { multi: boolean; suggestion: Picked | undefined },
) {
  if (multi) toggleMulti(answer, value, suggestion);
  else {
    const isOwnPick = answer.value === value && !answer.untouched;
    setAnswer(answer, isOwnPick ? null : value, suggestion);
  }
  answer.needs_review = false;
}

/** Makes an option's button show how it stands. `baseClass` is its class when not picked. */
export function syncOption(
  optionButton: HTMLButtonElement,
  baseClass: string,
  answer: AnswerField,
  value: string,
  readonly: boolean,
) {
  const state = activeClass(answer, value);
  optionButton.className = `${baseClass} ${state}`.trim();
  optionButton.setAttribute('aria-checked', String(!!state));
  if (readonly || !state) optionButton.title = '';
  else optionButton.title = state === 'active-ai' ? 'Suggested. Click to confirm' : 'Click to clear';
}

interface TextFieldOptions {
  /** What screen readers call it. */
  label: string;
  placeholder: string;
  value?: string;
  disabled?: boolean;
  onInput?: (text: string) => void;
}

/** A one-line text field. */
export function textField(
  className: string,
  { label, placeholder, value = '', disabled = false, onInput }: TextFieldOptions,
): HTMLInputElement {
  const input = el('input', className);
  input.type = 'text';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  input.value = value;
  input.disabled = disabled;
  if (onInput) input.addEventListener('input', () => onInput(input.value));
  return input;
}

interface GrowingFieldOptions extends TextFieldOptions {
  /** Runs on Enter, which would otherwise start a new line. Without it, Enter does. */
  onEnter?: () => void;
}

/** A text field as tall as its text, which wraps. Returns the element to place and the field inside it. */
export function growingField(
  className: string,
  { label, placeholder, value = '', disabled = false, onInput, onEnter }: GrowingFieldOptions,
) {
  const input = el('textarea');
  input.rows = 1;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  input.disabled = disabled;
  const node = el('div', `growing-field ${className}`);
  node.append(input);
  input.addEventListener('input', () => {
    // Pasted text can bring its own line breaks.
    if (onEnter && input.value.includes('\n')) input.value = input.value.replace(/\s*\n\s*/g, ' ');
    fit();
    onInput?.(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (!onEnter || event.key !== 'Enter' || event.isComposing || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    onEnter();
  });
  setText(value);
  return { node, input, setText };

  // An unseen copy of the text sets the height; see .growing-field.
  function fit() {
    node.dataset.text = input.value || placeholder;
  }
  function setText(text: string) {
    input.value = text;
    fit();
  }
}

/**
 * The line under a question that is answered in place: `keep` makes the suggestion the user's answer as it stands, and
 * `reset` goes back to how the question arrived. Returns null on a read-only page.
 */
export function answerFoot(
  ctx: ViewContext,
  { keepLabel, keep, reset }: { keepLabel: string | null; keep(): void; reset(): void },
): HTMLElement | null {
  if (ctx.readonly) return null;
  const foot = el('div', 'answer-foot');
  if (keepLabel) foot.append(button(keepLabel, keep, 'btn-text'));
  foot.append(button('Reset', reset, 'btn-text'));
  return foot;
}

/** Puts an answer back to how it arrived: `fresh`, and still flagged if this revision changed the question. */
export function resetAnswer(answer: AnswerField, fresh: AnswerField, isFlagged: boolean) {
  delete answer.carried_from_revision;
  delete answer.confirmed;
  Object.assign(answer, fresh, { needs_review: isFlagged });
}

/** True when a key press isn't a block shortcut: the user is typing in a field, or holding ⌘, Ctrl or Alt. */
export const notAShortcut = (event: KeyboardEvent, focused: EventTarget | null = event.target) =>
  !!inputFocus(focused) || event.metaKey || event.ctrlKey || event.altKey;

// A question the agent changed since the user's last answer. The hint says so in words (colour alone did not),
// and stays in step with the answer: it hides once the user picks again and returns if they reset.
// Appends the hint to `container` and returns the function that brings it up to date.
export function reviewHint(container: HTMLElement, answer: { needs_review?: boolean }) {
  const hint = el('p', 'review-hint', 'Changed in this revision. Check your answer.');
  container.append(hint);
  const sync = (current = answer) => {
    hint.hidden = !current.needs_review;
    if (container.classList.contains('section'))
      container.classList.toggle('needs-review', !!current.needs_review);
  };
  sync();
  return sync;
}
