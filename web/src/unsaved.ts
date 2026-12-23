import type { UnsavedAnswers } from './types.ts';

// Answers the server hasn't confirmed, kept in this browser until it has. Each tab has its own entry, so two tabs
// that lose the server at once don't overwrite each other.
const PREFIX = 'qsheet:unsaved:';

export function createUnsaved(canvasId: string | undefined, tabId: string) {
  const prefix = `${PREFIX}${canvasId}:`;
  const ownKey = prefix + tabId;

  // Storage can be full or turned off. The page still works then, only without this safety net.
  const attempt = <T>(action: () => T): T | undefined => {
    try {
      return action();
    } catch {
      return undefined;
    }
  };

  return {
    keep: (entry: UnsavedAnswers) => attempt(() => localStorage.setItem(ownKey, JSON.stringify(entry))),
    forget: (key = ownKey) => attempt(() => localStorage.removeItem(key)),
    /** Every entry for this canvas, from any tab. */
    list: () =>
      attempt(() =>
        Object.keys(localStorage)
          .filter((key) => key.startsWith(prefix))
          .map((key) => ({ key, entry: JSON.parse(localStorage.getItem(key) ?? 'null') as UnsavedAnswers })),
      ) || [],
  };
}
