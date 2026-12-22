import { createModel, equal } from './model.js';
import { createUnsaved } from './unsaved.js';

const SAVE_DELAY_MS = 180;
const CHANGED_ELSEWHERE = 412;
const TEXT_FIELD = 'textarea,input:is(:not([type]),[type="text"],[type="search"]),[contenteditable]';

/**
 * Saves the answers shortly after each edit. `onStatus` runs when the text about saving changes, `onEdit` when the
 * answers do, and `onMerged` when answers given somewhere else were added to these.
 *
 * Nothing typed may be lost. While the server hasn't confirmed an edit, leaving the page keeps a copy in the browser
 * (see unsaved.js), and the next visit merges it back in. When another tab saved first, the server merges the two.
 */
export function createSaving(state, wire, { onStatus, onEdit, onMerged }) {
  const { boot } = state;
  const isStatic = boot.mode === 'static';
  const tabId = Math.random().toString(36).slice(2);
  const unsaved = createUnsaved(boot.meta?.id, tabId);
  let timer;
  let lastSave = Promise.resolve();
  // `editedSinceSubmit` lasts until a submit succeeds; edits count as unsaved until the server confirms them.
  let editedSinceSubmit = false;
  let edits = 0;
  let savedEdits = 0;
  // The answers as this page and the server last agreed on them.
  let agreed = { model: structuredClone(state.model), updatedAt: boot.draft?.updatedAt ?? null };
  // Set when the server holds answers from elsewhere that this page doesn't show yet.
  let isBehind = false;
  let isFinishing = false;

  function setStatus(text) {
    state.saveStatus = text;
    onStatus();
  }

  function showError(error) {
    // A failed fetch is a TypeError; a proxy whose server is gone answers with a 502.
    const isOffline = error.status >= 500 || (error instanceof TypeError && !error.status);
    setStatus(isOffline ? "Can't reach qsheet. Will save when it's back" : error.message || String(error));
  }

  const isUnsaved = () => edits > savedEdits && !state.readonly && !state.submission;

  function keepUnsaved() {
    if (!isStatic && isUnsaved())
      unsaved.keep({ rev: state.model.rev, base: agreed.model, model: state.model });
  }

  async function send(snapshot, edit) {
    const tab = { id: tabId, sees: agreed.updatedAt, edit };
    try {
      const saved = await wire.save(snapshot, { tab });
      agreed = { model: snapshot, updatedAt: saved.updatedAt };
    } catch (error) {
      if (error.status !== CHANGED_ELSEWHERE) throw error;
      showMerged(await wire.merge({ rev: snapshot.rev, base: agreed.model, model: snapshot }), edit);
    }
  }

  /** Show what the server merged, unless the user is in the middle of typing; then a later save tries again. */
  function showMerged(merged, edit = edits) {
    const model = createModel(boot, merged);
    const isTyping = document.activeElement?.matches(TEXT_FIELD) || document.querySelector('.annot-composer');
    const isSame = equal(model, state.model);
    isBehind = !isSame && !isFinishing && (edits > edit || !!isTyping);
    if (isBehind) return;
    agreed = { model: structuredClone(model), updatedAt: merged.updatedAt };
    if (isSame) return;
    state.model = model;
    onMerged();
  }

  async function save() {
    clearTimeout(timer);
    if (!state.model || state.readonly || state.submission) return;
    const snapshot = structuredClone(state.model);
    const editsInSnapshot = edits;
    // Saves run one after another, so an older one can't land on top of a newer one.
    lastSave = lastSave.catch(() => {}).then(() => send(snapshot, editsInSnapshot));
    try {
      await lastSave;
      savedEdits = Math.max(savedEdits, editsInSnapshot);
      if (savedEdits === edits) unsaved.forget();
      setStatus('Saved');
    } catch (error) {
      keepUnsaved();
      // The footer already says there is a newer revision, and loading it brings these answers along.
      if (error.status === 409) setStatus('Kept in this browser');
      else showError(error);
    }
  }

  /** Call after every change to the answers. */
  function changed() {
    if (state.readonly) return;
    editedSinceSubmit = true;
    edits++;
    state.submission = null;
    setStatus('Saving...');
    onEdit();
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  }

  /** Resolves once every edit so far has been sent. */
  async function finish() {
    clearTimeout(timer);
    isFinishing = true;
    try {
      if (editedSinceSubmit || isBehind) await save();
      else await lastSave;
    } finally {
      isFinishing = false;
    }
  }

  /** Show answers given elsewhere that were held back while the user was typing. */
  async function catchUp() {
    if (isBehind) await finish();
  }

  function markSubmitted() {
    editedSinceSubmit = false;
    savedEdits = edits;
    unsaved.forget();
  }

  /** Bring back answers an earlier visit couldn't save. Call once, before drawing the canvas. */
  async function restoreUnsaved() {
    if (isStatic || state.readonly) return;
    for (const { key, entry } of unsaved.list()) {
      try {
        const merged = await wire.merge(entry);
        state.model = createModel(boot, merged);
        agreed = { model: structuredClone(state.model), updatedAt: merged.updatedAt };
        unsaved.forget(key);
        setStatus('Restored your unsaved answers');
      } catch (error) {
        // An entry the server can't read will never work; anything else may next time.
        if (error.status === 400) unsaved.forget(key);
      }
    }
  }

  /** Call when the server can be reached again. */
  function retry() {
    if (isUnsaved()) save();
  }

  document.addEventListener('focusout', () => {
    if (isBehind) setTimeout(save);
  });

  // Leaving the page must not drop an edit that is waiting for its debounced save, still being sent, or failed to send.
  window.addEventListener('pagehide', () => {
    clearTimeout(timer);
    const needsSave = isStatic ? editedSinceSubmit : isUnsaved();
    if (!needsSave) return;
    keepUnsaved();
    const tab = { id: tabId, sees: agreed.updatedAt, edit: edits };
    wire.save(state.model, { tab, keepalive: true }).catch(() => {});
  });

  return {
    changed,
    catchUp,
    finish,
    keepUnsaved,
    markSubmitted,
    restoreUnsaved,
    retry,
    setStatus,
    showError,
  };
}
