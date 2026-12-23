// Notes on single screenshots. A note shows as a strip under its screenshot in the grid and as a field in the
// lightbox; `write` keeps the two in step.
import { el, button } from '../../web/src/dom.ts';
import { textField } from '../../web/src/answer-ui.ts';
import type { Gallery } from './view.ts';
import { cellKey, moveTo, shotLabel } from './state.ts';

export interface CellNotes {
  noteText(key: string): string;
  /** Saves on every keystroke; `text` may come from the grid's editor or from the lightbox. */
  write(key: string, text: string): void;
  /** The "Note" button that appears over a screenshot, and the strip that shows its note. */
  drawControls(variantIndex: number, screenIndex: number): HTMLElement[];
  /** Opens the editor under a screenshot; by default, the current one. */
  edit(variantIndex?: number, screenIndex?: number): void;
  /** Closes the editor if it's open. `cancel` puts the old note back. */
  close(options?: { cancel?: boolean; returnFocus?: boolean }): void;
  forgetStrips(): void;
}

interface Editor {
  key: string;
  original: string;
  node: HTMLElement;
}

export function createCellNotes(gallery: Gallery): CellNotes {
  const { answer, ctx, state } = gallery;
  const strips = new Map<string, HTMLButtonElement>(); // cell key → the strip in the grid
  let editor: Editor | null = null; // the open one

  // view.ts adds `cell_notes` whenever notes are on, and nothing here runs when they aren't.
  const cellNotes = answer.cell_notes as Record<string, string>;

  const noteText = (key: string) => cellNotes[key] || '';

  function write(key: string, text: string) {
    cellNotes[key] = text;
    const strip = strips.get(key);
    if (strip) {
      strip.hidden = !text;
      (strip.querySelector('.cell-note-text') as Element).textContent = text;
    }
    gallery.lightbox.showNote(key, text);
    ctx.changed();
  }

  function drawControls(variantIndex: number, screenIndex: number) {
    const key = cellKey(state, variantIndex, screenIndex);
    const noteButton = button('Note', () => edit(variantIndex, screenIndex), 'shot-action-btn');
    noteButton.dataset.focusKey = `note:${key}`;
    noteButton.setAttribute('aria-label', `Note on ${shotLabel(state, variantIndex, screenIndex)}`);
    noteButton.disabled = !!ctx.readonly;
    const actions = el('div', 'shot-actions');
    actions.append(noteButton);

    const strip = button('', () => edit(variantIndex, screenIndex), 'cell-note-strip');
    strip.dataset.cellKey = key;
    strip.dataset.focusKey = `strip:${key}`;
    strip.append(el('span', 'cell-note-dot'), el('span', 'cell-note-text', noteText(key)));
    strip.hidden = !noteText(key);
    strip.disabled = !!ctx.readonly;
    strips.set(key, strip);
    return [actions, strip];
  }

  function edit(variantIndex = state.variantIndex, screenIndex = state.screenIndex) {
    if (!gallery.notesAllowed || ctx.readonly) return;
    close({ returnFocus: false });
    moveTo(state, variantIndex, screenIndex);
    gallery.grid.markCurrent();
    const key = cellKey(state);
    const tile = gallery.grid.shotCard(key)?.closest('.shot-tile');
    if (!tile) return;

    const input = textField('cell-note-input', {
      label: `Note on ${shotLabel(state, variantIndex, screenIndex)}`,
      placeholder: 'Add screenshot note...',
      value: noteText(key),
      onInput: (text) => write(key, text),
    });
    const saveButton = button('Save', () => close(), 'btn btn-quiet');
    // Keeps focus in the field: Safari doesn't focus a clicked button, so the editor would close before the click.
    saveButton.addEventListener('mousedown', (event) => event.preventDefault());
    const node = el('div', 'cell-note-editor');
    node.append(input, saveButton);
    node.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close({ cancel: event.key === 'Escape' });
    });
    node.addEventListener('focusout', (event) => {
      if (editor?.node === node && !node.contains(event.relatedTarget as Node | null))
        close({ returnFocus: false });
    });
    editor = { key, original: input.value, node };
    tile.append(node);
    input.focus();
  }

  function close({ cancel = false, returnFocus = true } = {}) {
    if (!editor) return;
    const { key, original, node } = editor;
    editor = null; // first, because removing the field blurs it, which would close it again
    if (cancel) write(key, original);
    node.remove();
    if (returnFocus) gallery.grid.focusCurrent();
  }

  return { noteText, write, drawControls, edit, close, forgetStrips: () => strips.clear() };
}
