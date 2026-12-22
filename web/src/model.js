// The page's form state: `{ blocks, annotations, general_note, rev }`. The rules for answers are in core/, shared
// with the server.
import * as form from '../../core/form.mjs';

export { answerField as field, equal } from '../../core/answers.mjs';
export { initialBlocks } from '../../core/form.mjs';

/** Fresh answers, with any saved ones that still fit their question on top. */
export function createModel(boot, restored) {
  const blocks = form.initialBlocks(boot.document);
  for (const block of boot.document.blocks) {
    const saved = restored?.blocks?.[block.id];
    if (saved?.type === block.type) blocks[block.id] = structuredClone(saved);
  }
  return {
    blocks,
    annotations: structuredClone(restored?.annotations || []),
    general_note: restored?.general_note || '',
    rev: boot.rev || boot.meta.currentRev,
  };
}

// The answers a revision flagged for review: from the server's revision diff when it lists them, else from the
// answers as loaded.
export function arrivedReviewFlags(boot, model) {
  const listed = boot.diff?.review;
  return Array.isArray(listed) ? form.parseReviewFlags(listed) : reviewFlags(model);
}

export const reviewFlags = (model) => form.reviewFlags(model.blocks);

export function applyReviewFlags(model, flags) {
  form.applyReviewFlags(model.blocks, flags);
  return model;
}

export const fields = (model) => form.allFields(model.blocks);

export const stats = (model) => form.summaryStats(model.blocks, model.annotations);

export function response(boot, model, started, status = 'submitted') {
  return form.buildResponse({
    meta: boot.meta,
    revision: model.rev,
    status,
    submittedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    blocks: structuredClone(model.blocks),
    annotations: structuredClone(model.annotations),
    generalNote: model.general_note,
  });
}

export const missingRequired = (document, model) => form.missingRequired(document, model.blocks);
