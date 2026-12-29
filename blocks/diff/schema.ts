// Edits to accept or reject one by one, written out or as a patch. The answer has the shape of a triage: `{ rows:
// { [edit id]: { action, note } } }`, where the action is `accept` or `reject`. See core/action-rows.ts.
import { actionRows, type ActionRow, type ActionRowsAnswer } from '../../core/action-rows.ts';
import { defineBlock, isPick } from '../../core/block.ts';
import type { Check } from '../../core/check.ts';
import { messageOf } from '../../core/errors.ts';
import type { Block } from '../../core/types.ts';
import { parsePatch } from './parse-patch.ts';

export const ACTIONS = [
  { value: 'accept', label: 'Accept', key: 'a' },
  { value: 'reject', label: 'Reject', key: 'r' },
];
const ACTION_VALUES = ACTIONS.map((action) => action.value);

export interface DiffEdit extends ActionRow {
  file: string;
  /** Where the change starts in the file as it is now. */
  line?: number;
  before: string;
  after: string;
  rationale?: string;
  default?: string;
}

export interface DiffBlock extends Block {
  prompt: string;
  /** One per hunk when the author gave a patch. */
  edits: DiffEdit[];
  /** A unified diff, in place of `edits`. `validate` turns it into them. */
  patch?: string;
  /** The suggestion for every edit without one of its own. */
  default?: string;
  allow_notes?: boolean;
}

export type DiffAnswer = ActionRowsAnswer;

function readPatch(block: DiffBlock, patch: unknown, check: Check): DiffEdit[] {
  if (block.edits !== undefined)
    check.fail('edits', 'A diff has either edits or a patch, not both.', 'Remove one of them.');
  if (typeof patch !== 'string')
    check.fail('patch', 'Invalid patch.', 'Put the output of git diff below a --- line.');
  try {
    return parsePatch(patch);
  } catch (error) {
    check.fail(
      'patch',
      messageOf(error),
      'Paste the output of git diff, and describe renames and binary files in prose.',
    );
  }
}

/** The two sides of an edit the author wrote out. */
function readSides(edit: DiffEdit, check: Check) {
  for (const key of ['before', 'after'] as const) {
    edit[key] ??= '';
    if (typeof edit[key] !== 'string')
      check.fail(key, `Invalid ${key} on edit ${edit.id}.`, `Use ${key}: | followed by indented text.`);
    // A YAML text block ends in a line break that isn't part of the edit.
    edit[key] = edit[key].replace(/\n$/, '');
  }
}

function validateEdit(edit: DiffEdit, block: DiffBlock, check: Check) {
  check.text(edit, 'file');
  if (edit.line !== undefined && !Number.isInteger(edit.line))
    check.fail('line', `Invalid line on edit ${edit.id}.`, 'Use a line number, without quotes.');
  if (edit.before === edit.after)
    check.fail('after', `Edit ${edit.id} changes nothing.`, 'Give before: and after: different text.');
  if (edit.rationale !== undefined) check.text(edit, 'rationale');
  edit.default ??= block.default;
  if (edit.default === undefined) delete edit.default;
  check.defaultWithin(edit, ACTION_VALUES, false);
}

export default defineBlock<DiffBlock, DiffAnswer>({
  type: 'diff',

  example: `id: retries
prompt: Two edits to the retry settings
default: accept
edits:
  - { id: count, file: retry.yaml, line: 8, before: "max_retries: 5", after: "max_retries: 2" }
  - { id: limit, file: retry.yaml, line: 14, before: "", after: "limit: 30s" }`,

  rawBody: 'patch',

  validate(block, check) {
    check.text(block, 'prompt');
    check.defaultWithin(block, ACTION_VALUES, false);
    const isPatch = block.patch !== undefined;
    if (isPatch) block.edits = readPatch(block, block.patch, check);
    delete block.patch;
    check.list(block, 'edits');
    check.uniqueIds(block.edits, 'id', 'edit');
    if (!isPatch) for (const edit of block.edits) readSides(edit, check);
    for (const edit of block.edits) validateEdit(edit, block, check);
  },

  // The line number isn't signed: an edit is the same one when something above it moves it.
  signedParts: (block) =>
    block.edits.map((edit) => ({
      part: edit,
      content: { file: edit.file, before: edit.before, after: edit.after },
    })),

  ...actionRows<DiffBlock>({
    rowsOf: (block) => block.edits,
    isValidAction: (_block, value) => isPick(value, ACTION_VALUES, false),
    noAction: () => null,
    // The ID of an edit in a patch has its line in it, and that changes when the agent applies another edit above.
    canMove: true,
  }),
});
