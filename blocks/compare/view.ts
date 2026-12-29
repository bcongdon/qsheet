// Pieces of text side by side. Clicking one picks it, and Edit turns its text into a field in the same place.
import { button, el } from '../../web/src/dom.ts';
import { isModified } from '../../core/answers.ts';
import {
  activeClass,
  blockSection,
  growingField,
  notAShortcut,
  pickOption,
  reviewHint,
  syncOption,
} from '../../web/src/answer-ui.ts';
import { renderMarkdown } from '../../web/src/markdown.ts';
import { enhanceRich } from '../../web/src/rich-content.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { currentText, type CompareAnswer, type CompareBlock, type CompareOption } from './schema.ts';

interface Card {
  option: CompareOption;
  node: HTMLElement;
  picker: HTMLButtonElement;
  /** Missing where editing isn't allowed. */
  editing?: { toggle(): void; sync(): void };
}

export function mount(block: CompareBlock, answer: CompareAnswer, ctx: ViewContext): HTMLElement {
  answer.edits ||= {};
  const canEdit = block.allow_edit !== false && !ctx.readonly;
  const group = el('div', 'compare-group');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', block.prompt);
  group.style.setProperty('--columns', String(Math.min(3, block.options.length)));
  const cards = block.options.map(drawCard);
  group.append(...cards.map((card) => card.node));

  const section = blockSection(block, 'compare-block', { wide: true });
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(group);
  const syncReview = reviewHint(section, answer);
  group.addEventListener('keydown', onKeydown);
  update();
  return section;

  function drawCard(option: CompareOption): Card {
    const picker = button('', () => pick(option.value), 'compare-pick');
    picker.setAttribute('role', 'radio');
    picker.disabled = ctx.readonly;
    picker.append(el('span', 'radio-dot'), el('span', 'compare-label', option.label));
    const head = el('div', 'compare-head');
    head.append(picker);
    const body = el('div', 'compare-body');
    const node = el('div', 'compare-card');
    node.dataset.value = option.value;
    node.append(head);
    if (option.description) node.append(el('div', 'compare-description', option.description));
    node.append(body);
    showText(option, body);

    if (!ctx.readonly) node.addEventListener('click', (event) => pickByCard(option, event));
    const editing = canEdit ? drawEditing(option, head, body) : undefined;
    if (!canEdit && answer.edits[option.value] !== undefined)
      head.append(el('span', 'compare-edited', 'Edited'));
    return { option, node, picker, editing };
  }

  /** A click anywhere on a card picks it, unless it was on something else or ended a selection. It never clears a pick. */
  function pickByCard(option: CompareOption, event: MouseEvent) {
    const isOther = (event.target as Element).closest('a, button, textarea, summary');
    if (isOther || !getSelection()?.isCollapsed) return;
    if (activeClass(answer, option.value) !== 'active-user') pick(option.value);
  }

  function drawEditing(option: CompareOption, head: HTMLElement, body: HTMLElement) {
    let field: ReturnType<typeof growingField> | null = null;
    const undoButton = button('Undo edits', undo, 'btn-text');
    const editButton = button('', toggle, 'btn-text');
    head.append(undoButton, editButton);
    sync();
    return { toggle, sync };

    function toggle() {
      if (field) {
        field = null;
        showText(option, body);
      } else {
        field = growingField('compare-field', {
          label: `Text of ${option.label}`,
          placeholder: '',
          value: currentText(block, answer.edits, option.value) ?? '',
          onInput: record,
        });
        body.replaceChildren(field.node);
        field.input.focus({ preventScroll: true });
      }
      sync();
    }

    function record(text: string) {
      if (text === option.text) delete answer.edits[option.value];
      else answer.edits[option.value] = text;
      // Writing in an option picks it, so nobody edits one and submits another by mistake.
      if (activeClass(answer, option.value) !== 'active-user') pick(option.value);
      else changed();
    }

    function undo() {
      delete answer.edits[option.value];
      if (field) field.setText(option.text);
      else showText(option, body);
      changed();
      editButton.focus();
    }

    function sync() {
      const isEdited = answer.edits[option.value] !== undefined;
      undoButton.classList.toggle('is-hidden', !isEdited);
      editButton.textContent = field ? 'Done' : 'Edit';
      editButton.setAttribute('aria-label', `${field ? 'Finish editing' : 'Edit'} ${option.label}`);
      undoButton.setAttribute('aria-label', `Undo edits to ${option.label}`);
    }
  }

  function showText(option: CompareOption, body: HTMLElement) {
    const text = currentText(block, answer.edits, option.value) ?? '';
    if (block.format !== 'markdown') {
      body.replaceChildren(el('div', 'compare-text', text));
      return;
    }
    const place = el('div', 'compare-text');
    body.replaceChildren(place);
    renderMarkdown(text, ctx.boot)
      .then((rendered) => {
        place.replaceWith(rendered);
        rendered.classList.add('compare-text');
        return enhanceRich(rendered, ctx.boot);
      })
      .catch(() => {
        place.textContent = text;
      });
  }

  function pick(value: string) {
    pickOption(answer, value, { multi: false, suggestion: block.default });
    changed();
  }

  function changed() {
    answer.text = currentText(block, answer.edits, answer.value);
    answer.needs_review = false;
    update();
    ctx.changed();
  }

  function update() {
    const isEdited = answer.value !== null && answer.edits[answer.value] !== undefined;
    section.classList.toggle('is-overridden', isModified(answer) || isEdited);
    syncReview();
    for (const { option, node, picker, editing } of cards) {
      syncOption(picker, 'compare-pick', answer, option.value, ctx.readonly);
      node.classList.toggle('is-suggested', activeClass(answer, option.value) === 'active-ai');
      node.classList.toggle('is-picked', activeClass(answer, option.value) === 'active-user');
      editing?.sync();
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (notAShortcut(event)) return;
    const current = cards.findIndex((card) => card.node.contains(event.target as Node | null));
    const back = ['ArrowUp', 'ArrowLeft'].includes(event.key);
    if (back || ['ArrowDown', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      cards[(current + (back ? -1 : 1) + cards.length) % cards.length].picker.focus();
    } else if (event.key === 'e' && cards[current]?.editing) {
      event.preventDefault();
      cards[current].editing?.toggle();
    }
  }
}
