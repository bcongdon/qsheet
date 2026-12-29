import type { SubmissionStatus } from '../../core/types.ts';
import { button, el } from './dom.ts';
import { missingRequired, response } from './model.ts';
import { hasCanvas } from './page-state.ts';
import type { Saving } from './saving.ts';
import type { PageState, Wire } from './types.ts';

/** What the submit part works on. */
interface SubmitParts {
  state: PageState;
  wire: Wire;
  saving: Saving;
  workspace: HTMLElement;
}

interface SubmitHandlers {
  onSubmitting(): void;
  onStaticSubmit(): void;
  onStatusChange(): Promise<void>;
}

/**
 * Submitting, dismissing and reopening this canvas, and the banner that asks for a missing answer.
 * `onSubmitting` runs when a submit starts and ends, `onStaticSubmit` after submitting a page with no server, and
 * `onStatusChange` (awaited) after the canvas is answered or reopened.
 */
export function createSubmit(
  { state, wire, saving, workspace }: SubmitParts,
  { onSubmitting, onStaticSubmit, onStatusChange }: SubmitHandlers,
) {
  const { boot } = state;
  const banner = el('div', 'error-banner validation-banner');
  banner.hidden = true;
  banner.setAttribute('role', 'alert');
  banner.append(
    el('span', '', 'Complete the highlighted field, or submit the current answers.'),
    button('Submit anyway', () => submit({ allowMissing: true }), 'btn btn-quiet'),
  );

  async function submit({
    status = 'submitted',
    allowMissing = false,
  }: { status?: SubmissionStatus; allowMissing?: boolean } = {}) {
    if (!hasCanvas(state) || state.readonly || state.submitting || state.newRevision) return;
    saveOpenAnnotations(workspace);
    // An answer that looks missing here may have been given in another tab.
    await saving.catchUp();
    const [missing] = allowMissing ? [] : missingRequired(state.boot.document, state.model);
    if (missing !== undefined) {
      banner.hidden = false;
      showMissingField(workspace, missing);
      return;
    }
    state.submitting = true;
    onSubmitting();
    try {
      await saving.finish();
      const result = await wire.submit(response(state.boot, state.model, state.startedAt, status));
      state.submission = result.submission || result;
      saving.markSubmitted();
      banner.hidden = true;
      if (boot.mode === 'static') {
        onStaticSubmit();
        saving.setStatus('Submitted');
      } else {
        state.readonly = true;
        state.boot.meta.status = status;
        await onStatusChange();
        // Says what happened, to screen readers too, and is where the page now starts.
        workspace.querySelector<HTMLElement>('.readonly-banner')?.focus();
      }
    } catch (error) {
      saving.showError(error);
    } finally {
      state.submitting = false;
      onSubmitting();
    }
  }

  async function reopen() {
    if (!hasCanvas(state)) return;
    try {
      const meta = await wire.reopen();
      state.boot.meta.status = meta.status || 'pending';
      state.readonly = !!boot.readonly;
      state.submission = null;
      state.saveStatus = 'Reopened';
      await onStatusChange();
    } catch (error) {
      saving.showError(error);
    }
  }

  /** Take the outline and the banner away once the question they are about has an answer. */
  function clearAnswered() {
    if (banner.hidden || !hasCanvas(state)) return;
    const missing = missingRequired(state.boot.document, state.model);
    for (const block of workspace.querySelectorAll<HTMLElement>('.missing-field'))
      if (!missing.includes(block.dataset.blockId ?? '')) block.classList.remove('missing-field');
    banner.hidden = !missing.length;
  }

  return {
    banner,
    clearAnswered,
    submit: () => submit(),
    dismiss: () => submit({ status: 'cancelled', allowMissing: true }),
    reopen,
  };
}

/** An annotation still being written is part of the review; keep it rather than dropping it. */
function saveOpenAnnotations(workspace: HTMLElement) {
  for (const save of workspace.querySelectorAll<HTMLElement>('.annot-composer .btn-primary')) save.click();
}

function showMissingField(workspace: HTMLElement, blockId: string) {
  const block = workspace.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`);
  if (!block) return;
  block.classList.add('missing-field');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  block.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  const field = ':is(input,button,textarea):not(:disabled, .question-note *)';
  (block.querySelector<HTMLElement>(field) || block).focus();
}
