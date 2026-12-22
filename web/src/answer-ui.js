import { el } from './dom.js';
import { confirmedValues } from '../../core/answers.mjs';
export function activeClass(answer, value) {
  if (Array.isArray(answer.value))
    return !answer.value.includes(value)
      ? ''
      : confirmedValues(answer).includes(value)
        ? 'active-user'
        : 'active-ai';
  return answer.value !== value
    ? ''
    : answer.source === 'ai_default' && answer.untouched
      ? 'active-ai'
      : 'active-user';
}
// A question the agent changed since the user's last answer. The hint says so in words (colour alone did not),
// and stays in step with the answer: it hides once the user picks again and returns if they reset.
export function reviewHint(container, answer) {
  const hint = el('p', 'review-hint', 'Changed in this revision. Check your answer.');
  container.append(hint);
  const sync = (current = answer) => {
    hint.hidden = !current.needs_review;
    if (container.classList.contains('section'))
      container.classList.toggle('needs-review', !!current.needs_review);
  };
  sync();
  return sync;
}
