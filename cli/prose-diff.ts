import type { ProseEdit, ProseSegment } from '../core/types.ts';

/** Where a path on diagonal `k` steps from: down from `k + 1` (an addition) or right from `k - 1` (a removal). */
function previousDiagonal(furthest: Map<number, number>, k: number, depth: number): number {
  const goesDown =
    k === -depth || (k !== depth && (furthest.get(k - 1) ?? -Infinity) < (furthest.get(k + 1) ?? -Infinity));
  return goesDown ? k + 1 : k - 1;
}

/** For each number of edits, how far each diagonal had got before that round. */
function shortestEditTrace(before: ProseSegment[], after: ProseSegment[]): Map<number, number>[] {
  const trace: Map<number, number>[] = [];
  const furthest = new Map([[1, 0]]);
  for (let depth = 0; ; depth++) {
    trace.push(new Map(furthest));
    for (let k = -depth; k <= depth; k += 2) {
      const from = previousDiagonal(furthest, k, depth);
      let x = (furthest.get(from) ?? 0) + (from < k ? 1 : 0);
      let y = x - k;
      while (x < before.length && y < after.length && before[x].markdown === after[y].markdown) {
        x++;
        y++;
      }
      furthest.set(k, x);
      if (x >= before.length && y >= after.length) return trace;
    }
  }
}

/** Myers shortest-edit-path diff of two lists of prose segments, each marked unchanged, added or removed. */
export function diffProse(before: ProseSegment[], after: ProseSegment[]): ProseEdit[] {
  const trace = shortestEditTrace(before, after);
  const edits: ProseEdit[] = [];
  let x = before.length;
  let y = after.length;
  // Walk the path back from the end.
  for (let depth = trace.length - 1; depth >= 0; depth--) {
    const furthest = trace[depth];
    const from = previousDiagonal(furthest, x - y, depth);
    const previousX = furthest.get(from) ?? 0;
    const previousY = previousX - from;
    while (x > previousX && y > previousY) {
      edits.push({ ...after[y - 1], type: 'unchanged' });
      x--;
      y--;
    }
    if (depth === 0) break;
    if (x === previousX) {
      edits.push({ ...after[y - 1], type: 'added' });
      y--;
    } else {
      edits.push({ ...before[x - 1], type: 'removed' });
      x--;
    }
  }
  return edits.reverse();
}
