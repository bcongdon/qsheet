// An answer field is one value plus who chose it:
//   { value, source: 'ai_default' | 'user_override' | 'user_input', untouched, ai_default? }

/** JSON with object keys sorted, so key order doesn't matter but whitespace inside strings does. */
function sortedJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(sortedJSON).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + sortedJSON(value[key]));
    return '{' + entries.join(',') + '}';
  }
  return JSON.stringify(value);
}

export const equal = (a, b) => sortedJSON(a) === sortedJSON(b);

/** Who a value came from, given what the agent suggested (undefined when it suggested nothing). */
export function attribution(value, defaultValue) {
  if (defaultValue === undefined) return 'user_input';
  return equal(value, defaultValue) ? 'ai_default' : 'user_override';
}

export function answerField(value, defaultValue, untouched = true) {
  const field = { value: value ?? null, source: attribution(value, defaultValue), untouched };
  if (defaultValue !== undefined) field.ai_default = defaultValue;
  return field;
}

/** Record the user's own choice, changing `answer` in place. */
export function setAnswer(answer, value, defaultValue) {
  answer.value = value;
  answer.untouched = false;
  answer.source = attribution(value, defaultValue);
  if (defaultValue !== undefined) answer.ai_default = defaultValue;
}

// Multi-select provenance is per option: a checked option is the user's once they have clicked it,
// and stays an AI suggestion (neutral) until then. `confirmed` lists the user's own checked values.
export function confirmedValues(answer) {
  if (Array.isArray(answer.confirmed)) return answer.confirmed;
  if (answer.untouched || !Array.isArray(answer.value)) return [];
  return answer.value;
}

export function toggleMulti(answer, value, defaultValue) {
  const current = Array.isArray(answer.value) ? answer.value : [];
  const confirmed = confirmedValues(answer);
  let next;
  let mine;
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
export const isModified = (answer) => !answer.untouched && answer.source !== 'ai_default';

export function isEmpty(value) {
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || value === '';
}
