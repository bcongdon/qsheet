import { button, el } from './dom.ts';

/** Asks before resetting everything on this canvas to the agent's starting state. */
export function createResetDialog(onReset: () => void) {
  const dialog = el('dialog', 'confirm-dialog');
  const title = el('h2', '', 'Reset all answers?');
  title.id = 'resetDialogTitle';
  dialog.setAttribute('aria-labelledby', title.id);

  const keepButton = button('Keep my answers', () => dialog.close(), 'btn btn-quiet');
  const confirmReset = () => {
    dialog.close();
    onReset();
  };
  const actions = el('div', 'confirm-actions');
  actions.append(keepButton, button('Reset', confirmReset, 'btn btn-danger'));

  const warning =
    "This clears your picks, notes, draft edits, annotations and general note, and restores the agent's suggestions. It can't be undone.";
  dialog.append(title, el('p', '', warning), actions);

  function open() {
    dialog.showModal();
    keepButton.focus();
  }

  return { node: dialog, open };
}
