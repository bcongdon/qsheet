// What a block schema gets when it doesn't say otherwise. blocks/README.md describes each member.
import { answerField, isEmpty } from './answers.mjs';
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
 * block or one part of it, with its `sig` and `default`. What the user chose or confirmed stays theirs, whatever
 * the agent suggests now; what they never touched follows the suggestion.
 */
export function carryField({ before, after, prior, fresh, isValid, revision }) {
  if (!prior) return fresh;
  const isChanged = before.sig !== after.sig;
  const review = isChanged ? { needs_review: true } : {};
  if (prior.untouched) return { ...fresh, ...review };
  if (isChanged && !isValid(prior.value))
    return { ...fresh, ...answerField(null, after.default, false), ...review };
  return {
    ...fresh,
    ...prior,
    ...answerField(prior.value, after.default, false),
    carried_from_revision: revision,
    ...review,
  };
}

/** `carryField` for a block whose answer is one value. Takes what `carryAnswer` gets. */
export function carryValue({ oldBlock, block, answer, fresh, revision }, isValidValue) {
  return carryField({
    before: oldBlock,
    after: block,
    prior: answer,
    fresh,
    isValid: (value) => isValidValue(block, value),
    revision,
  });
}

export function defineBlock(definition) {
  const isValidValue = definition.isValidValue ?? isAnyJSON;
  return {
    rawBody: undefined,
    isValidValue,
    acceptAnswer: (block, answer) => acceptValue(block, answer, isValidValue),
    isAnswered: (block, answer) => !isEmpty(answer?.value),
    carryAnswer: (revised) => carryValue(revised, isValidValue),
    signedParts: () => [],
    fields: (answer) => [answer],
    reviewedParts: () => null,
    imageRefs: () => [],
    summarize: (id, answer, summary) => summary.answer(summary.code(id), answer),
    ...definition,
  };
}
