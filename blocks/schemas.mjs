// Every block type an author can write, by the name after `qsheet:`. Runs in Node and the browser.
// See README.md in this folder.
import triage from './triage/schema.mjs';
import choice from './choice/schema.mjs';
import draft from './draft/schema.mjs';
import gallery from './gallery/schema.mjs';
import html from './html/schema.mjs';

export const schemas = Object.fromEntries(
  [triage, choice, draft, gallery, html].map((schema) => [schema.type, schema]),
);
