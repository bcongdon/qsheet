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
import * as rank from './rank/view.ts';
import './rank/style.css';
import * as fields from './fields/view.ts';
import './fields/style.css';
import * as steps from './steps/view.ts';
import './steps/style.css';
import * as compare from './compare/view.ts';
import './compare/style.css';
import * as diff from './diff/view.ts';
import './diff/style.css';
import * as table from './table/view.ts';
import './table/style.css';

export const views: Record<string, BlockView> = {
  triage,
  choice,
  draft,
  gallery,
  rank,
  fields,
  steps,
  compare,
  diff,
  table,
  html,
};
