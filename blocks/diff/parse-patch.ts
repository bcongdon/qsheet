// Reads a unified diff, as `git diff` prints it, into one edit per hunk. What it can't show it refuses: a change left
// out would be one the user never agreed to.
import type { DiffEdit } from './schema.ts';

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const NOT_LINES: [RegExp, string][] = [
  [/^(?:rename|copy) from /, 'renames or copies a file. Use git diff --no-renames'],
  [/^old mode /, 'changes the mode of a file'],
  [/^(?:Binary files|GIT binary patch)/, 'changes a binary file'],
  [/^(?:diff --(?:cc|combined) |@@@)/, 'is from a merge with conflicts'],
];
const NOTHING = '/dev/null';

/** What went wrong, for the author. */
export class PatchError extends Error {}

export function parsePatch(patch: string): DiffEdit[] {
  const lines = patch.split('\n');
  const edits: DiffEdit[] = [];
  let file: string | null = null;
  let gitHeader: string | null = null;
  let sawHunk = true; // whether the file under the last `diff --git` has had one

  const requireHunk = () => {
    if (!sawHunk) throw new PatchError(`The patch changes no lines in "${gitHeader}".`);
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const problem = NOT_LINES.find(([pattern]) => pattern.test(line));
    if (problem) throw new PatchError(`The patch ${problem[1]} ("${line}").`);
    if (line.startsWith('diff --git ')) {
      requireHunk();
      gitHeader = line;
      sawHunk = false;
      file = null;
    } else if (line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ')) {
      file = fileName(line, lines[index + 1], gitHeader);
      index++;
    } else if (line.startsWith('@@')) {
      if (file === null) throw new PatchError(`No file is named before "${line}".`);
      const hunk = readHunk(lines, index, file);
      edits.push(hunk.edit);
      index = hunk.end;
      sawHunk = true;
      continue;
    } else if (edits.length && /^[ +-]/.test(line) && line.trim())
      throw new PatchError(`"${line}" is after the lines its hunk says it has.`);
    index++;
  }
  requireHunk();
  if (!edits.length) throw new PatchError('The patch has no hunks.');
  return edits;
}

/** Reads the hunk whose header is at `start`. The header says how many lines it has, so that is where it ends. */
function readHunk(lines: string[], start: number, file: string): { edit: DiffEdit; end: number } {
  const header = lines[start];
  const match = header.match(HUNK);
  if (!match) throw new PatchError(`"${header}" doesn't say which lines it is about.`);
  const [, oldStart, oldCount = '1', newCount = '1'] = match;
  const before: string[] = [];
  const after: string[] = [];
  let firstChange: number | null = null;
  let index = start + 1;
  while (before.length < Number(oldCount) || after.length < Number(newCount)) {
    const line = lines[index];
    // Blank context lines often lose their space on the way.
    const mark = line === '' ? ' ' : line?.[0];
    if (line === undefined || !['+', '-', ' ', '\\'].includes(mark))
      throw new PatchError(
        `The hunk "${header}" is cut short${line === undefined ? '' : ` by "${line}"`}. If the patch contains a code fence, open the block with four backticks.`,
      );
    index++;
    if (mark === '\\') continue;
    if (mark !== ' ') firstChange ??= before.length;
    if (mark !== '+') before.push(line.slice(1));
    if (mark !== '-') after.push(line.slice(1));
  }
  if (before.length > Number(oldCount) || after.length > Number(newCount))
    throw new PatchError(`The hunk "${header}" has other lines than its header says.`);
  if (firstChange === null) throw new PatchError(`The hunk "${header}" changes nothing.`);
  // Numbered by the old file, which stays the same when another edit in the patch grows or shrinks.
  const line = Math.max(1, Number(oldStart) + firstChange);
  const edit = { id: `${file}:${line}`, file, line, before: before.join('\n'), after: after.join('\n') };
  return { edit, end: index };
}

/** The file two `---` and `+++` lines are about, without the prefixes git puts before each side. */
function fileName(oldLine: string, newLine: string, gitHeader: string | null): string {
  const before = readPath(oldLine.slice(4));
  const after = readPath(newLine.slice(4));
  const path = after === NOTHING ? before : after;
  return hasPrefixes(before, after, gitHeader) ? path.slice(2) : path;
}

/**
 * Git writes `a/` and `b/`, or other letters with diff.mnemonicPrefix, unless it is told not to. The two always differ,
 * which tells them from a folder with a name of one letter.
 */
function hasPrefixes(before: string, after: string, gitHeader: string | null) {
  const header = gitHeader?.match(/^diff --git "?([a-z])\/.* "?([a-z])\//);
  if (gitHeader !== null) return !!header && header[1] !== header[2];
  const isPrefixed = (path: string, prefix: string) => path === NOTHING || path.startsWith(prefix);
  return isPrefixed(before, 'a/') && isPrefixed(after, 'b/');
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };

/** Git puts quotes around a name with unusual characters and writes each byte of those in octal. */
function readPath(text: string): string {
  if (!text.startsWith('"')) return text.replace(/\t.*$/, '');
  const quoted = text.slice(1, text.lastIndexOf('"'));
  const bytes = [...quoted.matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)].flatMap(([, octal, escaped, plain]) => {
    if (octal) return [parseInt(octal, 8)];
    return [...new TextEncoder().encode(plain ?? ESCAPES[escaped] ?? escaped)];
  });
  return new TextDecoder().decode(new Uint8Array(bytes));
}
