// Which variants are chosen, and the Select buttons that show it.
import { isModified } from '../../core/answers.mjs';
import { activeClass } from '../../web/src/answer-ui.js';
import { button } from '../../web/src/dom.js';
import { variantAt, variantLabel } from './state.js';

/** While blind, the agent's suggestion isn't shown: it would sway a choice meant to be made without it. */
export function showsAsPicked({ answer, state }, variantId) {
  if (state.blind && answer.source === 'ai_default') return false;
  return activeClass(answer, variantId) !== '';
}

export function drawPickButton(gallery, variantIndex) {
  const { id } = variantAt(gallery.state, variantIndex);
  const pickButton = button('Select', () => gallery.pick(variantIndex), 'pick-btn');
  pickButton.dataset.pick = id;
  pickButton.dataset.focusKey = `pick:${id}`;
  pickButton.disabled = !!gallery.ctx.readonly;
  return pickButton;
}

const labelOf = (state, id) =>
  variantLabel(
    state,
    [...state.order.keys()].find((index) => variantAt(state, index).id === id),
  );

/** Brings the block and its Select buttons in line with the answer. The lightbox draws its own. */
export function syncPicks(gallery) {
  gallery.section.classList.toggle('is-overridden', isModified(gallery.answer));
  for (const pickButton of gallery.section.querySelectorAll('[data-pick]')) {
    const id = pickButton.dataset.pick;
    const picked = showsAsPicked(gallery, id);
    const isSuggestion = activeClass(gallery.answer, id) === 'active-ai';
    pickButton.textContent = picked ? 'Selected' : 'Select';
    pickButton.setAttribute('aria-label', `${pickButton.textContent} ${labelOf(gallery.state, id)}`);
    pickButton.setAttribute('aria-pressed', String(picked));
    pickButton.className = 'pick-btn';
    if (picked) pickButton.classList.add(...(isSuggestion ? ['active-ai'] : ['selected', 'active-user']));
    pickButton
      .closest('.variant-col-head,.variant-row-head,.gallery-1d-card')
      ?.classList.toggle('is-selected', picked);
  }
}
