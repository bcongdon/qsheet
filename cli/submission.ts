// Checks what the browser submitted and turns it into the response the agent reads.
import { schemas } from '../blocks/schemas.ts';
import { badRequest, httpError } from '../core/errors.ts';
import { buildResponse, initialBlocks } from '../core/form.ts';
import type {
  Annotation,
  Answer,
  Answers,
  Canvas,
  CanvasDocument,
  CanvasResponse,
  SubmissionStatus,
} from '../core/types.ts';

/** What the browser posts. Nothing in it is trusted until `acceptSubmission` has checked it. */
export interface SubmissionPayload {
  revision?: unknown;
  rev?: unknown;
  blocks?: Record<string, Answer | null | undefined>;
  annotations?: unknown;
  general_note?: unknown;
  status?: unknown;
  duration_ms?: unknown;
}

const STATUSES: string[] = ['submitted', 'cancelled', 'timeout'];
const isStatus = (value: unknown): value is SubmissionStatus => STATUSES.some((status) => status === value);

function acceptBlocks(document: CanvasDocument, submitted: SubmissionPayload['blocks']): Answers {
  const blocks = { ...initialBlocks(document), ...submitted };
  const accepted: Answers = {};
  for (const block of document.blocks) {
    const answer = blocks[block.id];
    if (!answer || answer.type !== block.type) throw badRequest(`Invalid response for ${block.id}`);
    // The note is about the question and belongs to no block type, so the schemas never see it.
    const { note, ...own } = answer;
    if (note !== undefined && typeof note !== 'string') throw badRequest(`Invalid note on ${block.id}`);
    accepted[block.id] = schemas[block.type].acceptAnswer(block, own);
    if (note) accepted[block.id].note = note;
  }
  const ids = new Set(document.blocks.map((block) => block.id));
  const unknown = Object.keys(blocks).find((id) => !ids.has(id));
  if (unknown !== undefined) throw badRequest(`Unknown response block ${unknown}`);
  return accepted;
}

function isAnnotation(annotation: unknown): annotation is Annotation {
  if (!annotation || typeof annotation !== 'object') return false;
  const fields = annotation as Record<string, unknown>;
  return (
    typeof fields.id === 'string' &&
    typeof fields.block_id === 'string' &&
    typeof fields.comment === 'string' &&
    Array.isArray(fields.heading_path)
  );
}

export function acceptSubmission(
  { meta, document }: Pick<Canvas, 'meta' | 'document'>,
  payload: SubmissionPayload,
  submittedAt: string,
): CanvasResponse {
  const revision = payload.revision ?? payload.rev ?? meta.currentRev;
  if (revision !== meta.currentRev) throw httpError(409, 'Cannot submit an outdated revision');
  const blocks = acceptBlocks(document, payload.blocks);
  const annotations = payload.annotations || [];
  if (!Array.isArray(annotations) || !annotations.every(isAnnotation))
    throw badRequest('Invalid inline annotations');
  if (payload.general_note !== undefined && typeof payload.general_note !== 'string')
    throw badRequest('Invalid general note');
  const status = payload.status || 'submitted';
  if (!isStatus(status)) throw badRequest('Invalid response status');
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
