import { button, el } from './dom.js';
import { missingRequired, response } from './model.js';

/**
 * Submitting, dismissing and reopening this canvas, and the banner that asks for a missing answer.
 * `onSubmitting` runs when a submit starts and ends, `onStaticSubmit` after submitting a page with no server, and
 * `onStatusChange` (awaited) after the canvas is answered or reopened.
 */
export function createSubmit(
  { state, wire, saving, workspace },
  { onSubmitting, onStaticSubmit, onStatusChange },
) {
  const { boot } = state;
  const banner = el('div', 'error-banner validation-banner');
  banner.hidden = true;
  banner.setAttribute('role', 'alert');
  banner.append(
    el('span', '', 'Complete the highlighted field, or submit the current answers.'),
    button('Submit anyway', () => submit({ allowMissing: true }), 'btn btn-quiet'),
  );

  async function submit({ status = 'submitted', allowMissing = false } = {}) {
    if (!state.model || state.readonly || state.submitting || state.newRevision) return;
    saveOpenAnnotations(workspace);
    // An answer that looks missing here may have been given in another tab.
    await saving.catchUp();
    const [missing] = allowMissing ? [] : missingRequired(boot.document, state.model);
    if (missing !== undefined) {
      banner.hidden = false;
      showMissingField(workspace, missing);
      return;
    }
    state.submitting = true;
    onSubmitting();
    try {
      await saving.finish();
      const result = await wire.submit(response(boot, state.model, state.startedAt, status));
      state.submission = result.submission || result;
      saving.markSubmitted();
      banner.hidden = true;
      if (boot.mode === 'static') {
        onStaticSubmit();
        saving.setStatus('Submitted');
      } else {
        state.readonly = true;
        boot.meta.status = status;
        await onStatusChange();
        // Says what happened, to screen readers too, and is where the page now starts.
        workspace.querySelector('.readonly-banner')?.focus();
      }
    } catch (error) {
      saving.showError(error);
    } finally {
      state.submitting = false;
      onSubmitting();
    }
  }

  async function reopen() {
    try {
      const meta = await wire.reopen();
      boot.meta.status = meta.status || 'pending';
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
    if (banner.hidden) return;
    const missing = missingRequired(boot.document, state.model);
    for (const block of workspace.querySelectorAll('.missing-field'))
      if (!missing.includes(block.dataset.blockId)) block.classList.remove('missing-field');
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
function saveOpenAnnotations(workspace) {
  for (const save of workspace.querySelectorAll('.annot-composer .btn-primary')) save.click();
}

function showMissingField(workspace, blockId) {
  const block = workspace.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`);
  if (!block) return;
  block.classList.add('missing-field');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  block.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  (block.querySelector(':is(input,button,textarea):not(:disabled)') || block).focus();
}
