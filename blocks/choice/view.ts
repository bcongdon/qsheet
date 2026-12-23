// A question with a few options: pick one, or several with `mode: multi`.
// The smallest complete block. Copy this folder to start your own.
import { el, button } from '../../web/src/dom.ts';
import { isModified } from '../../core/answers.ts';
import {
  activeClass,
  blockSection,
  notAShortcut,
  pickOption,
  reviewHint,
  syncOption,
  textField,
} from '../../web/src/answer-ui.ts';
import type { ViewContext } from '../../web/src/types.ts';
import type { ChoiceAnswer, ChoiceBlock, ChoiceOption } from './schema.ts';

const OTHER: ChoiceOption = { value: 'other', label: 'Other' };

/**
 * Draws the question once and returns its element. `answer` is the live answer: change it in place, redraw what
 * depends on it (`update`), then call `ctx.changed()` so the page saves it.
 */
export function mount(block: ChoiceBlock, answer: ChoiceAnswer, ctx: ViewContext): HTMLElement {
  const multi = block.mode === 'multi';
  const chips = block.layout === 'chips';
  const optionClass = chips ? 'choice-chip' : 'radio-row';

  const section = blockSection(block, 'choice-block');
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));

  const group = el('div', chips ? 'chip-group' : 'radio-list');
  group.setAttribute('role', multi ? 'group' : 'radiogroup');
  group.setAttribute('aria-label', block.prompt);
  section.append(group);

  const options = block.allow_other ? [...block.options, OTHER] : block.options;
  const optionButtons = options.map(drawOption);
  group.append(...optionButtons);

  const otherField = block.allow_other ? drawOtherField() : null;
  if (otherField) {
    const otherRow = el('div', 'other-row');
    otherRow.append(otherField);
    group.append(otherRow);
  }

  // Shows "Changed in this revision" when the agent edited a question the user had already answered.
  const syncReview = reviewHint(section, answer);

  section.addEventListener('keydown', onKeydown);
  update();
  return section;

  function drawOption(option: ChoiceOption) {
    const optionButton = button('', () => pick(option.value), optionClass);
    optionButton.setAttribute('role', multi ? 'checkbox' : 'radio');
    optionButton.dataset.value = option.value;
    optionButton.disabled = !!ctx.readonly;
    // Single-choice chips have no mark; their fill alone shows the pick.
    if (multi || !chips) optionButton.append(el('span', multi ? 'check-box' : 'radio-dot'));
    const label = el('span', 'choice-label', option.label);
    if (option.description) label.append(el('small', 'choice-description', option.description));
    optionButton.append(label);
    return optionButton;
  }

  function drawOtherField() {
    return textField('other-input', {
      label: `Other response for ${block.id}`,
      placeholder: block.other_placeholder || 'Describe another option...',
      value: answer.other_text || '',
      disabled: !!ctx.readonly,
      onInput(text) {
        answer.other_text = text;
        // Typing here picks Other, or confirms it as a suggestion, so nobody has to click it first.
        if (text && activeClass(answer, 'other') !== 'active-user') pick('other');
        else ctx.changed();
      },
    });
  }

  function pick(value: string) {
    if (ctx.readonly) return;
    pickOption(answer, value, { multi, suggestion: block.default });
    update();
    ctx.changed();
  }

  /** Brings everything that depends on the answer up to date. Nothing is rebuilt, so focus stays where it is. */
  function update() {
    section.classList.toggle('is-overridden', isModified(answer));
    syncReview();
    for (const [index, option] of options.entries())
      syncOption(optionButtons[index], optionClass, answer, option.value, ctx.readonly);
    otherField?.parentElement?.classList.toggle('is-active', !!activeClass(answer, 'other'));
  }

  function onKeydown(event: KeyboardEvent) {
    if (notAShortcut(event)) return;
    if (event.key === 'o' && otherField) {
      event.preventDefault();
      otherField.focus();
      return;
    }
    const back = ['ArrowUp', 'ArrowLeft'].includes(event.key);
    const forward = ['ArrowDown', 'ArrowRight'].includes(event.key);
    if (!back && !forward) return;
    event.preventDefault();
    // Arrows only move focus, wrapping at the ends; Space or Enter picks.
    const count = optionButtons.length;
    const current = optionButtons.findIndex((node) => node === document.activeElement);
    optionButtons[(current + (back ? -1 : 1) + count) % count].focus();
  }
}
