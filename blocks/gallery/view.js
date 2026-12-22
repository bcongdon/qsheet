import { el, button, inputFocus } from '../../web/src/dom.js';
import { setAnswer, toggleMulti } from '../../core/answers.mjs';
import { activeClass, reviewHint } from '../../web/src/answer-ui.js';

export async function prepare(boot) {
  for (const block of boot.document?.blocks || [])
    if (block.type === 'gallery') {
      const seed = `${boot.meta.id}:${boot.rev || boot.meta.currentRev}:${block.id}`;
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)));
      let state = new DataView(digest.buffer).getUint32(0);
      const random = () => {
        state += 0x6d2b79f5;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const order = block.variants.map((v) => v.id);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      block._blindOrder = order;
    }
}
export function mount(block, answer, ctx) {
  const matrix = !!block.rows,
    screens = block.rows || [{ id: 'image', label: 'Image' }];
  let blind = !!block.blind,
    transposed = block.default_axis === 'screens_as_columns',
    density = block.density || 'medium';
  const baseOrder = block.variants.map((v) => v.id),
    shuffled = block._blindOrder || baseOrder;
  let order = blind ? shuffled : baseOrder,
    vi = 0,
    ri = 0,
    pinned = 0,
    compare = false,
    fit = true,
    modal = null,
    noteEditor = null;
  answer.variant_notes ||= {};
  if (matrix) answer.cell_notes ||= {};
  answer.overall_note ||= '';
  if (blind) answer.blind_order = [...shuffled];
  const section = el('section', matrix ? 'section gallery-block matrix-block' : 'section gallery-block');
  section.dataset.blockId = block.id;
  const toolbar = el('div', 'matrix-toolbar'),
    toolbarLeft = el('div', 'matrix-toolbar-left'),
    controls = el('div', 'matrix-controls');
  toolbarLeft.append(el('h2', 'matrix-heading', block.prompt || 'Compare variants'));
  if (matrix)
    toolbarLeft.append(el('span', 'matrix-sub', `${screens.length * block.variants.length} screenshots`));
  const viewport = el('div', matrix ? 'matrix-viewport' : 'gallery-1d-grid');
  const cells = new Map(),
    noteStrips = new Map();
  const variant = (idx) => block.variants.find((v) => v.id === order[idx]);
  const label = (idx) => (blind ? `Option ${String.fromCharCode(65 + idx)}` : variant(idx).label);
  const shot = (idx) => (matrix ? variant(idx).images[screens[ri].id] : variant(idx).src);
  const imageURL = (src) => (ctx.boot.basePath && src?.startsWith('/c/') ? ctx.boot.basePath + src : src);
  const keyAt = (v = vi, r = ri) => `${variant(v).id}:${screens[r].id}`;
  const chosen = (id) => (Array.isArray(answer.value) ? answer.value.includes(id) : answer.value === id);
  const focusKey = (node) => node.dataset.focusKey;
  const focusShot = () => {
    const cell = cells.get(keyAt());
    if (cell) {
      cell.focus({ preventScroll: true });
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  const remember = () =>
    document.activeElement?.dataset.focusKey ||
    (section.contains(document.activeElement) ? `cell:${keyAt()}` : null);
  const restore = (key) => {
    if (key) section.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  };
  const updateFocus = () => {
    for (const [key, cell] of cells) cell.classList.toggle('is-focused', key === keyAt());
  };
  const updateSelected = () => {
    section.classList.toggle('is-overridden', !answer.untouched && answer.source !== 'ai_default');
    for (const node of section.querySelectorAll('[data-pick]')) {
      const id = node.dataset.pick,
        active = chosen(id),
        masked = blind && answer.source === 'ai_default';
      node.textContent = active && !masked ? 'Selected' : 'Select';
      node.setAttribute('aria-pressed', String(active && !masked));
      node.className =
        'pick-btn ' +
        (active && !masked
          ? activeClass(answer, id) === 'active-ai'
            ? 'active-ai'
            : 'selected active-user'
          : '');
      node
        .closest('.variant-col-head,.variant-row-head,.gallery-1d-card')
        ?.classList.toggle('is-selected', active && !masked);
    }
  };
  let syncReview = () => {};
  const pick = (index = vi) => {
    if (ctx.readonly) return;
    const id = variant(index).id;
    if (block.mode === 'multi') toggleMulti(answer, id, block.default);
    else setAnswer(answer, id, block.default);
    answer.needs_review = false;
    syncReview();
    updateSelected();
    if (modal) renderModal();
    ctx.changed();
  };
  const noteAllowed = block.allow_cell_notes ?? matrix;
  function syncNote(key, value) {
    answer.cell_notes[key] = value;
    const strip = noteStrips.get(key);
    if (strip) {
      strip.hidden = !value;
      strip.querySelector('.cell-note-text').textContent = value;
    }
    for (const input of modal?.querySelectorAll('.lb-note-input') || [])
      if (input.dataset.cellKey === key && input !== document.activeElement) input.value = value;
    ctx.changed();
  }
  function closeNote(cancel = false, returnFocus = true) {
    if (!noteEditor) return;
    const { key, original, node } = noteEditor;
    noteEditor = null;
    if (cancel) syncNote(key, original);
    node.remove();
    if (returnFocus) focusShot();
  }
  function editNote(v = vi, r = ri) {
    if (!noteAllowed || ctx.readonly) return;
    closeNote(false, false);
    vi = v;
    ri = r;
    updateFocus();
    const key = keyAt(),
      cell = cells.get(key),
      slot = cell?.closest('.shot-tile') || cell?.parentElement;
    if (!slot) return;
    const node = el('div', 'cell-note-editor'),
      input = el('input', 'cell-note-input');
    input.type = 'text';
    input.value = answer.cell_notes[key] || '';
    input.placeholder = 'Add screenshot note...';
    input.setAttribute('aria-label', `Note on ${label(vi)} · ${screens[ri].label}`);
    noteEditor = { key, original: input.value, node };
    input.addEventListener('input', () => syncNote(key, input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeNote(event.key === 'Escape');
      }
    });
    input.addEventListener('blur', () => {
      if (noteEditor?.node === node) closeNote(false, false);
    });
    node.append(
      input,
      button('Save', () => closeNote(), 'btn btn-quiet'),
    );
    slot.append(node);
    input.focus();
  }
  function header(index, cls) {
    const v = variant(index),
      node = el(matrix ? 'th' : 'div', cls),
      top = el('div', 'variant-head-top'),
      select = button('Select', () => pick(index), 'pick-btn');
    select.dataset.pick = v.id;
    select.dataset.focusKey = `pick:${v.id}`;
    select.disabled = !!ctx.readonly;
    top.append(el('span', 'variant-name', label(index)), select);
    node.append(top);
    if (!blind && v.subtitle) node.append(el('div', 'variant-spec', v.subtitle));
    if (block.allow_variant_notes !== false) {
      const note = el('input', 'variant-note-input');
      note.type = 'text';
      note.placeholder = `Note on ${label(index)}...`;
      note.setAttribute('aria-label', `Note on ${label(index)}`);
      note.value = answer.variant_notes[v.id] || '';
      note.dataset.focusKey = `variant-note:${v.id}`;
      note.disabled = !!ctx.readonly;
      note.addEventListener('input', () => {
        answer.variant_notes[v.id] = note.value;
        ctx.changed();
      });
      node.append(note);
    }
    return node;
  }
  function cell(index, screenIndex) {
    const v = variant(index),
      screen = screens[screenIndex],
      key = `${v.id}:${screen.id}`,
      container = el('div', 'shot-tile'),
      shotCard = el('div', 'shot-card');
    shotCard.tabIndex = 0;
    shotCard.setAttribute('role', 'button');
    shotCard.setAttribute('aria-label', `${label(index)} · ${screen.label}`);
    shotCard.dataset.cellRow = screenIndex;
    shotCard.dataset.cellCol = index;
    shotCard.dataset.cellKey = key;
    shotCard.dataset.focusKey = `cell:${key}`;
    const src = matrix ? v.images[screen.id] : v.src,
      frame = el('div', 'shot-frame');
    if (src) {
      const img = el('img');
      img.src = imageURL(src);
      img.alt = `${label(index)} · ${screen.label}`;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.dataset.rowId = screen.id;
      img.dataset.variantId = v.id;
      frame.append(img);
    } else frame.append(el('span', 'not-captured', 'Not captured'));
    shotCard.append(frame);
    shotCard.addEventListener('focus', () => {
      vi = index;
      ri = screenIndex;
      updateFocus();
    });
    shotCard.addEventListener('click', () => {
      vi = index;
      ri = screenIndex;
      openModal(false);
    });
    container.append(shotCard);
    cells.set(key, shotCard);
    if (noteAllowed) {
      const actions = el('div', 'shot-actions'),
        note = button('Note', () => editNote(index, screenIndex), 'shot-action-btn');
      note.dataset.focusKey = `note:${key}`;
      note.setAttribute('aria-label', `Note on ${label(index)} · ${screen.label}`);
      note.disabled = !!ctx.readonly;
      actions.append(note);
      container.append(actions);
      const strip = button('', () => editNote(index, screenIndex), 'cell-note-strip');
      strip.dataset.cellKey = key;
      strip.dataset.focusKey = `strip:${key}`;
      strip.append(el('span', 'cell-note-dot'), el('span', 'cell-note-text', answer.cell_notes[key] || ''));
      strip.hidden = !answer.cell_notes[key];
      strip.disabled = !!ctx.readonly;
      noteStrips.set(key, strip);
      container.append(strip);
    }
    return container;
  }
  function renderGrid(restoreKey) {
    closeNote(false, false);
    cells.clear();
    noteStrips.clear();
    viewport.replaceChildren();
    if (matrix) {
      const table = el('table', `matrix-table matrix-size-${density}${transposed ? ' transposed' : ''}`),
        thead = el('thead'),
        head = el('tr'),
        corner = el('th', 'matrix-corner', `${screens.length} screens × ${order.length} variants`);
      head.append(corner);
      if (!transposed) {
        for (let v = 0; v < order.length; v++) head.append(header(v, 'variant-col-head'));
      } else for (const screen of screens) head.append(el('th', 'screen-col-head', screen.label));
      thead.append(head);
      const body = el('tbody');
      if (!transposed)
        for (let r = 0; r < screens.length; r++) {
          const row = el('tr'),
            rowHead = el('th', 'screen-row-head');
          rowHead.append(
            el('span', 'screen-row-idx', String(r + 1)),
            el('span', 'screen-row-name', screens[r].label),
          );
          if (screens[r].description) rowHead.append(el('div', 'section-note', screens[r].description));
          row.append(rowHead);
          for (let v = 0; v < order.length; v++) {
            const td = el('td', 'matrix-cell');
            td.append(cell(v, r));
            row.append(td);
          }
          body.append(row);
        }
      else
        for (let v = 0; v < order.length; v++) {
          const row = el('tr');
          row.append(header(v, 'variant-row-head'));
          for (let r = 0; r < screens.length; r++) {
            const td = el('td', 'matrix-cell');
            td.append(cell(v, r));
            row.append(td);
          }
          body.append(row);
        }
      table.append(thead, body);
      viewport.append(table);
    } else {
      viewport.style.gridTemplateColumns = `repeat(${block.columns || Math.min(3, order.length)}, minmax(0,1fr))`;
      for (let v = 0; v < order.length; v++) {
        const card = el('div', 'gallery-1d-card'),
          h = header(v, 'variant-col-head');
        card.append(cell(v, 0), h);
        if (!blind) {
          const obj = variant(v);
          if (obj.caption) card.append(el('p', 'variant-spec', obj.caption));
          if (obj.meta)
            card.append(
              el(
                'div',
                'variant-spec',
                Object.entries(obj.meta)
                  .map(([k, val]) => `${k}: ${val}`)
                  .join(' · '),
              ),
            );
        }
        viewport.append(card);
      }
    }
    updateSelected();
    updateFocus();
    restore(restoreKey);
  }
  function toggleBlind() {
    const selectedId = variant(vi).id,
      key = remember();
    blind = !blind;
    order = blind ? shuffled : baseOrder;
    vi = Math.max(0, order.indexOf(selectedId));
    if (blind) answer.blind_order = [...shuffled];
    blindButton.setAttribute('aria-pressed', String(blind));
    renderGrid(key);
    if (modal) renderModal();
    ctx.changed();
  }
  function transpose() {
    const key = remember();
    transposed = !transposed;
    transposeButton.setAttribute('aria-pressed', String(transposed));
    renderGrid(key);
  }
  function size(value) {
    density = value;
    for (const b of sizeGroup.children) {
      b.classList.toggle('active', b.dataset.density === value);
      b.setAttribute('aria-pressed', String(b.dataset.density === value));
    }
    renderGrid(remember());
  }
  const sizeGroup = el('div', 'size-seg');
  for (const [name, value] of [
    ['Compact', 'compact'],
    ['Medium', 'medium'],
    ['Large', 'large'],
  ]) {
    const b = button(name, () => size(value), '');
    b.dataset.density = value;
    b.dataset.focusKey = `density:${value}`;
    b.classList.toggle('active', value === density);
    b.setAttribute('aria-pressed', String(value === density));
    sizeGroup.append(b);
  }
  const withKey = (b, key) => {
    b.append(el('kbd', '', key));
    return b;
  };
  const transposeButton = withKey(button('Transpose', transpose, 'btn btn-quiet'), 'T');
  transposeButton.dataset.focusKey = 'transpose';
  transposeButton.setAttribute('aria-pressed', String(transposed));
  const blindButton = withKey(button('Blind labels', toggleBlind, 'btn btn-quiet'), 'B');
  blindButton.dataset.focusKey = 'blind';
  blindButton.setAttribute('aria-pressed', String(blind));
  if (matrix) controls.append(sizeGroup, transposeButton);
  if (block.blind || block.allow_unblind) controls.append(blindButton);
  controls.append(
    withKey(
      button('Compare 2-Up', () => openModal(true), 'btn btn-quiet'),
      'C',
    ),
  );
  toolbar.append(toolbarLeft, controls);
  section.append(toolbar);
  if (matrix) {
    const legend = el('div', 'matrix-kbd-bar');
    const hints = [
      [['←', '→'], 'variant'],
      [['↑', '↓'], 'screen'],
      [['Space'], 'zoom'],
    ];
    if (noteAllowed && !ctx.readonly) hints.push([['N'], 'note']);
    if (!ctx.readonly) hints.push([['Enter'], 'pick']);
    for (const [keys, text] of hints) {
      const item = el('span', 'kbd-item');
      for (const key of keys) item.append(el('kbd', '', key));
      item.append(document.createTextNode(text));
      legend.append(item);
    }
    section.append(legend);
  }
  section.append(viewport);
  if (block.allow_overall_note !== false) {
    const overall = el('input', 'note-input gallery-overall-note');
    overall.type = 'text';
    overall.placeholder = 'Overall note...';
    overall.setAttribute('aria-label', 'Overall gallery note');
    overall.value = answer.overall_note;
    overall.disabled = !!ctx.readonly;
    overall.addEventListener('input', () => {
      answer.overall_note = overall.value;
      ctx.changed();
    });
    section.append(overall);
  }
  syncReview = reviewHint(section, answer);
  function openModal(twoUp = false) {
    closeNote(false, false);
    compare = twoUp;
    if (twoUp) {
      pinned = vi;
      if (order.length > 1) vi = (vi + 1) % order.length;
    }
    if (!modal) {
      modal = el('div', 'lightbox-backdrop open');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Screenshot comparison lightbox');
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
      });
      document.body.append(modal);
    }
    renderModal();
    modal.querySelector('[data-lb-close]').focus();
  }
  function closeModal() {
    modal?.remove();
    modal = null;
    updateFocus();
    focusShot();
  }
  function renderModal() {
    if (!modal) return;
    const previous = document.activeElement?.dataset.focusKey,
      box = el('div', 'lightbox-modal'),
      top = el('div', 'lb-topbar'),
      title = el('div', 'lb-title-group'),
      actions = el('div', 'lb-actions');
    title.append(
      el('span', 'lb-screen-label', `${screens[ri].label} (${ri + 1}/${screens.length})`),
      el('span', 'lb-variant-label', compare ? `${label(pinned)} vs ${label(vi)}` : label(vi)),
    );
    if (compare) {
      const pin = el('select', 'select-quiet');
      pin.setAttribute('aria-label', 'Pinned baseline variant');
      pin.dataset.focusKey = 'pin';
      for (let index = 0; index < order.length; index++) {
        const opt = el('option', '', label(index));
        opt.value = order[index];
        opt.selected = index === pinned;
        pin.append(opt);
      }
      pin.addEventListener('change', () => {
        pinned = order.indexOf(pin.value);
        if (vi === pinned && order.length > 1) vi = (vi + 1) % order.length;
        renderModal();
      });
      actions.append(pin);
    }
    const comp = withKey(
      button(
        'Compare 2-Up',
        () => {
          compare = !compare;
          if (compare) {
            pinned = vi;
            if (order.length > 1) vi = (vi + 1) % order.length;
          }
          renderModal();
        },
        'btn btn-quiet',
      ),
      'C',
    );
    comp.setAttribute('aria-pressed', String(compare));
    comp.dataset.focusKey = 'compare';
    const select = button('Select', () => pick(vi), 'btn btn-primary');
    if (!ctx.readonly) withKey(select, '↵');
    select.disabled = !!ctx.readonly;
    select.dataset.focusKey = 'select';
    const zoom = button(
      fit ? 'Fit' : '1:1',
      () => {
        fit = !fit;
        renderModal();
      },
      'btn btn-quiet',
    );
    zoom.dataset.focusKey = 'fit';
    zoom.setAttribute('aria-label', 'Toggle Fit or 1:1');
    zoom.setAttribute('aria-pressed', String(!fit));
    const close = withKey(button('Close', closeModal, 'btn btn-quiet'), 'Esc');
    close.dataset.lbClose = '';
    close.dataset.focusKey = 'close';
    actions.append(comp, zoom, select, close);
    top.append(title, actions);
    const stage = el('div', 'lb-stage');
    for (const index of compare ? [pinned, vi] : [vi]) {
      const v = variant(index),
        pane = el('div', `lb-pane${index === vi ? ' is-active-pane' : ''}`),
        head = el('div', 'lb-pane-head');
      head.append(
        el('span', 'lb-pane-title', label(index)),
        el('span', 'lb-pane-role', compare && index === pinned ? 'Pinned' : 'Active'),
      );
      const paneSelected = chosen(v.id) && !(blind && answer.source === 'ai_default'),
        panePick = button(
          paneSelected ? 'Selected' : 'Select',
          () => pick(index),
          'pick-btn' + (paneSelected ? ' selected' : ''),
        );
      panePick.disabled = !!ctx.readonly;
      panePick.setAttribute('aria-pressed', String(paneSelected));
      head.append(panePick);
      const canvas = el('div', 'lb-pane-canvas'),
        imageWrap = el('div', fit ? 'lb-svg-wrap' : 'lb-image-full');
      const src = matrix ? v.images[screens[ri].id] : v.src;
      if (src) {
        const img = el('img');
        img.src = imageURL(src);
        img.alt = `${label(index)} · ${screens[ri].label}`;
        img.dataset.rowId = screens[ri].id;
        img.dataset.variantId = v.id;
        img.decoding = 'async';
        imageWrap.append(img);
      } else imageWrap.append(el('span', 'not-captured', 'Not captured'));
      canvas.append(imageWrap);
      pane.append(head, canvas);
      if (noteAllowed) {
        const noteRow = el('div', 'lb-pane-note'),
          key = `${v.id}:${screens[ri].id}`,
          input = el('input', 'lb-note-input'),
          noteLabel = `Note on ${label(index)} · ${screens[ri].label}`;
        noteRow.append(el('label', 'lb-note-label', noteLabel));
        input.type = 'text';
        input.value = answer.cell_notes[key] || '';
        input.placeholder = 'Add screenshot note...';
        input.setAttribute('aria-label', noteLabel);
        input.dataset.cellKey = key;
        input.dataset.focusKey = `lb-note:${key}`;
        if (index === vi) input.dataset.lbActive = '';
        input.disabled = !!ctx.readonly;
        input.addEventListener('input', () => syncNote(key, input.value));
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            input.blur();
            modal?.querySelector('[data-lb-close]')?.focus();
          }
        });
        noteRow.append(input);
        pane.append(noteRow);
      }
      stage.append(pane);
    }
    const film = el('div', 'lb-filmstrip'),
      screenPills = el('div', 'lb-screen-pills'),
      variantTabs = el('div', 'lb-variant-tabs');
    for (let r = 0; r < screens.length; r++) {
      const b = button(
        `${r + 1} ${screens[r].label}`,
        () => {
          ri = r;
          renderModal();
        },
        'lb-pill' + (r === ri ? ' active' : ''),
      );
      b.dataset.focusKey = `screen:${r}`;
      b.setAttribute('aria-pressed', String(r === ri));
      screenPills.append(b);
    }
    for (let v = 0; v < order.length; v++) {
      const b = button(
        blind ? String.fromCharCode(65 + v) : label(v),
        () => {
          vi = v;
          renderModal();
        },
        'lb-vtab' + (v === vi ? ' active' : ''),
      );
      b.dataset.focusKey = `variant:${v}`;
      b.setAttribute('aria-pressed', String(v === vi));
      variantTabs.append(b);
    }
    film.append(screenPills, variantTabs);
    box.append(top, stage, film);
    modal.replaceChildren(box);
    if (previous)
      modal.querySelector(`[data-focus-key="${CSS.escape(previous)}"]`)?.focus({ preventScroll: true });
    updateFocus();
  }
  const onKey = (event) => {
    if (!section.isConnected) {
      document.removeEventListener('keydown', onKey);
      modal?.remove();
      return;
    }
    const active = document.activeElement,
      inside = modal
        ? modal.contains(active) || active === document.body
        : section.contains(active) || active === document.body;
    if (!inside) return;
    if (event.key === 'Escape' && modal && !inputFocus(active)) {
      event.preventDefault();
      event.stopPropagation();
      closeModal();
      return;
    }
    if (modal && event.key === 'Tab') {
      const controls = [
        ...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)'),
      ];
      if (event.shiftKey && active === controls[0]) {
        event.preventDefault();
        controls.at(-1).focus();
      } else if (!event.shiftKey && active === controls.at(-1)) {
        event.preventDefault();
        controls[0].focus();
      }
      return;
    }
    if (inputFocus(active) || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        vi = (vi + delta + order.length) % order.length;
        if (modal && compare && vi === pinned && order.length > 1)
          vi = (vi + delta + order.length) % order.length;
      } else ri = Math.max(0, Math.min(screens.length - 1, ri + (event.key === 'ArrowDown' ? 1 : -1)));
      if (modal) renderModal();
      else {
        updateFocus();
        focusShot();
      }
      return;
    }
    if (event.key === ' ' && active?.classList.contains('shot-card')) {
      event.preventDefault();
      openModal(false);
      return;
    }
    if (
      !ctx.readonly &&
      event.key === 'Enter' &&
      ((modal && !['BUTTON', 'SELECT'].includes(active?.tagName)) || active?.classList.contains('shot-card'))
    ) {
      event.preventDefault();
      pick();
      return;
    }
    if (key === 'n' && noteAllowed && !ctx.readonly) {
      event.preventDefault();
      if (modal) modal.querySelector('[data-lb-active]')?.focus();
      else editNote();
    }
    if (key === 'c') {
      event.preventDefault();
      if (modal) {
        compare = !compare;
        if (compare) {
          pinned = vi;
          if (order.length > 1) vi = (vi + 1) % order.length;
        }
        renderModal();
      } else openModal(true);
    }
    if (key === 't' && matrix && !modal) {
      event.preventDefault();
      transpose();
    }
    if (key === 'b' && (block.blind || block.allow_unblind)) {
      event.preventDefault();
      toggleBlind();
    }
    if (key === 'f' && modal) {
      event.preventDefault();
      fit = !fit;
      renderModal();
    }
    if (['1', '2', '3'].includes(key) && matrix && !modal) {
      event.preventDefault();
      size(['compact', 'medium', 'large'][Number(key) - 1]);
    }
  };
  document.addEventListener('keydown', onKey);
  renderGrid();
  return section;
}
