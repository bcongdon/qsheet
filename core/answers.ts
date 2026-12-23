// An answer field is one value plus who chose it:
//   { value, source: 'ai_default' | 'user_override' | 'user_input', untouched, ai_default? }
import type { AnswerField, Source } from './types.ts';

/** What someone picked from a list: one option's value, several of them, or nothing. */
export type Picked = string | string[] | null;

/** JSON with object keys sorted, so key order doesn't matter but whitespace inside strings does. */
function sortedJSON(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(sortedJSON).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + sortedJSON((value as Record<string, unknown>)[key]));
    return '{' + entries.join(',') + '}';
  }
  return JSON.stringify(value);
}

export const equal = (a: unknown, b: unknown) => sortedJSON(a) === sortedJSON(b);

/** Who a value came from, given what the agent suggested (undefined when it suggested nothing). */
export function attribution(value: unknown, defaultValue: unknown): Source {
  if (defaultValue === undefined) return 'user_input';
  return equal(value, defaultValue) ? 'ai_default' : 'user_override';
}

export function answerField<Value>(
  value: Value,
  defaultValue: Value | undefined,
  untouched = true,
): AnswerField<Value> {
  const field: AnswerField<Value> = {
    value: value ?? (null as Value),
    source: attribution(value, defaultValue),
    untouched,
  };
  if (defaultValue !== undefined) field.ai_default = defaultValue;
  return field;
}

/** Record the user's own choice, changing `answer` in place. */
export function setAnswer<Value>(
  answer: AnswerField<Value>,
  value: NoInfer<Value>,
  defaultValue: NoInfer<Value> | undefined,
) {
  answer.value = value;
  answer.untouched = false;
  answer.source = attribution(value, defaultValue);
  if (defaultValue !== undefined) answer.ai_default = defaultValue;
}

// Multi-select provenance is per option: a checked option is the user's once they have clicked it,
// and stays an AI suggestion (neutral) until then. `confirmed` lists the user's own checked values.
export function confirmedValues(answer: AnswerField): string[] {
  if (Array.isArray(answer.confirmed)) return answer.confirmed;
  if (answer.untouched || !Array.isArray(answer.value)) return [];
  return answer.value;
}

export function toggleMulti(answer: AnswerField<Picked>, value: string, defaultValue: Picked | undefined) {
  const current = Array.isArray(answer.value) ? answer.value : [];
  const confirmed = confirmedValues(answer);
  let next: string[];
  let mine: string[];
  if (!current.includes(value)) {
    next = [...current, value];
    mine = [...confirmed, value];
  } else if (!confirmed.includes(value)) {
    // The first click on a suggested option confirms it rather than clearing it.
    next = current;
    mine = [...confirmed, value];
  } else {
    next = current.filter((other) => other !== value);
    mine = confirmed.filter((other) => other !== value);
  }
  setAnswer(answer, next, defaultValue);
  answer.confirmed = mine.filter((other) => next.includes(other));
}

// Changed by the user away from what the agent suggested (confirming a suggestion is not a change).
export const isModified = (answer: AnswerField) => !answer.untouched && answer.source !== 'ai_default';

export function isEmpty(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || value === '';
}
