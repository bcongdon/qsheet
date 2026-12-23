// Comments on the agent's prose: a list under each passage, a composer, and a button over selected text.
import type { Annotation, AnnotationTag, ProseSegment } from '../../core/types.ts';
import { el, button } from './dom.ts';
import type { ViewContext } from './types.ts';
import { notAShortcut, textField } from './answer-ui.ts';

const TAGS: AnnotationTag[] = ['change', 'question', 'nit', 'approve'];
const tagLabel = (tag: AnnotationTag | undefined) => (tag ? tag[0].toUpperCase() + tag.slice(1) : '');

/**
 * Wraps one passage of prose so it can be annotated. `annotations` is the whole canvas's live list;
 * this shows and adds only those for `segment`.
 */
export function mountAnnotations(
  segment: ProseSegment,
  proseElement: HTMLElement,
  annotations: Annotation[],
  ctx: ViewContext,
): HTMLElement {
  const wrap = el('div', 'prose-block ks-prose-block');
  wrap.dataset.blockId = segment.block_id;
  wrap.tabIndex = 0;
  const list = el('div', 'annot-list');
  const addButton = drawAddButton(segment, () => compose(''));
  const popover = createSelectionPopover(compose);
  let composer: ReturnType<typeof createComposer> | null = null;

  wrap.append(proseElement);
  if (!ctx.readonly) wrap.append(addButton);
  wrap.append(list, popover.node);
  wrap.addEventListener('mouseup', onMouseUp);
  document.addEventListener('keydown', onKeydown);
  drawList();
  return wrap;

  function drawList() {
    const own = annotations.filter((annotation) => annotation.block_id === segment.block_id);
    list.replaceChildren(...own.map((annotation) => drawCard(annotation, ctx, () => resolve(annotation))));
  }

  function resolve(annotation: Annotation) {
    annotations.splice(annotations.indexOf(annotation), 1);
    drawList();
    ctx.changed();
    addButton.focus();
  }

  /** Opens the composer, or returns to the one already open: a half-written comment is never replaced. */
  function compose(quote: string) {
    if (ctx.readonly) return;
    if (!composer) {
      composer = createComposer({ quote, onSave: add, onClose: closeComposer });
      wrap.classList.add('has-composer');
      wrap.append(composer.node);
    }
    composer.input.focus();
  }

  function closeComposer() {
    composer?.node.remove();
    composer = null;
    wrap.classList.remove('has-composer');
    addButton.focus();
  }

  function add({ quote, tag, comment }: NewAnnotation) {
    annotations.push({
      id: 'a_' + crypto.randomUUID(),
      block_id: segment.block_id,
      heading_path: segment.heading_path || [],
      ...(quote ? { quote } : {}),
      tag,
      comment,
    });
    closeComposer();
    drawList();
    ctx.changed();
  }

  function onMouseUp(event: MouseEvent) {
    if (ctx.readonly || (event.target as Element).closest('.annot-composer,.annot-card,.sel-popover')) return;
    const selection = window.getSelection();
    const isWithinProse =
      selection &&
      !selection.isCollapsed &&
      proseElement.contains(selection.anchorNode) &&
      proseElement.contains(selection.focusNode);
    if (isWithinProse) popover.open(selection);
    else popover.close();
  }

  function onKeydown(event: KeyboardEvent) {
    // Views have no unmount, so the listener removes itself once the page has replaced this passage.
    if (!wrap.isConnected) {
      document.removeEventListener('keydown', onKeydown);
      return;
    }
    if (notAShortcut(event)) return;
    if (event.key === 'Escape') popover.close();
    if (event.key.toLowerCase() !== 'm') return;
    const selection = window.getSelection();
    const hasSelection = selection && !selection.isCollapsed && proseElement.contains(selection.anchorNode);
    if (!hasSelection && !wrap.contains(document.activeElement)) return;
    event.preventDefault();
    compose(hasSelection ? selection.toString() : '');
    popover.close();
  }
}

/** The first words of a passage, to tell the buttons apart by ear. */
function opening(markdown: string) {
  const words = markdown
    .replace(/[#*_`>|[\]]/g, '')
    .trim()
    .split(/\s+/);
  return words.slice(0, 6).join(' ') + (words.length > 6 ? '…' : '');
}

/** The + in the margin. */
function drawAddButton(segment: ProseSegment, onClick: () => void) {
  const addButton = button('', onClick, 'annot-margin-btn');
  addButton.append(plusIcon());
  addButton.title = 'Annotate (M)';
  addButton.setAttribute('aria-label', `Annotate "${opening(segment.markdown)}"`);
  return addButton;
}

function plusIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 1.5v7M1.5 5h7');
  svg.append(path);
  return svg;
}

/** The "Annotate" button that floats above selected text. */
function createSelectionPopover(onAnnotate: (quote: string) => void) {
  // Kept from when the popover opened: clicking it may clear the selection.
  let quote = '';
  const close = () => node.classList.remove('open');
  const node = button(
    '',
    () => {
      close();
      onAnnotate(quote);
    },
    'sel-popover',
  );
  node.append(el('span', '', 'Annotate'), el('kbd', '', 'M'));
  node.setAttribute('aria-label', 'Annotate selected text');

  function open(selection: Selection) {
    quote = selection.toString();
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const centred = rect.left + rect.width / 2 - 50;
    node.style.left = Math.max(8, Math.min(innerWidth - 150, centred)) + 'px';
    node.style.top = Math.max(8, rect.top - 36) + 'px';
    node.classList.add('open');
  }
  return { node, open, close };
}

/** One saved annotation, with its Edit and Resolve buttons. */
function drawCard(annotation: Annotation, ctx: ViewContext, onResolve: () => void) {
  const meta = el('div', 'annot-meta');
  if (annotation.tag) meta.append(el('span', 'annot-kind', tagLabel(annotation.tag)));
  if (annotation.quote) meta.append(el('span', 'annot-quote', annotation.quote));
  if (annotation.needs_review) {
    const revision = annotation.edited_in_revision || ctx.boot.rev || ctx.boot.meta?.currentRev;
    meta.append(el('span', '', `Text edited in v${revision}`));
  }

  const body = el('div', 'annot-body', annotation.comment);
  const editButton = button(
    'Edit',
    () => editComment(annotation, body, { onSave: ctx.changed, onDone: () => editButton.focus() }),
    'annot-action-btn',
  );
  const resolveButton = button('Resolve', onResolve, 'annot-action-btn');
  editButton.disabled = !!ctx.readonly;
  resolveButton.disabled = !!ctx.readonly;
  const actions = el('div', 'annot-card-actions');
  actions.append(editButton, resolveButton);

  const top = el('div', 'annot-card-top');
  top.append(meta, actions);
  const card = el('div', 'annot-card');
  card.append(top, body);
  return card;
}

/** Swaps the comment for a field. Enter or leaving the field saves; Escape puts the old text back. */
function editComment(
  annotation: Annotation,
  body: HTMLElement,
  { onSave, onDone }: { onSave: () => void; onDone: () => void },
) {
  const input = el('input', 'note-input');
  input.value = annotation.comment;
  input.setAttribute('aria-label', 'Edit annotation');
  body.replaceChildren(input);
  input.focus();

  const save = () => {
    annotation.comment = input.value;
    body.textContent = input.value;
    onSave();
  };
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') save();
    else body.textContent = annotation.comment;
    onDone();
  });
  // Saving or cancelling removes the field, which can also blur it; only a field still on the page needs saving.
  input.addEventListener('blur', () => {
    if (input.isConnected) save();
  });
}

/** The form for a new annotation: its intent, the quoted text if any, and the comment. */
interface NewAnnotation {
  quote: string;
  tag: AnnotationTag;
  comment: string;
}

function createComposer({
  quote,
  onSave,
  onClose,
}: {
  quote: string;
  onSave: (annotation: NewAnnotation) => void;
  onClose: () => void;
}) {
  const tagPicker = createTagPicker();
  const top = el('div', 'annot-composer-top');
  top.append(tagPicker.node);
  if (quote) top.append(el('span', 'annot-quote', quote));

  const input = textField('note-input', { label: 'Annotation comment', placeholder: 'Add annotation...' });
  const row = el('div', 'annot-composer-row');
  row.append(
    input,
    button('Save', save, 'btn btn-primary'),
    button('Cancel', () => onClose(), 'btn btn-quiet'),
  );

  const node = el('div', 'annot-composer');
  node.append(top, row);
  // Anywhere in the composer, ⌘↵ saves this annotation; it must not reach the page and submit the whole review.
  node.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const saves = event.key === 'Enter' && (event.target === input || event.metaKey || event.ctrlKey);
    if (!saves && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (saves) save();
    else onClose();
  });

  function save() {
    if (input.value.trim()) onSave({ quote, tag: tagPicker.selected(), comment: input.value });
    else input.focus();
  }
  return { node, input };
}

function createTagPicker() {
  let selected = TAGS[0];
  const node = el('div', 'annot-type-seg');
  node.setAttribute('role', 'radiogroup');
  node.setAttribute('aria-label', 'Annotation intent');
  const buttons = TAGS.map((tag) => {
    const tagButton = button(
      tagLabel(tag),
      () => {
        selected = tag;
        sync();
      },
      '',
    );
    tagButton.setAttribute('role', 'radio');
    return tagButton;
  });
  node.append(...buttons);

  function sync() {
    for (const [index, tagButton] of buttons.entries()) {
      const isSelected = TAGS[index] === selected;
      tagButton.classList.toggle('active', isSelected);
      tagButton.setAttribute('aria-checked', String(isSelected));
    }
  }
  sync();
  return { node, selected: () => selected };
}
