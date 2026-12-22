// Checks what the browser submitted and turns it into the response the agent reads.
import { schemas } from '../blocks/schemas.mjs';
import { badRequest, httpError } from '../core/errors.mjs';
import { buildResponse, initialBlocks } from '../core/form.mjs';

const STATUSES = ['submitted', 'cancelled', 'timeout'];

function acceptBlocks(document, submitted) {
  const blocks = { ...initialBlocks(document), ...submitted };
  for (const block of document.blocks) {
    const answer = blocks[block.id];
    if (!answer || answer.type !== block.type) throw badRequest(`Invalid response for ${block.id}`);
    blocks[block.id] = schemas[block.type].acceptAnswer(block, answer);
  }
  const ids = new Set(document.blocks.map((block) => block.id));
  const unknown = Object.keys(blocks).find((id) => !ids.has(id));
  if (unknown !== undefined) throw badRequest(`Unknown response block ${unknown}`);
  return blocks;
}

const isAnnotation = (annotation) =>
  !!annotation &&
  typeof annotation.id === 'string' &&
  typeof annotation.block_id === 'string' &&
  typeof annotation.comment === 'string' &&
  Array.isArray(annotation.heading_path);

export function acceptSubmission({ meta, document }, payload, submittedAt) {
  const revision = payload.revision ?? payload.rev ?? meta.currentRev;
  if (revision !== meta.currentRev) throw httpError(409, 'Cannot submit an outdated revision');
  const blocks = acceptBlocks(document, payload.blocks);
  const annotations = payload.annotations || [];
  if (!Array.isArray(annotations) || !annotations.every(isAnnotation))
    throw badRequest('Invalid inline annotations');
  if (payload.general_note !== undefined && typeof payload.general_note !== 'string')
    throw badRequest('Invalid general note');
  const status = payload.status || 'submitted';
  if (!STATUSES.includes(status)) throw badRequest('Invalid response status');
  return buildResponse({
    meta,
    revision,
    status,
    submittedAt,
    durationMs: Number(payload.duration_ms) || 0,
    blocks,
    annotations,
    generalNote: payload.general_note || '',
  });
}
