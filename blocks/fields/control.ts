// What each type of field is filled in with: a text, number or date input, or a pair of Yes and No.
import { button, el } from '../../web/src/dom.ts';
import type { AnswerField } from '../../core/types.ts';
import { readNumber } from '../../core/numbers.ts';
import { isDate, type FieldType, type FieldValue, type FormField } from './schema.ts';

export interface Control {
  node: HTMLElement;
  focus(): void;
  /** Puts the answer in the control. Not after each change: it would replace what the user is typing. */
  show(answer: AnswerField<FieldValue>): void;
  /** Shows how the answer stands: suggested, or the user's own. */
  sync(answer: AnswerField<FieldValue>): void;
}

interface ControlOptions {
  id: string;
  labelId: string;
  readonly: boolean;
  onChange(value: FieldValue): void;
  onEnter(): void;
}

const YES_NO = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

export const drawControl = (field: FormField, options: ControlOptions): Control =>
  field.type === 'boolean' ? drawYesNo(options) : drawInput(field, field.type, options);

function drawInput(
  field: FormField,
  type: Exclude<FieldType, 'boolean'>,
  { id, readonly, onChange, onEnter }: ControlOptions,
): Control {
  const input = el('input', 'field-input');
  input.id = id;
  // A number input hides what it can't read, such as "6–8", and the answer would be lost without a word.
  input.type = type === 'date' ? 'date' : 'text';
  if (type === 'number') input.inputMode = 'decimal';
  if (type === 'date') input.max = '9999-12-31';
  // On a submitted page it would read as an answer.
  input.placeholder = readonly ? '' : (field.placeholder ?? '');
  input.disabled = readonly;
  input.addEventListener('input', () => onChange(readInput(input.value, type)));
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    onEnter();
  });

  const node = el('div', `field-control field-${type}`);
  node.append(input);
  if (field.unit) node.append(el('span', 'field-unit', field.unit));
  return {
    node,
    focus: () => input.focus(),
    show({ value }) {
      input.value = value === null ? '' : String(value);
    },
    sync() {},
  };
}

function readInput(text: string, type: FieldType): FieldValue {
  if (!text.trim() || (type === 'date' && !isDate(text))) return null;
  return type === 'number' ? (readNumber(text) ?? text.trim()) : text;
}

function drawYesNo({ labelId, readonly, onChange }: ControlOptions): Control {
  let current: AnswerField<FieldValue> | null = null;
  const node = el('div', 'field-control field-boolean');
  node.setAttribute('role', 'radiogroup');
  node.setAttribute('aria-labelledby', labelId);
  const buttons = YES_NO.map(({ value, label }) => {
    const option = button('', () => pick(value), 'yes-no');
    option.setAttribute('role', 'radio');
    option.disabled = readonly;
    option.append(el('span', 'radio-dot'), label);
    return option;
  });
  node.append(...buttons);
  node.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    buttons[document.activeElement === buttons[0] ? 1 : 0].focus();
  });

  /** As in a choice, a click confirms a suggestion and clears the user's own pick. */
  function pick(value: boolean) {
    const isOwnPick = current?.value === value && !current.untouched;
    onChange(isOwnPick ? null : value);
  }

  function sync(answer: AnswerField<FieldValue>) {
    current = answer;
    for (const [index, { value }] of YES_NO.entries()) {
      const isPicked = answer.value === value;
      const state = isPicked ? (answer.untouched ? 'active-ai' : 'active-user') : '';
      buttons[index].className = `yes-no ${state}`.trim();
      buttons[index].setAttribute('aria-checked', String(isPicked));
    }
  }

  return { node, focus: () => buttons[0].focus(), show: sync, sync };
}
