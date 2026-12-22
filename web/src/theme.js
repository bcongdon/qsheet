import { redrawDiagrams } from './mermaid.js';
import { readSetting, writeSetting } from './settings.js';

const page = document.documentElement;

/** Uses the theme the user last picked, or the system's until they pick one. */
export function applySavedTheme() {
  const systemTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  page.dataset.theme = readSetting('theme') || systemTheme;
}

export function toggleTheme() {
  const next = page.dataset.theme === 'dark' ? 'light' : 'dark';
  page.dataset.theme = next;
  redrawDiagrams(document);
  writeSetting('theme', next);
}
