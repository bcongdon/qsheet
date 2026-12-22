/** JSON that is safe inside a script element: it can't close the element or break a line of code. */
const scriptJSON = (value) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/** The one HTML page. Everything on it is drawn by dist/core.js from `boot`. */
export const renderPage = (boot, nonce, basePath) =>
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>qsheet</title>',
    `<link rel="icon" type="image/png" href="${basePath}/assets/art/icon.png">`,
    `<link rel="stylesheet" href="${basePath}/assets/core.css"></head><body><div id="app"></div>`,
    `<script nonce="${nonce}">window.__QSHEET_BOOT__=${scriptJSON(boot)}</script>`,
    `<script defer src="${basePath}/assets/core.js"></script></body></html>`,
  ].join('');
