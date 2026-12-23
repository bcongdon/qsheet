import type { Answer, Answers } from '../core/types.ts';

/** One stored answer, read as the answer type of its block (for example TriageAnswer from blocks/triage/schema.ts). */
export function answerAs<A extends Answer>(response: { blocks?: Answers }, id: string): A {
  return response.blocks![id] as A;
}
