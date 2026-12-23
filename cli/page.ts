import type { Boot } from '../core/types.ts';
import { versionedPath } from './bundle.ts';

/** JSON that is safe inside a script element: it can't close the element or break a line of code. */
const scriptJSON = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const escapeText = (text: string): string => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Runs before anything is painted, so a dark page doesn't start with a white flash. theme.ts keeps it up to date.
const SET_THEME = `(() => {
  let saved;
  try { saved = localStorage.getItem('qsheet:theme'); } catch {}
  document.documentElement.dataset.theme =
    saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
})()`;

/** The one HTML page. Everything on it is drawn by dist/core.js from `boot`. */
export function renderPage(boot: Boot, nonce: string | undefined, basePath: string): string {
  const asset = (name: string) => basePath + versionedPath(name);
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeText(boot.meta?.title || 'Inbox')} · qsheet</title>`,
    `<script nonce="${nonce}">${SET_THEME}</script>`,
    `<link rel="icon" type="image/png" href="${asset('art/icon.png')}">`,
    `<link rel="stylesheet" href="${asset('core.css')}"></head><body><div id="app"></div>`,
    '<noscript>qsheet needs JavaScript to show this page.</noscript>',
    `<script nonce="${nonce}">window.__QSHEET_BOOT__=${scriptJSON(boot)}</script>`,
    `<script defer src="${asset('core.js')}"></script></body></html>`,
  ].join('');
}
