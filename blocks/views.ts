// Every block type the browser can show. A view exports mount(block, answer, ctx) and, if it needs work done
// before the page is drawn, prepare(boot). See blocks/README.md.
import type { BlockView } from '../web/src/types.ts';
import * as triage from './triage/view.ts';
import './triage/style.css';
import * as choice from './choice/view.ts';
import './choice/style.css';
import * as draft from './draft/view.ts';
import './draft/style.css';
import * as gallery from './gallery/view.ts';
import './gallery/style.css';
import * as html from './html/view.ts';
import './html/style.css';

export const views: Record<string, BlockView> = { triage, choice, draft, gallery, html };
