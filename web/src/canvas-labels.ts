/** The agent's harness, if the canvas recorded one; "agent" is just the placeholder for not knowing. */
export function harnessOf(canvas) {
  return canvas.harness === 'agent' ? '' : canvas.harness || '';
}

/** "harness · v2", or just the revision. */
export function canvasCaption(canvas) {
  return joinKnown([harnessOf(canvas), `v${canvas.currentRev}`]);
}

export function joinKnown(parts, separator = ' · ') {
  return parts.filter(Boolean).join(separator);
}

export const isPending = (canvas) => canvas.status === 'pending';
