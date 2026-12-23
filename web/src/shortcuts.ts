const EDITABLE = 'input,textarea,select,[contenteditable]:not([contenteditable="false"])';
/** What covers the page and has keys of its own: the reset dialog and a gallery's lightbox. */
const OPEN_DIALOG = 'dialog[open],[role="dialog"][aria-modal="true"]';
const isEditing = () => !!document.activeElement?.closest(EDITABLE);

/** What the shortcuts act on. */
interface ShortcutPage {
  hasCanvas(): boolean;
  sidebar: { coversPage(): boolean; toggle(): void };
  drawer: { isOpen(): boolean; toggle(open?: boolean): void };
  submitOrNext(): void;
}

interface Shortcut {
  key: string;
  with?: 'command' | 'anything';
  when?: () => boolean;
  run: () => void;
  keepDefault?: boolean;
  once?: boolean;
}

/**
 * The page's keyboard shortcuts. For each key press the first row whose key and conditions match runs, and only that
 * one. (Blocks and annotations handle their own keys, such as M to annotate, while they have focus.)
 *
 *   key    compared without regard to case
 *   with   'command': ⌘ or Ctrl held, even while editing
 *          'anything': whatever else is held, even while editing
 *          left out: the key alone, and not while editing
 *   when   optional condition
 *   run    what it does; the browser's own action for the key is prevented unless `keepDefault`
 *   once   holding the key down doesn't repeat it
 */
function shortcutTable({ hasCanvas, sidebar, drawer, submitOrNext }: ShortcutPage): Shortcut[] {
  return [
    { key: 'Enter', with: 'command', when: hasCanvas, run: submitOrNext, once: true },
    { key: 'Escape', with: 'anything', when: sidebar.coversPage, run: sidebar.toggle },
    { key: 'Escape', with: 'anything', when: isEditing, run: leaveField, keepDefault: true },
    { key: 'Escape', with: 'anything', when: drawer.isOpen, run: () => drawer.toggle(false) },
    { key: '[', run: sidebar.toggle },
    { key: 'p', when: hasCanvas, run: () => drawer.toggle() },
  ];
}

const leaveField = () => (document.activeElement as HTMLElement).blur();

export function installShortcuts(page: ShortcutPage) {
  const table = shortcutTable(page);
  window.addEventListener('keydown', (event) => {
    if (document.querySelector(OPEN_DIALOG)) return;
    const shortcut = table.find((candidate) => matches(candidate, event));
    if (!shortcut) return;
    if (!shortcut.keepDefault) event.preventDefault();
    if (shortcut.once && event.repeat) return;
    shortcut.run();
  });
}

function matches(shortcut: Shortcut, event: KeyboardEvent) {
  // Autofill sends key events with no key.
  if (event.key?.toLowerCase() !== shortcut.key.toLowerCase()) return false;
  if (!modifiersMatch(shortcut.with, event)) return false;
  return !shortcut.when || shortcut.when();
}

function modifiersMatch(required: Shortcut['with'], event: KeyboardEvent) {
  const command = event.metaKey || event.ctrlKey;
  if (required === 'anything') return true;
  if (required === 'command') return command;
  return !command && !event.altKey && !isEditing();
}
