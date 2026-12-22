// Every block type the browser can show. A view exports mount(block, answer, ctx) and, if it needs work done
// before the page is drawn, prepare(boot). See blocks/README.md.
import * as triage from './triage/view.js';
import './triage/style.css';
import * as choice from './choice/view.js';
import './choice/style.css';
import * as draft from './draft/view.js';
import './draft/style.css';
import * as gallery from './gallery/view.js';
import './gallery/style.css';
import * as html from './html/view.js';
import './html/style.css';

export const views = { triage, choice, draft, gallery, html };
