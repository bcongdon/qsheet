// Answers to a list whose rows each take an action and a note, as triage rows and the edits of a diff do. The answer
// is `{ rows: { [row id]: { action, note } } }`, with `action` and `note` both attributed fields. Rows are signed one
// by one, so editing one leaves the other answers alone.
import { answerField, isEmpty, type Picked } from './answers.ts';
import { acceptField, carryField, type BlockSchema } from './block.ts';
import { badRequest } from './errors.ts';
import type { Answer, AnswerField, Block } from './types.ts';

export interface ActionRow {
  id: string;
  /** Changes when the row does. See cli/signature.ts. */
  sig?: string;
  default?: Picked;
  disabled?: boolean;
}

export interface ActionRowAnswer {
  action: AnswerField<Picked>;
  note: AnswerField<string>;
}

export interface ActionRowsAnswer extends Answer {
  rows: Record<string, ActionRowAnswer>;
}

interface RowRules<B> {
  rowsOf(block: B): ActionRow[];
  isValidAction(block: B, value: unknown): boolean;
  /** The action of a row without a suggestion: `[]` where several can be picked, else null. */
  noAction(block: B): Picked;
  /** Whether a row whose ID is new may be an old one under another ID, if what it says is the same. */
  canMove?: boolean;
}

type RowMembers =
  | 'initialAnswer'
  | 'isValidValue'
  | 'isAnswered'
  | 'acceptAnswer'
  | 'carryAnswer'
  | 'fields'
  | 'reviewedParts'
  | 'summarize';

/** The old row each new one continues, by the new one's ID. The same content comes before the same ID. */
function matchRows(oldRows: ActionRow[], rows: ActionRow[], canMove: boolean) {
  const matches = new Map<string, ActionRow>();
  const rules: ((old: ActionRow, row: ActionRow) => boolean)[] = [
    (old, row) => old.id === row.id && old.sig === row.sig,
    (old, row) => canMove && old.sig === row.sig,
    (old, row) => old.id === row.id,
  ];
  const unclaimed = new Set(oldRows);
  for (const isMatch of rules)
    for (const row of rows) {
      if (matches.has(row.id)) continue;
      const old = [...unclaimed].find((candidate) => isMatch(candidate, row));
      if (!old) continue;
      unclaimed.delete(old);
      matches.set(row.id, old);
    }
  return matches;
}

// What a missing action amounts to: `acceptField` works the rest out afresh.
const MISSING_ACTION: AnswerField<Picked> = { value: null, source: 'user_input', untouched: false };

/** The members of a block schema that deal with the answer, for a block made of such rows. */
export function actionRows<B extends Block>({
  rowsOf,
  isValidAction,
  noAction,
  canMove = false,
}: RowRules<B>): Pick<BlockSchema<B, ActionRowsAnswer>, RowMembers> {
  function acceptRow(block: B, row: ActionRow, submitted: ActionRowAnswer | undefined) {
    const name = `${block.id}/${row.id}`;
    if (!submitted || !isValidAction(block, submitted.action?.value))
      throw badRequest(`Invalid action for ${name}`);
    if (!submitted.note || typeof submitted.note.value !== 'string')
      throw badRequest(`Invalid note for ${name}`);
    return {
      ...submitted,
      action: acceptField(submitted.action ?? MISSING_ACTION, row.default),
      note: acceptField(submitted.note, undefined),
    };
  }

  return {
    initialAnswer(block) {
      const initialRow = (row: ActionRow): ActionRowAnswer => ({
        action: answerField(row.default ?? noAction(block), row.default),
        note: answerField('', undefined),
      });
      return { rows: Object.fromEntries(rowsOf(block).map((row) => [row.id, initialRow(row)])) };
    },

    isValidValue: isValidAction,

    isAnswered: (block, answer) =>
      rowsOf(block).every((row) => row.disabled || !isEmpty(answer?.rows[row.id]?.action.value)),

    acceptAnswer(block, answer) {
      const rows = { ...answer.rows };
      for (const row of rowsOf(block)) rows[row.id] = acceptRow(block, row, rows[row.id]);
      if (Object.keys(rows).length > rowsOf(block).length)
        throw badRequest(`Unknown response row in ${block.id}`);
      return { ...answer, rows };
    },

    carryAnswer({ oldBlock, block, answer, fresh, revision }) {
      const rows = { ...fresh.rows };
      const oldRows = matchRows(rowsOf(oldBlock), rowsOf(block), canMove);
      for (const row of rowsOf(block)) {
        const oldRow = oldRows.get(row.id);
        const prior = oldRow && answer.rows?.[oldRow.id];
        if (!oldRow || !prior) continue;
        rows[row.id] = {
          action: carryField({
            before: oldRow,
            after: row,
            prior: prior.action,
            fresh: fresh.rows[row.id].action,
            isValid: (value) => isValidAction(block, value),
            revision,
          }),
          // A note is the user's own words, so it stays whatever happens to the row.
          note: { ...fresh.rows[row.id].note, ...prior.note },
        };
      }
      return { ...fresh, rows };
    },

    fields: (answer) => Object.values(answer.rows).flatMap((row) => [row.action, row.note]),

    reviewedParts: (answer) =>
      Object.fromEntries(Object.entries(answer.rows).map(([id, row]) => [id, row.action])),

    summarize(id, answer, summary) {
      for (const [rowId, row] of Object.entries(answer.rows))
        summary.answer(`${summary.code(id)} / ${summary.code(rowId)}`, row.action, row.note?.value);
    },
  };
}
