export function setAnswer(answer, value, defaultValue) {
  answer.value = value;
  answer.untouched = false;
  answer.source =
    defaultValue === undefined
      ? 'user_input'
      : JSON.stringify(value) === JSON.stringify(defaultValue)
        ? 'ai_default'
        : 'user_override';
  if (defaultValue !== undefined) answer.ai_default = defaultValue;
}
// Multi-select provenance is per option: a checked option is the user's once they have clicked it,
// and stays an AI suggestion (neutral) until then. `confirmed` lists the user's own checked values.
export function confirmedValues(answer) {
  return Array.isArray(answer.confirmed)
    ? answer.confirmed
    : answer.untouched || !Array.isArray(answer.value)
      ? []
      : answer.value;
}
export function toggleMulti(answer, value, defaultValue) {
  const current = Array.isArray(answer.value) ? answer.value : [],
    confirmed = confirmedValues(answer);
  let next = current,
    mine;
  if (current.includes(value) && !confirmed.includes(value)) mine = [...confirmed, value];
  else if (current.includes(value)) {
    next = current.filter((v) => v !== value);
    mine = confirmed.filter((v) => v !== value);
  } else {
    next = [...current, value];
    mine = [...confirmed, value];
  }
  setAnswer(answer, next, defaultValue);
  answer.confirmed = mine.filter((v) => next.includes(v));
}
// Changed by the user away from what the agent suggested (confirming a suggestion is not a change).
export const isModified = (answer) => !answer.untouched && answer.source !== 'ai_default';
