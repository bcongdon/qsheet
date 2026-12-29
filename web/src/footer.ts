import type { CanvasBoot } from '../../core/types.ts';
import { button, el, withKeys } from './dom.ts';
import { stats } from './model.ts';
import { hasCanvas, nextPendingCanvas } from './page-state.ts';
import type { CanvasState, Model, PageState } from './types.ts';

const ROUTINE = ['Saved', 'Saving...'];

interface FooterHandlers {
  onReset(): void;
  onReopen(): void;
  onDismiss(): void;
  onSubmit(): void;
  onNext(): void;
  onLoadRevision(): void;
}

/** The bar at the bottom of a canvas: what state the answers are in, and what the user can do with them. */
export function createFooter(
  state: PageState,
  { onReset, onReopen, onDismiss, onSubmit, onNext, onLoadRevision }: FooterHandlers,
) {
  const status = el('span', 'footer-status');
  // Read out by screen readers. Every edit saves, so only what isn't routine goes in here.
  const announcement = el('span', 'sr-only');
  announcement.setAttribute('role', 'status');

  const resetButton = button('Reset', onReset, 'btn-text');
  resetButton.title = 'Reset all answers on this canvas';
  const reopenButton = button('Undo dismiss', onReopen, 'btn');
  reopenButton.hidden = true;
  const dismissButton = button('Dismiss', onDismiss, 'btn btn-quiet');
  dismissButton.title = 'Close without answering. Your answers are kept, and you can undo this.';
  const submitButton = withKeys(button('Submit', onSubmit, 'btn btn-primary'), '⌘', '↵');
  submitButton.id = 'footerSubmitBtn';
  // Once this canvas is answered, the next pending one takes Submit's place, on the same shortcut.
  const nextButton = withKeys(button('Next canvas', onNext, 'btn btn-primary'), '⌘', '↵');
  nextButton.id = 'footerNextBtn';
  // The server takes no more answers for an old revision, so loading the new one takes Submit's place. It has no
  // shortcut: a second ⌘↵ would submit a page the user hasn't read.
  const loadButton = button('', onLoadRevision, 'btn btn-primary');
  loadButton.id = 'footerLoadBtn';

  const actions = el('div', 'footer-actions');
  actions.append(resetButton, reopenButton, dismissButton, submitButton, nextButton, loadButton);
  const node = el('footer', 'sticky-footer');
  node.append(status, announcement, actions);

  /** Redraws from the page state; safe to call at any time. */
  function update() {
    if (!hasCanvas(state)) return;
    const { boot, readonly, newRevision } = state;
    const next = nextPendingCanvas(state);
    status.textContent = statusText(state);
    const isRoutine = !newRevision && (readonly || ROUTINE.includes(state.saveStatus));
    const news = isRoutine ? '' : status.textContent;
    if (announcement.textContent !== news) announcement.textContent = news;
    resetButton.hidden = readonly || !!newRevision;
    reopenButton.hidden = !isDismissed(boot) || boot.mode === 'static' || !!boot.readonly;
    dismissButton.hidden = readonly || !!newRevision;
    submitButton.hidden = !!next || !!newRevision;
    submitButton.disabled = readonly || state.submitting;
    if (boot.meta.mode === 'report' && submitButton.firstChild)
      submitButton.firstChild.textContent = reportLabel(state.model);
    nextButton.hidden = !next || !!newRevision;
    nextButton.title = next ? next.title : '';
    loadButton.hidden = !newRevision;
    loadButton.textContent = `Load v${newRevision}`;
  }

  return { node, update };
}

const isDismissed = (boot: CanvasBoot) => boot.meta.status === 'cancelled';

function statusText({ boot, model, readonly, submission, saveStatus, newRevision }: CanvasState) {
  if (newRevision) return `v${newRevision} is ready. Your answers carry over`;
  if (isDismissed(boot)) return 'Dismissed';
  if (readonly) return 'Read-only';
  if (submission) return 'Submitted';
  const { user_overrides, user_inputs, annotations, question_notes: notes } = stats(model);
  const modified = user_overrides + user_inputs;
  const parts = [saveStatus];
  if (modified) parts.push(`${modified} modified`);
  if (annotations) parts.push(countAnnotations(annotations));
  if (notes) parts.push(`${notes} note${notes === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** A report asks no questions, so there is nothing to submit but annotations. */
function reportLabel({ annotations }: Model) {
  return annotations.length ? `Send ${countAnnotations(annotations.length)}` : 'Done';
}

const countAnnotations = (count: number) => `${count} annotation${count === 1 ? '' : 's'}`;
