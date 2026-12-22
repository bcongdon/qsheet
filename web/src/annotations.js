import { el, button, inputFocus } from './dom.js';
const tagLabel = (value) => (value ? value[0].toUpperCase() + value.slice(1) : '');
const plusIcon = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 1.5v7M1.5 5h7');
  svg.append(path);
  return svg;
};
export function mountAnnotations(segment, proseElement, annotations, ctx) {
  const wrap = el('div', 'prose-block ks-prose-block');
  wrap.dataset.blockId = segment.block_id;
  wrap.tabIndex = 0;
  wrap.append(proseElement);
  const list = el('div', 'annot-list'),
    plus = button('', () => compose(''), 'annot-margin-btn');
  plus.append(plusIcon());
  plus.title = 'Annotate (M)';
  plus.setAttribute('aria-label', `Annotate ${segment.block_id}`);
  const popover = button(
    '',
    () => {
      popover.classList.remove('open');
      compose(pendingQuote);
    },
    'sel-popover',
  );
  popover.append(el('span', '', 'Annotate'), el('kbd', '', 'M'));
  popover.setAttribute('aria-label', 'Annotate selected text');
  let pendingQuote = '',
    composer;
  const draw = () => {
    list.replaceChildren();
    for (const annotation of annotations.filter((a) => a.block_id === segment.block_id)) {
      const card = el('div', 'annot-card'),
        top = el('div', 'annot-card-top'),
        meta = el('div', 'annot-meta');
      if (annotation.tag) meta.append(el('span', 'annot-kind', tagLabel(annotation.tag)));
      if (annotation.quote) meta.append(el('span', 'annot-quote', annotation.quote));
      if (annotation.needs_review)
        meta.append(
          el(
            'span',
            '',
            `Text edited in v${annotation.edited_in_revision || ctx.boot.rev || ctx.boot.meta?.currentRev}`,
          ),
        );
      const actions = el('div', 'annot-card-actions'),
        body = el('div', 'annot-body', annotation.comment);
      const edit = button(
        'Edit',
        () => {
          const input = el('input', 'note-input');
          input.value = annotation.comment;
          input.setAttribute('aria-label', 'Edit annotation');
          body.replaceChildren(input);
          input.focus();
          const save = () => {
            annotation.comment = input.value;
            body.textContent = input.value;
            ctx.changed();
          };
          input.addEventListener('keydown', (e) => {
            if (e.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              save();
              edit.focus();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              body.textContent = annotation.comment;
              edit.focus();
            }
          });
          input.addEventListener('blur', () => {
            if (input.isConnected) save();
          });
        },
        'annot-action-btn',
      );
      edit.disabled = !!ctx.readonly;
      const resolve = button(
        'Resolve',
        () => {
          annotations.splice(annotations.indexOf(annotation), 1);
          draw();
          ctx.changed();
          plus.focus();
        },
        'annot-action-btn',
      );
      resolve.disabled = !!ctx.readonly;
      actions.append(edit, resolve);
      top.append(meta, actions);
      card.append(top, body);
      list.append(card);
    }
  };
  function compose(quote) {
    if (ctx.readonly) return;
    if (composer) {
      composer.querySelector('input').focus();
      return;
    }
    composer = el('div', 'annot-composer');
    wrap.classList.add('has-composer');
    const top = el('div', 'annot-composer-top'),
      tags = el('div', 'annot-type-seg');
    tags.setAttribute('role', 'radiogroup');
    tags.setAttribute('aria-label', 'Annotation intent');
    let tag = 'change';
    for (const value of ['change', 'question', 'nit', 'approve']) {
      const b = button(
        tagLabel(value),
        () => {
          tag = value;
          for (const node of tags.children) {
            node.classList.toggle('active', node === b);
            node.setAttribute('aria-checked', String(node === b));
          }
        },
        value === tag ? 'active' : '',
      );
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(value === tag));
      tags.append(b);
    }
    top.append(tags);
    if (quote) top.append(el('span', 'annot-quote', quote));
    const row = el('div', 'annot-composer-row'),
      input = el('input', 'note-input');
    input.type = 'text';
    input.placeholder = 'Add annotation...';
    input.setAttribute('aria-label', 'Annotation comment');
    const close = () => {
      composer?.remove();
      composer = null;
      wrap.classList.remove('has-composer');
      plus.focus();
    };
    const save = () => {
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      annotations.push({
        id: 'a_' + crypto.randomUUID(),
        block_id: segment.block_id,
        heading_path: segment.heading_path || [],
        ...(quote ? { quote } : {}),
        tag,
        comment: input.value,
      });
      close();
      draw();
      ctx.changed();
    };
    row.append(input, button('Save', save, 'btn btn-primary'), button('Cancel', close, 'btn btn-quiet'));
    composer.append(top, row);
    wrap.append(composer);
    input.focus();
    // Anywhere in the composer, ⌘↵ saves this annotation; it must not reach the page and submit the whole review.
    composer.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter' && (event.target === input || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.stopPropagation();
        save();
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    });
  }
  wrap.addEventListener('mouseup', (event) => {
    if (ctx.readonly || event.target.closest('.annot-composer,.annot-card,.sel-popover')) return;
    const selection = window.getSelection();
    if (
      !selection ||
      selection.isCollapsed ||
      !proseElement.contains(selection.anchorNode) ||
      !proseElement.contains(selection.focusNode)
    ) {
      popover.classList.remove('open');
      return;
    }
    pendingQuote = selection.toString();
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    popover.style.left = Math.max(8, Math.min(innerWidth - 150, rect.left + rect.width / 2 - 50)) + 'px';
    popover.style.top = Math.max(8, rect.top - 36) + 'px';
    popover.classList.add('open');
  });
  const onKey = (event) => {
    if (!wrap.isConnected) {
      document.removeEventListener('keydown', onKey);
      return;
    }
    if (inputFocus(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') popover.classList.remove('open');
    if (event.key.toLowerCase() === 'm') {
      const selection = window.getSelection(),
        inside = selection && !selection.isCollapsed && proseElement.contains(selection.anchorNode);
      if (inside || wrap.contains(document.activeElement)) {
        event.preventDefault();
        compose(inside ? selection.toString() : '');
        popover.classList.remove('open');
      }
    }
  };
  document.addEventListener('keydown', onKey);
  if (!ctx.readonly) wrap.append(plus);
  wrap.append(list, popover);
  draw();
  return wrap;
}
