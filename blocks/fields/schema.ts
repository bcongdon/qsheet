// Several short answers at once. The answer is `{ fields: { [field id]: field } }`, each an attributed field.
import { answerField, isEmpty } from '../../core/answers.ts';
import { acceptField, carryField, defineBlock, fitsAnswerLimit } from '../../core/block.ts';
import type { Check } from '../../core/check.ts';
import { badRequest } from '../../core/errors.ts';
import type { Answer, AnswerField, Block } from '../../core/types.ts';

export type FieldType = 'text' | 'number' | 'date' | 'boolean';
/**
 * Text, a number, a date as YYYY-MM-DD, or true and false. Null when it is blank. Where the user typed something other
 * than a number for one, such as "6–8", it is that text.
 */
export type FieldValue = string | number | boolean | null;

export interface FormField {
  id: string;
  label: string;
  /** `validate` fills it in. */
  type: FieldType;
  description?: string;
  placeholder?: string;
  /** Numbers only: what they count. */
  unit?: string;
  /** May be left blank when the block is required. */
  optional?: boolean;
  default?: FieldValue;
  /** Changes when the field does. See cli/signature.ts. */
  sig?: string;
}

export interface FieldsBlock extends Block {
  prompt: string;
  fields: FormField[];
}

export interface FieldsAnswer extends Answer {
  fields: Record<string, AnswerField<FieldValue>>;
}

const FIELD_TYPES: FieldType[] = ['text', 'number', 'date', 'boolean'];

export function isDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  // A day past the end of its month would otherwise move into the next.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

const IS_TYPE: Record<FieldType, (value: unknown) => boolean> = {
  text: (value) => typeof value === 'string' && fitsAnswerLimit(value),
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  date: isDate,
  boolean: (value) => typeof value === 'boolean',
};
const EXAMPLES: Record<FieldType, string> = {
  text: 'text in quotes',
  number: 'a number without quotes',
  date: 'a date such as 2027-01-15',
  boolean: 'true or false',
};

const isSuggestion = (field: FormField, value: unknown) =>
  value === null || value === undefined || IS_TYPE[field.type](value);

/** What the user typed for a number counts even if it isn't one. */
const isFieldValue = (field: FormField, value: unknown) =>
  isSuggestion(field, value) || (field.type === 'number' && IS_TYPE.text(value));

function validateField(field: FormField, check: Check) {
  check.text(field, 'label');
  check.oneOf(field, 'type', FIELD_TYPES);
  field.type ??= 'text';
  for (const key of ['description', 'placeholder', 'unit'] as const)
    if (field[key] !== undefined) check.text(field, key);
  if (field.optional !== undefined && typeof field.optional !== 'boolean')
    check.fail('optional', `Invalid optional on field ${field.id}.`, 'Set optional: true or false.');
  if (field.default === null) delete field.default;
  if (!isSuggestion(field, field.default))
    check.fail(
      'default',
      `Invalid default on field ${field.id}, which is a ${field.type}.`,
      `Use ${EXAMPLES[field.type]}.`,
    );
}

const initialField = (field: FormField) => answerField<FieldValue>(field.default ?? null, field.default);

export default defineBlock<FieldsBlock, FieldsAnswer>({
  type: 'fields',

  example: `id: booking
prompt: A few details for the booking
fields:
  - { id: size, label: Party size, type: number, unit: people, default: 4 }
  - { id: date, label: Date, type: date }
  - { id: outdoors, label: Outdoors is fine, type: boolean }`,

  validate(block, check) {
    check.text(block, 'prompt');
    check.list(block, 'fields');
    check.uniqueIds(block.fields, 'id', 'field');
    for (const field of block.fields) validateField(field, check);
  },

  signedParts: (block) =>
    block.fields.map((field) => ({
      part: field,
      content: { label: field.label, type: field.type, unit: field.unit, description: field.description },
    })),

  initialAnswer: (block) => ({
    fields: Object.fromEntries(block.fields.map((field) => [field.id, initialField(field)])),
  }),

  isAnswered: (block, answer) =>
    block.fields.every((field) => field.optional || !isEmpty(answer?.fields[field.id]?.value)),

  acceptAnswer(block, answer) {
    const accepted = block.fields.map((field) => {
      const submitted = answer.fields?.[field.id];
      if (!submitted || !isFieldValue(field, submitted.value))
        throw badRequest(`Invalid value for ${block.id}/${field.id}`);
      return [field.id, acceptField(submitted, field.default)] as const;
    });
    if (Object.keys(answer.fields).length > block.fields.length)
      throw badRequest(`Unknown field in ${block.id}`);
    return { ...answer, fields: Object.fromEntries(accepted) };
  },

  carryAnswer({ oldBlock, block, answer, fresh, revision }) {
    const fields = { ...fresh.fields };
    for (const field of block.fields) {
      const oldField = oldBlock.fields.find((candidate) => candidate.id === field.id);
      if (!oldField) continue;
      fields[field.id] = carryField({
        before: oldField,
        after: field,
        prior: answer.fields?.[field.id],
        fresh: fields[field.id],
        isValid: (value) => isFieldValue(field, value),
        revision,
      });
    }
    return { ...fresh, fields };
  },

  fields: (answer) => Object.values(answer.fields),

  reviewedParts: (answer) => answer.fields,

  summarize(id, answer, summary) {
    for (const [fieldId, field] of Object.entries(answer.fields))
      summary.answer(`${summary.code(id)} / ${summary.code(fieldId)}`, field);
  },
});
