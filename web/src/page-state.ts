import type { Boot, CanvasBoot, CanvasMeta, CanvasResponse } from '../../core/types.ts';
import { arrivedReviewFlags, createModel, response } from './model.ts';
import type { CanvasState, PageState, Wire } from './types.ts';

export const isCanvasBoot = (boot: Boot): boot is CanvasBoot => !!boot.document && !!boot.meta;

/** Whether the page has a canvas on it, which is when answers are handled. */
export const hasCanvas = (state: PageState): state is CanvasState => !!state.model;

/** Statuses that take no more answers. */
export const CLOSED: string[] = ['submitted', 'cancelled', 'archived'];

/**
 * Everything the parts of the page share. It is one plain object: read it when you need it rather than keeping
 * copies, because `model` is replaced by a reset and the rest changes on submit and reopen.
 */
export function createPageState(boot: Boot, wire: Wire): PageState {
  const model = isCanvasBoot(boot) ? createModel(boot, wire.restore()) : null;
  return {
    boot,
    model,
    arrivedForReview: isCanvasBoot(boot) && model ? arrivedReviewFlags(boot, model) : {},
    readonly: !!boot.readonly || (boot.mode !== 'static' && CLOSED.includes(boot.meta?.status ?? '')),
    submission: boot.submission || null,
    submitting: false,
    newRevision: null,
    saveStatus: 'Saved',
    canvases: boot.canvases || [],
    startedAt: Date.now(),
  };
}

/** The JSON the agent receives: what was submitted, or what would be if the user submitted now. */
export function currentPayload(state: PageState): CanvasResponse | null {
  if (!hasCanvas(state)) return null;
  return state.submission || response(state.boot, state.model, state.startedAt);
}

/** The pending canvas to offer once this one is answered, preferring the same project. */
export function nextPendingCanvas({
  boot,
  readonly,
  canvases,
}: Pick<CanvasState, 'boot' | 'readonly' | 'canvases'>): CanvasMeta | undefined {
  const answeredHere = readonly && !boot.readonly && boot.mode !== 'static';
  if (!answeredHere) return undefined;
  const inSameProject = (canvas: CanvasMeta) => Number(canvas.session === boot.meta.session);
  return canvases
    .filter((canvas) => canvas.id !== boot.meta.id && canvas.status === 'pending')
    .sort((a, b) => inSameProject(b) - inSameProject(a))[0];
}
