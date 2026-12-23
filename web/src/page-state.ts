import { arrivedReviewFlags, createModel, response } from './model.ts';

/** Statuses that take no more answers. */
export const CLOSED = ['submitted', 'cancelled', 'archived'];

/**
 * Everything the parts of the page share. It is one plain object: read it when you need it rather than keeping
 * copies, because `model` is replaced by a reset and the rest changes on submit and reopen.
 */
export function createPageState(boot, wire) {
  const model = boot.document ? createModel(boot, wire.restore()) : null;
  return {
    boot,
    /** The answers so far, or null on the Inbox. */
    model,
    /** Which answers arrived flagged as changed by the agent; Reset keeps these flags rather than erasing them. */
    arrivedForReview: model ? arrivedReviewFlags(boot, model) : {},
    readonly: !!boot.readonly || (boot.mode !== 'static' && CLOSED.includes(boot.meta?.status)),
    /** The payload last submitted, or null if the answers have changed since. */
    submission: boot.submission || null,
    submitting: false,
    /** The number of a revision published after this page was opened, or null. */
    newRevision: null,
    /** What the footer says about saving, including any error. */
    saveStatus: 'Saved',
    canvases: boot.canvases || [],
    startedAt: Date.now(),
  };
}

/** The JSON the agent receives: what was submitted, or what would be if the user submitted now. */
export function currentPayload(state) {
  if (!state.model) return null;
  return state.submission || response(state.boot, state.model, state.startedAt);
}

/** The pending canvas to offer once this one is answered, preferring the same project. */
export function nextPendingCanvas({ boot, readonly, canvases }) {
  const answeredHere = readonly && !boot.readonly && boot.mode !== 'static';
  if (!answeredHere) return undefined;
  const inSameProject = (canvas) => Number(canvas.session === boot.meta.session);
  return canvases
    .filter((canvas) => canvas.id !== boot.meta.id && canvas.status === 'pending')
    .sort((a, b) => inSameProject(b) - inSameProject(a))[0];
}
