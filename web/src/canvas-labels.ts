import type { CanvasMeta } from '../../core/types.ts';

/** The agent's harness, if the canvas recorded one; "agent" is just the placeholder for not knowing. */
export function harnessOf(canvas: Pick<CanvasMeta, 'harness'>): string {
  return canvas.harness === 'agent' ? '' : canvas.harness || '';
}

/** "harness · v2", or just the revision. */
export function canvasCaption(canvas: Pick<CanvasMeta, 'harness' | 'currentRev'>): string {
  return joinKnown([harnessOf(canvas), `v${canvas.currentRev}`]);
}

export function joinKnown(parts: (string | false | null | undefined)[], separator = ' · '): string {
  return parts.filter(Boolean).join(separator);
}

export const isPending = (canvas: Pick<CanvasMeta, 'status'>) => canvas.status === 'pending';
