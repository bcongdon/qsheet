// What a block schema is, and what it gets when it doesn't say otherwise. blocks/README.md describes each member.
import { answerField, isEmpty } from './answers.ts';
import type { Check } from './check.ts';
import { badRequest } from './errors.ts';
import type { Answer, AnswerField, Block } from './types.ts';

/** A question and its answer around a revision. `fresh` is the new question's initial answer. */
export interface Revised<B = Block, A = Answer> {
  oldBlock: B;
  block: B;
  answer: A;
  fresh: A;
  /** The revision `answer` is from. */
  revision: number;
}

/** Reads and replaces one image path in a block. */
export interface ImageRef {
  get(): string;
  set(src: string): void;
}

/** What `summarize` writes the Markdown summary with. */
export interface Summary {
  answer(label: string, field: AnswerField | undefined, note?: string): void;
  note(label: string, text: string | undefined): void;
  /** A value in backticks. */
  code(value: unknown): string;
}

/**
 * The rules of one block type. `B` is its question and `A` its answer. These are methods, not properties holding
 * functions, so that a schema for one type of block also counts as a `BlockSchema`, which is how the rest of the code
 * uses it: it only ever passes a block to the schema of the same type.
 */
export interface BlockSchema<B extends Block = Block, A = Answer> {
  type: string;
  example: string;
  rawBody?: string;
  validate(block: B, check: Check): void;
  initialAnswer(block: B): Omit<A, 'type'>;
  isValidValue(block: B, value: unknown): boolean;
  isAnswered(block: B, answer: A | undefined): boolean;
  acceptAnswer(block: B, answer: A): A;
  carryAnswer(revised: Revised<B, A>): A;
  signedParts(block: B): { part: { sig?: string }; content: unknown }[];
  fields(answer: A): AnswerField[];
  reviewedParts(answer: A): Record<string, AnswerField> | null;
  imageRefs(block: B): ImageRef[];
  summarize(id: string, answer: A, summary: Summary): void;
}

type RequiredMembers = 'type' | 'example' | 'validate' | 'initialAnswer';

/** What a block type has to say for itself: a few members are required, and the rest have defaults. */
export type BlockDefinition<B extends Block, A> = Pick<BlockSchema<B, A>, RequiredMembers> &
  Partial<BlockSchema<B, A>>;

/** The answer of a block that has one value. */
export type ValueAnswer<Value = unknown> = Answer & AnswerField<Value>;

type IsValidValue<B> = (block: B, value: unknown) => boolean;

export const MAX_ANSWER_BYTES = 64 * 1024;

export function fitsAnswerLimit(value: unknown): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length <= MAX_ANSWER_BYTES;
  } catch {
    return false; // cyclic, so it can't be stored
  }
}

const isUnanswered = (value: unknown) => value === null || value === undefined;

/** The default rule for values: anything JSON can hold, up to a size. */
export const isAnyJSON = (_block: Block, value: unknown) => isUnanswered(value) || fitsAnswerLimit(value);

/** Whether `value` picks from `allowed`: one of them, or a list without repeats when `multi`. No pick is fine. */
export function isPick(value: unknown, allowed: string[], multi: boolean): boolean {
  if (isUnanswered(value)) return true;
  if (!multi) return !Array.isArray(value) && allowed.includes(value as string);
  return (
    Array.isArray(value) &&
    new Set(value).size === value.length &&
    value.every((item) => allowed.includes(item))
  );
}

/** Rebuild a submitted field, working out who chose the value instead of believing the browser. */
export function acceptField<Field extends AnswerField>(
  field: Field,
  defaultValue: Field['value'] | undefined,
): Field {
  return { ...field, ...answerField(field.value, defaultValue, field.untouched === true) };
}

export function acceptValue<B extends Block, A extends ValueAnswer>(
  block: B,
  answer: A,
  isValidValue: IsValidValue<B>,
): A {
  if (!isValidValue(block, answer.value)) throw badRequest(`Invalid response value for ${block.id}`);
  return acceptField(answer, block.default);
}

type Question = { sig?: string; default?: unknown };

/**
 * Carry one answered field into a new revision. `before` and `after` are the question then and now: a whole
 * block or one part of it, with its `sig` and `default`. What the user chose or confirmed stays theirs, whatever
 * the agent suggests now; what they never touched follows the suggestion.
 */
export function carryField<Field extends AnswerField>({
  before,
  after,
  prior,
  fresh,
  isValid,
  revision,
}: {
  before: Question;
  after: Question;
  prior: Field | undefined;
  fresh: Field;
  isValid: (value: unknown) => boolean;
  revision: number;
}): Field {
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
export function carryValue<B extends Block, A extends ValueAnswer>(
  { oldBlock, block, answer, fresh, revision }: Revised<B, A>,
  isValidValue: IsValidValue<B>,
): A {
  return carryField({
    before: oldBlock,
    after: block,
    prior: answer,
    fresh,
    isValid: (value) => isValidValue(block, value),
    revision,
  });
}

/** The members whose defaults only work for an answer that is one value. */
type ValueMembers = 'acceptAnswer' | 'carryAnswer' | 'isAnswered' | 'fields' | 'summarize';

/** Fills in what `definition` leaves out. An answer that isn't one value has to bring the members that handle it. */
export function defineBlock<B extends Block, A extends ValueAnswer>(
  definition: BlockDefinition<B, A>,
): BlockSchema<B, A>;
export function defineBlock<B extends Block, A extends Answer>(
  definition: BlockDefinition<B, A> & Pick<BlockSchema<B, A>, ValueMembers>,
): BlockSchema<B, A>;
export function defineBlock(
  definition: BlockDefinition<Block, ValueAnswer>,
): BlockSchema<Block, ValueAnswer> {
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
