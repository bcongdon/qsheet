const SAVE_DELAY_MS = 180;

/**
 * Saves the answers shortly after each edit. `onStatus` runs when the text about saving changes, `onEdit` when the
 * answers do.
 */
export function createSaving(state, wire, { onStatus, onEdit }) {
  const isStatic = state.boot.mode === 'static';
  let timer;
  let lastSave = Promise.resolve();
  // `editedSinceSubmit` lasts until a submit succeeds; `unsaved` only until the next save starts.
  let editedSinceSubmit = false;
  let unsaved = false;

  function setStatus(text) {
    state.saveStatus = text;
    onStatus();
  }

  function showError(error) {
    setStatus(error.message || String(error));
  }

  async function save() {
    clearTimeout(timer);
    if (!state.model || state.readonly || state.submission) return;
    const snapshot = structuredClone(state.model);
    unsaved = false;
    // Saves run one after another, so an older one can't land on top of a newer one.
    lastSave = lastSave.catch(() => {}).then(() => wire.save(snapshot));
    try {
      await lastSave;
      setStatus('Saved');
    } catch (error) {
      setStatus(error.status === 409 ? 'Revision changed; edits remain in this tab' : error.message);
    }
  }

  /** Call after every change to the answers. */
  function changed() {
    if (state.readonly) return;
    editedSinceSubmit = true;
    unsaved = true;
    state.submission = null;
    setStatus('Saving...');
    onEdit();
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  }

  /** Resolves once every edit so far has been sent. */
  async function finish() {
    clearTimeout(timer);
    if (editedSinceSubmit) await save();
    else await lastSave;
  }

  function markSubmitted() {
    editedSinceSubmit = false;
  }

  // Leaving the page must not drop an edit still waiting for its debounced save.
  window.addEventListener('pagehide', () => {
    clearTimeout(timer);
    const needsSave = isStatic ? editedSinceSubmit : unsaved && !state.readonly && !state.submission;
    if (!needsSave) return;
    unsaved = false;
    wire.save(state.model, { keepalive: true }).catch(() => {});
  });

  return { changed, finish, markSubmitted, setStatus, showError };
}
