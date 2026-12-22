// What a block schema gets when it doesn't say otherwise. blocks/README.md describes each member.
import { answerField } from './answers.mjs';
import { badRequest } from './errors.mjs';

export const MAX_ANSWER_BYTES = 64 * 1024;

export function fitsAnswerLimit(value) {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length <= MAX_ANSWER_BYTES;
  } catch {
    return false; // cyclic, so it can't be stored
  }
}

const isUnanswered = (value) => value === null || value === undefined;

/** The default rule for values: anything JSON can hold, up to a size. */
export const isAnyJSON = (block, value) => isUnanswered(value) || fitsAnswerLimit(value);

/** Whether `value` picks from `allowed`: one of them, or a list without repeats when `multi`. No pick is fine. */
export function isPick(value, allowed, multi) {
  if (isUnanswered(value)) return true;
  if (!multi) return !Array.isArray(value) && allowed.includes(value);
  return (
    Array.isArray(value) &&
    new Set(value).size === value.length &&
    value.every((item) => allowed.includes(item))
  );
}

/** Rebuild a submitted field, working out who chose the value instead of believing the browser. */
export function acceptField(field, defaultValue) {
  return { ...field, ...answerField(field.value, defaultValue, field.untouched === true) };
}

export function acceptValue(block, answer, isValidValue) {
  if (!isValidValue(block, answer.value)) throw badRequest(`Invalid response value for ${block.id}`);
  return acceptField(answer, block.default);
}

/**
 * Carry one answered field into a new revision. `before` and `after` are the question then and now: a whole
 * block or one part of it, with its `sig` and `default`.
 */
export function carryField({ before, after, prior, fresh, isValid, revision }) {
  if (!prior) return fresh;
  const carried = {
    ...fresh,
    ...prior,
    ...answerField(prior.value, after.default, prior.untouched),
    carried_from_revision: revision,
  };
  if (before.sig === after.sig) {
    const isUsersOwn = ['user_override', 'user_input'].includes(prior.source);
    return isUsersOwn ? carried : fresh;
  }
  if (!isValid(prior.value))
    return { ...fresh, ...answerField(null, after.default, false), needs_review: true };
  return { ...carried, needs_review: true };
}

export function defineBlock(definition) {
  const isValidValue = definition.isValidValue ?? isAnyJSON;
  return {
    rawBody: undefined,
    isValidValue,
    acceptAnswer: (block, answer) => acceptValue(block, answer, isValidValue),
    carryAnswer: ({ oldBlock, block, answer, fresh, revision }) =>
      carryField({
        before: oldBlock,
        after: block,
        prior: answer,
        fresh,
        isValid: (value) => isValidValue(block, value),
        revision,
      }),
    signedParts: () => [],
    fields: (answer) => [answer],
    reviewedParts: () => null,
    imageRefs: () => [],
    summarize: (id, answer, summary) => summary.answer(summary.code(id), answer),
    ...definition,
  };
}
