// Shortcuts while focus is on a row or its buttons: J/K or arrows move, N opens the note, R the rationale, and an
// action's own key or its number picks it and moves on.
import { notAShortcut } from '../../web/src/answer-ui.ts';
import type { TriageRowEntry } from './row.ts';
import type { TriageAction } from './schema.ts';

const isShown = (entry: TriageRowEntry) => !entry.node.hidden;

export function rowShortcuts(entries: TriageRowEntry[], actions: TriageAction[]) {
  return (event: KeyboardEvent) => {
    if (notAShortcut(event)) return;
    const entry = entries.find(({ node }) => node.contains(event.target as Node | null));
    if (!entry) return;

    if (['j', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      focusNeighbour(entries, entry, 1);
    } else if (['k', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      focusNeighbour(entries, entry, -1);
    } else if (event.key === 'n' && entry.note) {
      event.preventDefault();
      entry.note.reveal();
    } else if (event.key === 'r' && entry.rationale) {
      event.preventDefault();
      entry.rationale.toggle();
    } else {
      const action = actions.find(({ key }, index) => key === event.key || String(index + 1) === event.key);
      if (!action) return;
      event.preventDefault();
      entry.pick(action.value);
      focusAfterPick(entries, entry);
    }
  };
}

function focusNeighbour(entries: TriageRowEntry[], entry: TriageRowEntry, step: number) {
  const shown = entries.filter(isShown);
  const target = shown.indexOf(entry) + step;
  shown[Math.max(0, Math.min(shown.length - 1, target))].node.focus();
}

// The next row still showing, or the last one. The pick may have hidden the current row, or every row.
function focusAfterPick(entries: TriageRowEntry[], entry: TriageRowEntry) {
  const next = entries.slice(entries.indexOf(entry) + 1).find(isShown) || entries.findLast(isShown);
  next?.node.focus();
}
