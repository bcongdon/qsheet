/**
 * Compares two texts line by line. Returns the lines in order, each `{ type, text }` where type is
 * 'ctx' (in both), 'del' (only in `before`) or 'add' (only in `after`).
 */
export type DiffType = 'ctx' | 'del' | 'add';

export interface DiffLine {
  type: DiffType;
  text: string;
}

export function lineDiff(before: string, after: string): DiffLine[] {
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  const common = commonLineCounts(oldLines, newLines);
  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    const oldLeft = i < oldLines.length;
    const newLeft = j < newLines.length;
    if (oldLeft && newLeft && oldLines[i] === newLines[j]) {
      result.push({ type: 'ctx', text: oldLines[i] });
      i++;
      j++;
    } else if (newLeft && (!oldLeft || common[i][j + 1] > common[i + 1][j])) {
      result.push({ type: 'add', text: newLines[j] });
      j++;
    } else {
      result.push({ type: 'del', text: oldLines[i] });
      i++;
    }
  }
  return result;
}

/** counts[i][j]: the most lines the two texts can keep in common from old line i and new line j onwards. */
function commonLineCounts(oldLines: string[], newLines: string[]) {
  const counts = Array.from({ length: oldLines.length + 1 }, () => new Uint32Array(newLines.length + 1));
  for (let i = oldLines.length - 1; i >= 0; i--)
    for (let j = newLines.length - 1; j >= 0; j--)
      counts[i][j] =
        oldLines[i] === newLines[j] ? counts[i + 1][j + 1] + 1 : Math.max(counts[i + 1][j], counts[i][j + 1]);
  return counts;
}
