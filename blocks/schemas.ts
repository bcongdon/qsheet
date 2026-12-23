// Every block type an author can write, by the name after `qsheet:`. Runs in Node and the browser.
// See README.md in this folder.
import type { BlockSchema } from '../core/block.ts';
import triage from './triage/schema.ts';
import choice from './choice/schema.ts';
import draft from './draft/schema.ts';
import gallery from './gallery/schema.ts';
import html from './html/schema.ts';

const all: BlockSchema[] = [triage, choice, draft, gallery, html];

export const schemas: Record<string, BlockSchema> = Object.fromEntries(
  all.map((schema) => [schema.type, schema]),
);
