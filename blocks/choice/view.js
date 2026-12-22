import { el, button, inputFocus } from '../../web/src/dom.js';
import { setAnswer, toggleMulti, isModified } from '../../core/answers.mjs';
import { activeClass, reviewHint } from '../../web/src/answer-ui.js';
export function mount(block, answer, ctx) {
  const section = el('section', 'section choice-block');
  section.dataset.blockId = block.id;
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  const group = el('div', block.layout === 'chips' ? 'chip-group' : 'radio-list');
  group.setAttribute('role', block.mode === 'multi' ? 'group' : 'radiogroup');
  group.setAttribute('aria-label', block.prompt);
  const buttons = [];
  const selected = (value) =>
    Array.isArray(answer.value) ? answer.value.includes(value) : answer.value === value;
  let syncReview = () => {};
  const update = () => {
    section.classList.toggle('is-overridden', isModified(answer));
    syncReview();
    for (const [option, b] of buttons) {
      b.className =
        (block.layout === 'chips' ? 'choice-chip ' : 'radio-row ') + activeClass(answer, option.value);
      b.setAttribute('aria-checked', String(selected(option.value)));
      const state = activeClass(answer, option.value);
      b.title =
        ctx.readonly || !state
          ? ''
          : state === 'active-ai'
            ? 'Suggested. Click to confirm'
            : 'Click to clear';
    }
    if (other) other.closest('.other-row').classList.toggle('is-active', selected('other'));
  };
  const select = (value) => {
    if (ctx.readonly) return;
    if (block.mode === 'multi') toggleMulti(answer, value, block.default);
    else setAnswer(answer, selected(value) && !answer.untouched ? null : value, block.default);
    answer.needs_review = false;
    update();
    ctx.changed();
  };
  let other;
  for (const option of [
    ...block.options,
    ...(block.allow_other ? [{ value: 'other', label: 'Other' }] : []),
  ]) {
    const b = button('', () => select(option.value), block.layout === 'chips' ? 'choice-chip' : 'radio-row');
    b.setAttribute('role', block.mode === 'multi' ? 'checkbox' : 'radio');
    b.dataset.value = option.value;
    b.disabled = !!ctx.readonly;
    if (block.layout !== 'chips' || block.mode === 'multi')
      b.append(el('span', block.mode === 'multi' ? 'check-box' : 'radio-dot'));
    const text = el('span', 'choice-label', option.label);
    if (option.description) text.append(el('small', 'choice-description', option.description));
    b.append(text);
    buttons.push([option, b]);
    group.append(b);
  }
  section.append(group);
  if (block.allow_other) {
    other = el('input', 'other-input');
    other.type = 'text';
    other.placeholder = block.other_placeholder || 'Describe another option...';
    other.setAttribute('aria-label', `Other response for ${block.id}`);
    other.value = answer.other_text || '';
    other.disabled = !!ctx.readonly;
    other.addEventListener('input', () => {
      answer.other_text = other.value;
      if (!selected('other') && other.value) select('other');
      else ctx.changed();
    });
    const otherRow = el('div', 'other-row');
    otherRow.append(other);
    buttons.at(-1)[1].after(otherRow);
  }
  section.addEventListener('keydown', (event) => {
    if (inputFocus(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'o' && other) {
      event.preventDefault();
      other.focus();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const index = buttons.findIndex(([, b]) => b === document.activeElement),
        next =
          (index + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next][1].focus();
    }
  });
  syncReview = reviewHint(section, answer);
  update();
  return section;
}
