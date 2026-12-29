// What happens to a person's answers and notes when the agent publishes a new revision.
import { schemas } from '../blocks/schemas.ts';
import { initialBlocks, listReviewFlags, reviewFlags } from '../core/form.ts';
import type { Annotation, Answers, CanvasDocument, Draft, FormAnswers, RevisionDiff } from '../core/types.ts';
import { diffProse } from './prose-diff.ts';

/** The answers to start a revision with. `saved` are the earlier answers and `revision` the one they are from. */
function carryBlocks(
  oldDocument: CanvasDocument,
  document: CanvasDocument,
  saved: Answers,
  revision: number,
): Answers {
  const blocks = initialBlocks(document);
  for (const block of document.blocks) {
    const oldBlock = oldDocument.blocks.find((old) => old.id === block.id && old.type === block.type);
    const answer = saved[block.id];
    // A note on the question stays while there is a question with that ID, even one of another type.
    if (answer?.note) blocks[block.id].note = answer.note;
    if (!oldBlock || !answer) continue;
    const fresh = blocks[block.id];
    const carried = schemas[block.type].carryAnswer({ oldBlock, block, answer, fresh, revision });
    // Drafts are saved as the browser sent them, so don't rely on the type one claims.
    blocks[block.id] = { ...carried, type: block.type, ...(answer.note ? { note: answer.note } : {}) };
  }
  return blocks;
}

/** Keep each annotation by the text it quotes, even if that moved, and flag it when the text around it changed. */
function carryAnnotation(
  annotation: Annotation,
  oldDocument: CanvasDocument,
  document: CanvasDocument,
  revision: number,
): Annotation {
  const { block_id: blockId, quote } = annotation;
  const old = oldDocument.prose.find((segment) => segment.block_id === blockId);
  const target =
    document.prose.find(
      (segment) => segment.block_id === blockId && (!quote || segment.markdown.includes(quote)),
    ) || document.prose.find((segment) => quote && segment.markdown.includes(quote));
  const carried = { ...annotation };
  if (target) {
    carried.block_id = target.block_id;
    carried.heading_path = target.heading_path;
  }
  if (old?.markdown !== target?.markdown) {
    carried.needs_review = true;
    carried.edited_in_revision = revision;
  }
  return carried;
}

/** The draft and the diff of revision `revision`. `saved` is the draft or submission of the one before it. */
export function reviseDraft({
  oldDocument,
  document,
  saved,
  revision,
  note,
}: {
  oldDocument: CanvasDocument;
  document: CanvasDocument;
  saved: Partial<FormAnswers>;
  revision: number;
  note?: string;
}): { draft: Draft; diff: RevisionDiff } {
  const blocks = carryBlocks(oldDocument, document, saved.blocks || {}, revision - 1);
  const draft: Draft = {
    rev: revision,
    updatedAt: new Date().toISOString(),
    blocks,
    annotations: (saved.annotations || []).map((annotation) =>
      carryAnnotation(annotation, oldDocument, document, revision),
    ),
    general_note: saved.general_note || '',
  };
  const diff: RevisionDiff = {
    from: revision - 1,
    to: revision,
    note: note || '',
    prose: diffProse(oldDocument.prose, document.prose),
    blocks: document.blocks.map((block) => ({
      id: block.id,
      sig: block.sig,
      previous_sig: oldDocument.blocks.find((old) => old.id === block.id)?.sig,
    })),
    // Answers this revision put up for review, kept apart from the draft so the browser can restore them after a reset.
    review: listReviewFlags(reviewFlags(blocks)),
  };
  return { draft, diff };
}
