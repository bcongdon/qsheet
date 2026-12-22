// Every block type the browser can show. A view exports mount(block, answer, ctx) and, if it needs work done
// before the page is drawn, prepare(boot). See blocks/README.md.
import * as triage from './triage/view.js';
import * as choice from './choice/view.js';
import * as draft from './draft/view.js';
import * as gallery from './gallery/view.js';
import * as html from './html/view.js';

export const views = { triage, choice, draft, gallery, html };
