import { views } from '../../blocks/views.ts';
import { art } from './art.ts';
import { mountAnnotations } from './annotations.ts';
import { el } from './dom.ts';
import { groupFigures, widenLargeFigures } from './figures.ts';
import { renderMarkdown } from './markdown.ts';
import { enhanceRich } from './rich-content.ts';

const ENHANCE_GRACE_MS = 120;
let latestRender = 0;

/** Draws the canvas into `workspace`, replacing what was there. `changed` is called after every edit. */
export async function renderCanvas(workspace, state, changed) {
  const { boot } = state;
  const thisRender = ++latestRender;
  for (const view of Object.values(views)) await view.prepare?.(boot);
  const { readonly } = state;

  const fillsPage = isFullPage(boot);
  workspace.classList.toggle('matrix-scroll', fillsPage);

  const sheet = el('article', fillsPage ? 'sheet matrix-sheet' : 'sheet');
  sheet.classList.toggle('is-readonly', readonly);
  sheet.append(sheetHead(boot.meta, state.model.rev));
  if (readonly) sheet.append(readonlyBanner(boot, state.model.rev));

  // What every block view and annotation gets; blocks/README.md documents it.
  const ctx = { changed, readonly, boot, review: state.arrivedForReview };
  sheet.append(...groupFigures(await mountSegments(state, ctx)));
  if (boot.document.frontmatter.allow_general_note !== false && (!readonly || state.model.general_note))
    sheet.append(generalNote(state, changed));

  // Rendering waits for diagrams and text, so a reset or submit can start another one first. Only the newest shows.
  if (thisRender !== latestRender) return;
  // Usually the libraries for diagrams, code and math are at hand and everything appears together. The first time they
  // have to be downloaded, so show the text rather than wait for them.
  const enhanced = enhanceRich(sheet, boot);
  await Promise.race([enhanced, new Promise((resolve) => setTimeout(resolve, ENHANCE_GRACE_MS))]);
  if (thisRender !== latestRender) return;
  const { scrollTop } = workspace;
  workspace.replaceChildren(sheet);
  workspace.scrollTop = scrollTop;
  await enhanced;
  widenLargeFigures(sheet);
}

/**
 * A block that wants the whole page, such as a comparison matrix, gets it only when it is the whole page. Beside
 * anything else it's a block like the rest, and the page scrolls.
 */
function isFullPage({ document, meta }) {
  const [only, ...others] = document.segments.filter((segment) => !repeatsTitle(segment, meta.title));
  if (!only || others.length) return false;
  return document.blocks.some((block) => block.id === only.id && views[block.type]?.fillsPage?.(block));
}

function sheetHead(meta, rev) {
  const head = el('div', 'sheet-head');
  head.append(
    el('h1', 'sheet-title', meta.title),
    el('span', 'sheet-meta', `v${rev}${meta.session ? ` · ${meta.session}` : ''}`),
  );
  return head;
}

function readonlyBanner(boot, rev) {
  const banner = (text) => {
    const node = el('div', 'readonly-banner', text);
    node.tabIndex = -1; // submit.ts moves the keyboard here
    return node;
  };
  if (boot.readonly) return banner(`Revision v${rev} · Read-only`);
  if (boot.meta.status === 'cancelled')
    return banner('Dismissed · Your answers were kept. Use Undo dismiss to keep working.');
  if (boot.meta.status === 'archived') return banner('Archived · Read-only');
  const submitted = banner('Submitted · Read-only');
  submitted.prepend(art('submitted'));
  return submitted;
}

/** One `{ segment, node }` for each piece of prose and each block, in order. */
async function mountSegments(state, ctx) {
  const entries = [];
  for (const segment of ctx.boot.document.segments) {
    const node =
      segment.type === 'prose' ? await mountProse(segment, state, ctx) : mountBlock(segment.id, state, ctx);
    if (node) entries.push({ segment, node });
  }
  return entries;
}

async function mountProse(segment, state, ctx) {
  if (repeatsTitle(segment, ctx.boot.meta.title)) return null;
  const prose = await renderMarkdown(segment.markdown, ctx.boot);
  const node = mountAnnotations(segment, prose, state.model.annotations, ctx);
  node.tabIndex = 0;
  return node;
}

/** The sheet already shows the title, so the document's own copy of it is left out. */
function repeatsTitle({ kind, markdown }, title) {
  return kind === 'heading' && markdown.replace(/^#+\s*/, '').trim() === title;
}

function mountBlock(id, state, ctx) {
  const block = ctx.boot.document.blocks.find((candidate) => candidate.id === id);
  const mount = block && views[block.type]?.mount;
  if (!mount) return null;
  const node = mount(block, state.model.blocks[id], ctx);
  node.dataset.blockId = id;
  return node;
}

function generalNote(state, changed) {
  const note = el('textarea', 'note-input general-note-input');
  note.id = 'generalNote';
  note.placeholder = 'Anything else the agent should know...';
  note.rows = 3;
  note.value = state.model.general_note;
  note.disabled = state.readonly;
  note.oninput = () => {
    state.model.general_note = note.value;
    changed();
  };

  const label = el('label', 'section-title', 'General note');
  label.htmlFor = note.id;
  const section = el('section', 'section general-note');
  section.append(label, note);
  return section;
}
