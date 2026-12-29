// A plan the user can edit: reword, reorder, remove and add steps. `value` is the plan as it now stands, and
// `removed` holds the steps taken out of it.
import { answerField, isEmpty } from '../../core/answers.ts';
import { acceptField, carryField, defineBlock, type ValueAnswer } from '../../core/block.ts';
import { badRequest } from '../../core/errors.ts';
import { insertMissing } from '../../core/order.ts';
import type { Block } from '../../core/types.ts';

/** A step in an answer. One the user added has an ID the block doesn't list. */
export interface Step {
  id: string;
  text: string;
}

export interface PlannedStep extends Step {
  description?: string;
}

export interface StepsBlock extends Block {
  prompt: string;
  /** The agent's plan, which is also its suggestion. */
  steps: PlannedStep[];
  allow_add?: boolean;
}

export interface StepsAnswer extends ValueAnswer<Step[]> {
  removed: Step[];
}

const plain = ({ id, text }: Step): Step => ({ id, text });
export const suggestedSteps = (block: StepsBlock) => block.steps.map(plain);

const isStepList = (value: unknown): value is Step[] =>
  Array.isArray(value) &&
  value.every(
    (step) => typeof step?.id === 'string' && step.id && typeof step.text === 'string' && step.text.trim(),
  );

const isPlan = (value: unknown): value is Step[] =>
  isStepList(value) && new Set(value.map((step) => step.id)).size === value.length;

/**
 * The plan and what was taken out of it, with no step in both. Merging two tabs can put one there: reworded in one and
 * removed in the other. It stays removed, because doing less is the safer reading, and keeps the wording.
 */
export function separateSteps({ value, removed }: { value: Step[]; removed?: Step[] }) {
  const out = new Set(removed?.map((step) => step.id));
  const reworded = new Map(value.map((step) => [step.id, step]));
  return {
    value: value.filter((step) => !out.has(step.id)).map(plain),
    removed: (removed ?? []).map((step) => plain(reworded.get(step.id) ?? step)),
  };
}

/** The user's version of the old plan, brought up to the new one. */
function fitSteps(steps: Step[], oldBlock: StepsBlock, block: StepsBlock): Step[] {
  const before = new Map(oldBlock.steps.map((step) => [step.id, step.text]));
  const now = new Map(block.steps.map((step) => [step.id, step.text]));
  const adopted = new Set(block.steps.map((step) => step.text.trim()));
  return steps.flatMap(({ id, text }) => {
    // A step the user didn't reword takes the agent's new wording.
    if (now.has(id)) return { id, text: text === before.get(id) ? (now.get(id) ?? text) : text };
    // The user's own words stay, unless the agent has since taken them into the plan under an ID of its own.
    const isTheirs = text !== before.get(id);
    return isTheirs && !adopted.has(text.trim()) ? { id, text } : [];
  });
}

export default defineBlock<StepsBlock, StepsAnswer>({
  type: 'steps',

  example: `id: migration
prompt: My plan for the migration
steps:
  - { id: backup, text: Back up the orders table }
  - { id: column, text: "Add the new column, empty" }
  - { id: copy, text: Copy the values over in batches }`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'steps');
    check.uniqueIds(block.steps, 'id', 'step');
    for (const step of block.steps) {
      check.text(step, 'text');
      step.text = step.text.trim().replace(/\s*\n\s*/g, ' ');
      if (step.description !== undefined) check.text(step, 'description');
    }
    if (block.default !== undefined)
      check.fail('default', 'A plan has no default.', 'Write the steps as you suggest them, under steps:.');
  },

  initialAnswer: (block) => ({ ...answerField(suggestedSteps(block), suggestedSteps(block)), removed: [] }),

  isValidValue: (_block, value) => value === null || value === undefined || isPlan(value),

  // An emptied plan is an answer too: do none of it.
  isAnswered: (_block, answer) => !!answer && (!answer.untouched || !isEmpty(answer.value)),

  acceptAnswer(block, answer) {
    if (!isPlan(answer.value) || !isPlan(answer.removed ?? []))
      throw badRequest(`Invalid steps for ${block.id}`);
    const { value, removed } = separateSteps(answer);
    return { ...acceptField({ ...answer, value }, suggestedSteps(block)), removed };
  },

  carryAnswer({ oldBlock, block, answer, fresh, revision }) {
    if (answer.untouched || !isPlan(answer.value))
      return oldBlock.sig === block.sig ? fresh : { ...fresh, needs_review: true };
    const prior = separateSteps(answer);
    const kept = fitSteps(prior.value, oldBlock, block);
    const removed = fitSteps(prior.removed, oldBlock, block);
    const known = new Map([...block.steps.map(plain), ...kept].map((step) => [step.id, step]));
    const isRemoved = (id: string) => removed.some((step) => step.id === id);
    const listed = block.steps.map((step) => step.id).filter((id) => !isRemoved(id));
    const order = insertMissing(
      kept.map((step) => step.id),
      listed,
    );
    const carried = carryField({
      before: oldBlock,
      after: { sig: block.sig, default: suggestedSteps(block) },
      prior: { ...answer, value: order.flatMap((id) => known.get(id) ?? []) },
      fresh,
      isValid: () => true,
      revision,
    });
    return { ...carried, removed };
  },

  summarize(id, answer, summary) {
    const name = summary.code(id);
    const texts = answer.value.map((step) => step.text);
    if (answer.source === 'ai_default') {
      summary.answer(name, { ...answer, value: texts });
      return;
    }
    // Both plans in full would hide what is different, so the changes are listed instead.
    summary.answer(name, { value: texts, source: 'user_input', untouched: false });
    const suggested = new Map((answer.ai_default ?? []).map((step) => [step.id, step.text]));
    for (const { id: stepId, text } of answer.value) {
      const before = suggested.get(stepId);
      if (before === undefined) summary.note('Added', text);
      else if (before !== text) summary.note(`Reworded ${summary.code(stepId)}, was`, before);
    }
    for (const step of answer.removed)
      if (suggested.has(step.id)) summary.note('Removed', suggested.get(step.id));
  },
});
