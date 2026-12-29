// Everything a person fills in on one canvas, as `{ [block id]: answer }`. The server and the browser both use
// this, so what the page shows and what gets saved can't disagree. An answer is `{ type, ... }`; the rest of
// its shape belongs to its block's schema.
import { schemas } from '../blocks/schemas.ts';
import type {
  Annotation,
  AnswerField,
  Answers,
  CanvasDocument,
  CanvasMeta,
  CanvasResponse,
  ReviewFlags,
  SubmissionStatus,
  SummaryStats,
} from './types.ts';

export function initialBlocks(document: CanvasDocument): Answers {
  return Object.fromEntries(
    document.blocks.map((block) => [
      block.id,
      { type: block.type, ...schemas[block.type].initialAnswer(block) },
    ]),
  );
}

export const allFields = (blocks: Answers): AnswerField[] =>
  Object.values(blocks).flatMap((answer) => schemas[answer.type].fields(answer));

export function summaryStats(blocks: Answers, annotations: Annotation[]): SummaryStats {
  const fields = allFields(blocks);
  const count = (test: (field: AnswerField) => boolean) => fields.filter(test).length;
  return {
    total_fields: fields.length,
    ai_default_untouched: count((field) => field.source === 'ai_default' && field.untouched),
    ai_default_confirmed: count((field) => field.source === 'ai_default' && !field.untouched),
    user_overrides: count((field) => field.source === 'user_override'),
    user_inputs: count((field) => field.source === 'user_input' && !field.untouched),
    annotations: annotations.length,
    question_notes: Object.values(blocks).filter((answer) => answer.note).length,
  };
}

/** The response JSON the agent reads. docs/pages.md describes it; add fields, but don't rename or remove any. */
export function buildResponse({
  meta,
  revision,
  status,
  submittedAt,
  durationMs,
  blocks,
  annotations,
  generalNote,
}: {
  meta: CanvasMeta;
  revision: number;
  status: SubmissionStatus;
  submittedAt: string;
  durationMs: number;
  blocks: Answers;
  annotations: Annotation[];
  generalNote: string;
}): CanvasResponse {
  return {
    schema_version: '1.0',
    canvas_id: meta.id,
    ...(meta.slug ? { slug: meta.slug } : {}),
    ...(meta.session ? { session: meta.session } : {}),
    revision,
    status,
    submitted_at: submittedAt,
    duration_ms: Math.max(0, durationMs),
    summary_stats: summaryStats(blocks, annotations),
    blocks,
    annotations,
    general_note: generalNote,
  };
}

export function missingRequired(document: CanvasDocument, blocks: Answers): string[] {
  return document.blocks
    .filter((block) => block.required && !schemas[block.type].isAnswered(block, blocks[block.id]))
    .map((block) => block.id);
}

/**
 * Which answers a revision put up for review: `{ [block id]: boolean }`, or `{ [block id]: { rows: { [part]:
 * boolean } } }` for blocks whose parts are reviewed one by one.
 */
export function reviewFlags(blocks: Answers): ReviewFlags {
  return Object.fromEntries(
    Object.entries(blocks).map(([id, answer]) => {
      const parts = schemas[answer.type].reviewedParts(answer);
      if (!parts) return [id, !!answer.needs_review];
      const rows = Object.entries(parts).map(([part, field]) => [part, !!field.needs_review]);
      return [id, { rows: Object.fromEntries(rows) }];
    }),
  );
}

/** Put flags back on answers, changing them in place. */
export function applyReviewFlags(blocks: Answers, flags: ReviewFlags | undefined) {
  for (const [id, answer] of Object.entries(blocks)) {
    const flag = flags?.[id];
    if (!flag) continue;
    const parts = schemas[answer.type].reviewedParts(answer);
    if (!parts) {
      answer.needs_review = true;
      continue;
    }
    for (const [part, field] of Object.entries(parts)) {
      if (flag !== true && flag.rows[part]) field.needs_review = true;
    }
  }
}

/** Flags as the short list a revision's diff stores: `block` or `block/part`. */
export function listReviewFlags(flags: ReviewFlags): string[] {
  return Object.entries(flags).flatMap(([id, flag]) => {
    if (typeof flag === 'boolean') return flag ? [id] : [];
    return Object.keys(flag.rows)
      .filter((part) => flag.rows[part])
      .map((part) => `${id}/${part}`);
  });
}

export function parseReviewFlags(keys: string[]): ReviewFlags {
  const flags: ReviewFlags = {};
  for (const key of keys) {
    // A block ID never contains a slash, but a part's ID may.
    const slash = key.indexOf('/');
    if (slash < 0) {
      flags[key] = true;
      continue;
    }
    const id = key.slice(0, slash);
    const flag = flags[id];
    const rows = typeof flag === 'object' ? flag.rows : {};
    rows[key.slice(slash + 1)] = true;
    flags[id] = { rows };
  }
  return flags;
}
