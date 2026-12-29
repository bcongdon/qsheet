// The note a user can add to any question, whatever its type: feedback on it, or a question back.
import type { Answer } from '../../core/types.ts';
import { growingField, notAShortcut } from './answer-ui.ts';
import { button, el } from './dom.ts';
import type { ViewContext } from './types.ts';

/**
 * Adds the note under a question that has been drawn. It is a quiet "Add note" link that turns into a field in the
 * space the link already had, so nothing below it moves.
 */
export function addQuestionNote(
  section: HTMLElement,
  answer: Answer,
  ctx: ViewContext,
  linkText = 'Add note',
) {
  if (ctx.readonly && !answer.note) return;
  const question = section.querySelector('.section-title')?.textContent || section.dataset.blockId;
  const addButton = button(linkText, open, 'note-add');
  addButton.title = 'Add note (M)';
  addButton.setAttribute('aria-label', `${linkText}: ${question}`);
  const node = el('div', 'question-note');
  node.append(answer.note ? drawField().node : addButton);
  section.append(node);
  if (ctx.readonly) return;

  section.addEventListener('keydown', (event) => {
    if (notAShortcut(event) || event.key.toLowerCase() !== 'm') return;
    // Text selected somewhere else is what the user wants to annotate, wherever focus was left.
    const selection = getSelection();
    if (selection && !selection.isCollapsed && !section.contains(selection.anchorNode)) return;
    event.preventDefault();
    open();
  });

  function open() {
    const written = node.querySelector('textarea');
    if (written) return written.focus();
    const field = drawField();
    node.replaceChildren(field.node);
    field.input.focus();
  }

  /** Only made once there is a note, so that until then a question has no text field but its own. */
  function drawField() {
    const field = growingField('question-note-field', {
      label: `Note on "${question}"`,
      placeholder: 'Feedback, or a question about this',
      value: answer.note,
      disabled: ctx.readonly,
      onInput(text) {
        if (text) answer.note = text;
        else delete answer.note;
        ctx.changed();
      },
    });
    const { input } = field;
    // Enter finishes the note, with ⌘ too: it must not reach the page and submit the whole review.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      input.blur();
    });
    input.addEventListener('blur', () => {
      if (!input.value && field.node.isConnected) node.replaceChildren(addButton);
    });
    return field;
  }
}
