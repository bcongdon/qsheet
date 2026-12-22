import './styles/index.css';
import { el, button } from './dom.js';
import { transport, copyJSON, downloadJSON } from './transport.js';
import { mountRail, mountInbox } from './inbox.js';
import {
  createModel,
  response,
  stats,
  missingRequired,
  arrivedReviewFlags,
  applyReviewFlags,
} from './model.js';
import { redrawDiagrams } from './mermaid.js';
import { renderMarkdown } from './markdown.js';
import { enhanceRich } from './rich-content.js';
import { views } from '../../blocks/views.js';
import { applyAccent } from './accent.js';
import { mountAccentPicker } from './accent-picker.js';
import { mountAnnotations } from './annotations.js';

const shortcut = (node, ...keys) => {
  for (const key of keys) node.append(el('kbd', '', key));
  return node;
};
const boot = window.__QSHEET_BOOT__ || { mode: 'live', canvases: [] };
const wire = transport(boot);
const started = Date.now();
const app = document.querySelector('#app') || document.body.appendChild(el('div'));
let model = boot.document ? createModel(boot, wire.restore()) : null;
// Which answers arrived flagged as changed by the agent; Reset keeps these flags rather than erasing them.
const arrivedForReview = model ? arrivedReviewFlags(boot, model) : {};
let readonly =
  !!boot.readonly || (boot.mode !== 'static' && ['submitted', 'cancelled'].includes(boot.meta?.status));
let canvases = boot.canvases || [];
let submitted = boot.submission || null;
let draftTimer,
  saveInFlight = Promise.resolve(),
  drawerReturn;
let savedState = 'Saved',
  unsaved = false;
let dirty = false,
  submitting = false;
// The sidebar stays as the user last left it. Until they choose, it starts closed on the Inbox, which already lists every canvas.
// On narrow screens it covers the page, so there it always starts closed and toggling it isn't remembered.
const narrow = matchMedia('(max-width:1079px)');
let railChoice;
try {
  railChoice = localStorage.getItem('qsheet:sidebar');
} catch {}
if (narrow.matches || (railChoice ? railChoice === 'closed' : !model))
  queueMicrotask(() => shell.classList.add('rail-collapsed'));
function toggleRail() {
  const closed = shell.classList.toggle('rail-collapsed');
  if (!narrow.matches)
    try {
      localStorage.setItem('qsheet:sidebar', closed ? 'closed' : 'open');
    } catch {}
}
let theme;
try {
  theme = localStorage.getItem('qsheet:theme');
} catch {}
document.documentElement.dataset.theme =
  theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  redrawDiagrams(document);
  try {
    localStorage.setItem('qsheet:theme', next);
  } catch {}
}
applyAccent(boot.accent);
const shell = el('div', 'app-shell'),
  main = el('main', 'main'),
  topbar = el('header', 'topbar'),
  topLeft = el('div', 'topbar-left'),
  topRight = el('div', 'topbar-right');
// One sidebar toggle, in the top bar, drawn as a conventional sidebar icon; [ is its shortcut.
const railToggle = button('', toggleRail, 'rail-toggle-btn');
railToggle.id = 'railToggleBtn';
railToggle.setAttribute('aria-label', 'Toggle sidebar');
railToggle.title = 'Toggle sidebar  [';
railToggle.innerHTML =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="M6 2.75v10.5"/></svg>';
// Project / title. The sidebar is the way back to the Inbox.
const breadcrumb = el('div', 'breadcrumb');
if (boot.meta) {
  if (boot.meta.session)
    breadcrumb.append(el('span', '', boot.meta.session), el('span', 'breadcrumb-sep', '/'));
  breadcrumb.append(el('span', 'breadcrumb-current', boot.meta.title));
}
topLeft.append(railToggle, breadcrumb);
if (boot.meta) {
  const revisions = el('select', 'select-quiet');
  revisions.setAttribute('aria-label', 'Revision');
  for (let rev = boot.meta.currentRev; rev >= 1; rev--) {
    const option = el('option', '', `v${rev}${rev === boot.meta.currentRev ? ' · current' : ''}`);
    option.value = String(rev);
    option.selected = rev === (boot.rev || boot.meta.currentRev);
    revisions.append(option);
  }
  revisions.onchange = () => {
    location.href = wire.href(boot.meta.id) + `?rev=${revisions.value}`;
  };
  if (boot.mode === 'static') revisions.disabled = true;
  topRight.append(revisions);
}
const payloadButton = shortcut(
  button('Payload', () => toggleDrawer()),
  'P',
);
payloadButton.id = 'topbarPayloadBtn';
if (model) topRight.append(payloadButton);
// Older daemons don't send an accent and can't save one, so the picker only appears when it can work.
if (boot.mode !== 'static' && boot.accent !== undefined)
  topRight.append(
    mountAccentPicker(boot.accent, {
      save: (value) => wire.saveAccent(value),
      onApply: () => redrawDiagrams(document),
    }),
  );
const themeButton = button('', toggleTheme, 'icon-btn');
themeButton.title = 'Toggle color theme';
themeButton.innerHTML =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="5.75" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 2.25a5.75 5.75 0 0 0 0 11.5z" fill="currentColor"/></svg>';
themeButton.classList.add('theme-toggle');
themeButton.id = 'topbarThemeToggleBtn';
themeButton.setAttribute('aria-label', 'Toggle color theme');
topRight.append(themeButton);
topbar.append(topLeft, topRight);
const workspace = el('div', 'workspace-scroll');
workspace.id = 'workspace';
main.append(topbar, workspace);
// On narrow screens the open sidebar covers its own toggle, so a tap beside it (or Escape) closes it.
const railCovers = () => narrow.matches && !shell.classList.contains('rail-collapsed');
main.addEventListener(
  'click',
  (event) => {
    if (railCovers()) {
      event.preventDefault();
      event.stopPropagation();
      toggleRail();
    }
  },
  true,
);
shell.append(main);
app.replaceChildren(shell);
function renderRail() {
  shell.querySelector('.rail')?.remove();
  const rail = mountRail(canvases, boot.meta?.id, {
    href: wire.href,
    onInbox: () => (location.href = wire.href()),
    onTheme: toggleTheme,
    onCollapse: toggleRail,
  });
  rail.id = 'rail';
  shell.prepend(rail);
}
renderRail();

const drawer = el('div', 'drawer-backdrop'),
  panel = el('aside', 'drawer-panel'),
  drawerHead = el('div', 'drawer-head'),
  drawerBody = el('div', 'drawer-body'),
  jsonPre = el('pre', 'json-pre');
jsonPre.id = 'jsonPreview';
panel.setAttribute('role', 'dialog');
panel.setAttribute('aria-label', 'JSON Payload');
const closeDrawer = button('Close', () => toggleDrawer(false), 'btn btn-quiet');
drawerHead.append(el('span', 'drawer-title', 'Payload'), closeDrawer);
// The copy icon turns into a tick for a moment once the text is really on the clipboard; the label keeps its width.
let copiedTimer;
const copyButton = button(
  '',
  async () => {
    try {
      await copyJSON(currentPayload());
    } catch (error) {
      showError(error);
      return;
    }
    copyButton.classList.add('is-copied');
    copyStatus.textContent = 'Copied';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copyButton.classList.remove('is-copied');
      copyStatus.textContent = '';
    }, 1600);
  },
  'btn copy-btn',
);
copyButton.setAttribute('aria-label', 'Copy JSON for agent');
copyButton.innerHTML =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="copy-sheets"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1"/></g><path class="copy-tick" pathLength="1" d="M3 8.5l3.2 3.2L13 4.8"/></svg><span class="copy-label"><span>Copy JSON for agent</span><span aria-hidden="true">Copied</span></span>';
const copyStatus = el('span', 'sr-only');
copyStatus.setAttribute('role', 'status');
const exportActions = el('div', 'drawer-actions');
exportActions.append(
  copyButton,
  copyStatus,
  button('Download .response.json', () => downloadJSON(currentPayload())),
);
drawerBody.append(jsonPre);
panel.append(drawerHead, exportActions, drawerBody);
drawer.append(panel);
document.body.append(drawer);
drawer.onclick = (event) => {
  if (event.target === drawer) toggleDrawer(false);
};
function currentPayload() {
  return submitted || response(boot, model, started);
}
function updatePayload() {
  if (model) jsonPre.textContent = JSON.stringify(currentPayload(), null, 2);
}
function toggleDrawer(force) {
  const open = force ?? !drawer.classList.contains('open');
  drawer.classList.toggle('open', open);
  if (open) {
    drawerReturn = document.activeElement;
    updatePayload();
    closeDrawer.focus();
  } else if (drawerReturn?.isConnected) drawerReturn.focus();
}
const footer = el('footer', 'sticky-footer'),
  footerStatus = el('span', 'footer-status'),
  footerActions = el('div', 'footer-actions');
const validation = el('div', 'error-banner validation-banner');
validation.hidden = true;
const submitAnyway = button('Submit anyway', () => submit(true), 'btn btn-quiet');
validation.append(
  el('span', '', 'Complete the highlighted field, or submit the current answers.'),
  submitAnyway,
);
main.insertBefore(validation, workspace);
// Reset everything on this canvas back to the agent's starting state, behind a native confirmation dialog.
const resetDialog = el('dialog', 'confirm-dialog');
resetDialog.setAttribute('aria-labelledby', 'resetDialogTitle');
const resetTitle = el('h2', '', 'Reset all answers?');
resetTitle.id = 'resetDialogTitle';
const resetActions = el('div', 'confirm-actions'),
  resetCancel = button('Keep my answers', () => resetDialog.close(), 'btn btn-quiet'),
  resetConfirm = button(
    'Reset',
    () => {
      resetDialog.close();
      resetAll();
    },
    'btn btn-danger',
  );
resetActions.append(resetCancel, resetConfirm);
resetDialog.append(
  resetTitle,
  el(
    'p',
    '',
    "This clears your picks, notes, draft edits, annotations and general note, and restores the agent's suggestions. It can't be undone.",
  ),
  resetActions,
);
document.body.append(resetDialog);
const resetButton = button(
  'Reset',
  () => {
    resetDialog.showModal();
    resetCancel.focus();
  },
  'btn-text',
);
resetButton.title = 'Reset all answers on this canvas';
const submitButton = shortcut(
  button('Submit', () => submit(), 'btn btn-primary'),
  '⌘',
  '↵',
);
submitButton.id = 'footerSubmitBtn';
const reopenButton = button('Undo dismiss', () => reopen(), 'btn');
reopenButton.hidden = true;
const dismissButton = button('Dismiss', () => submit(true, 'cancelled'), 'btn btn-quiet');
dismissButton.title = 'Close without answering. Your answers are kept, and you can undo this.';
// Once this canvas is answered, the next pending one takes Submit's place, on the same shortcut.
const nextButton = shortcut(
  button('Next canvas', () => goNext(), 'btn btn-primary'),
  '⌘',
  '↵',
);
nextButton.id = 'footerNextBtn';
const nextCanvas = () =>
  readonly && !boot.readonly && boot.mode !== 'static'
    ? canvases
        .filter((c) => c.id !== boot.meta.id && c.status === 'pending')
        .sort((a, b) => Number(b.session === boot.meta.session) - Number(a.session === boot.meta.session))[0]
    : undefined;
const goNext = () => {
  const next = nextCanvas();
  if (next) location.href = wire.href(next.id);
};
if (model) {
  footerActions.append(resetButton);
  footerActions.append(reopenButton, dismissButton);
  footerActions.append(submitButton, nextButton);
  footer.append(footerStatus, footerActions);
  main.append(footer);
}
function updateFooter() {
  if (!model) return;
  const count = stats(model);
  const modified = count.user_overrides + count.user_inputs;
  const dismissed = boot.meta.status === 'cancelled';
  reopenButton.hidden = !dismissed || boot.mode === 'static' || !!boot.readonly;
  dismissButton.hidden = readonly;
  resetButton.hidden = readonly;
  footerStatus.textContent = dismissed
    ? 'Dismissed'
    : readonly
      ? 'Read-only'
      : submitted
        ? 'Submitted'
        : `${savedState}${modified ? ` · ${modified} modified` : ''}${model.annotations.length ? ` · ${model.annotations.length} annotation${model.annotations.length === 1 ? '' : 's'}` : ''}`;
  if (boot.meta.mode === 'report')
    submitButton.firstChild.textContent = model.annotations.length
      ? `Send ${model.annotations.length} annotations`
      : 'Done';
  submitButton.disabled = readonly || submitting;
  const next = nextCanvas();
  nextButton.hidden = !next;
  submitButton.hidden = !!next;
  nextButton.title = next ? next.title : '';
}
function showError(error) {
  savedState = error.message || String(error);
  updateFooter();
}
async function save() {
  clearTimeout(draftTimer);
  if (!model || readonly || submitted) return;
  const snapshot = structuredClone(model);
  unsaved = false;
  saveInFlight = saveInFlight.catch(() => {}).then(() => wire.save(snapshot));
  try {
    await saveInFlight;
    savedState = 'Saved';
  } catch (error) {
    savedState = error.status === 409 ? 'Revision changed; edits remain in this tab' : error.message;
  }
  updateFooter();
}
function changed() {
  if (readonly) return;
  dirty = true;
  unsaved = true;
  submitted = null;
  savedState = 'Saving...';
  updateFooter();
  updatePayload();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(save, 180);
}
async function submit(force = false, status = 'submitted') {
  if (!model || readonly || submitting) return;
  // An annotation still being written is part of the review; keep it rather than dropping it.
  for (const save of workspace.querySelectorAll('.annot-composer .btn-primary')) save.click();
  const missing = missingRequired(boot.document, model);
  if (missing.length && !force && status === 'submitted') {
    validation.hidden = false;
    const target = workspace.querySelector(`[data-block-id="${CSS.escape(missing[0])}"]`);
    target?.classList.add('missing-field');
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    (target?.querySelector('input,button,textarea') || target)?.focus();
    return;
  }
  submitting = true;
  submitButton.disabled = true;
  clearTimeout(draftTimer);
  try {
    if (dirty) await save();
    else await saveInFlight;
    const result = await wire.submit(response(boot, model, started, status));
    submitted = result.submission || result;
    dirty = false;
    validation.hidden = true;
    if (boot.mode === 'static') {
      toggleDrawer(true);
      savedState = 'Submitted';
    } else {
      readonly = true;
      boot.meta.status = status;
      await refreshCanvases();
      await renderCanvas();
    }
    updateFooter();
    updatePayload();
  } catch (error) {
    showError(error);
  } finally {
    submitting = false;
    updateFooter();
  }
}
async function reopen() {
  try {
    const meta = await wire.reopen();
    boot.meta.status = meta.status || 'pending';
    readonly = !!boot.readonly;
    submitted = null;
    savedState = 'Reopened';
    await refreshCanvases();
    await renderCanvas();
  } catch (error) {
    showError(error);
  }
}
function resetAll() {
  if (readonly) return;
  model = applyReviewFlags(createModel(boot, null), arrivedForReview);
  changed();
  renderCanvas().then(updateFooter);
}
function mountGeneralNote() {
  const section = el('section', 'section general-note'),
    title = el('label', 'section-title', 'General note'),
    note = el('textarea', 'note-input general-note-input');
  note.id = 'generalNote';
  title.htmlFor = note.id;
  note.placeholder = 'Anything else the agent should know...';
  note.rows = 3;
  note.value = model.general_note;
  note.disabled = readonly;
  note.oninput = () => {
    model.general_note = note.value;
    changed();
  };
  section.append(title, note);
  return section;
}
async function renderCanvas() {
  for (const view of Object.values(views)) await view.prepare?.(boot);
  const hasMatrix = boot.document.blocks.some((block) => block.type === 'gallery' && block.rows);
  workspace.classList.toggle('matrix-scroll', hasMatrix);
  workspace.replaceChildren();
  const sheet = el('article', hasMatrix ? 'sheet matrix-sheet' : 'sheet'),
    head = el('div', 'sheet-head');
  head.append(
    el('h1', 'sheet-title', boot.meta.title),
    el('span', 'sheet-meta', `v${model.rev}${boot.meta.session ? ` · ${boot.meta.session}` : ''}`),
  );
  sheet.append(head);
  sheet.classList.toggle('is-readonly', readonly);
  if (readonly)
    sheet.append(
      el(
        'div',
        'readonly-banner',
        boot.readonly
          ? `Revision v${model.rev} · Read-only`
          : boot.meta.status === 'cancelled'
            ? 'Dismissed · Your answers were kept. Use Undo dismiss to keep working.'
            : 'Submitted · Read-only',
      ),
    );
  const ctx = { changed, readonly, boot, review: arrivedForReview };
  const entries = [];
  for (const segment of boot.document.segments) {
    if (segment.type === 'prose') {
      if (segment.kind === 'heading' && segment.markdown.replace(/^#+\s*/, '').trim() === boot.meta.title)
        continue;
      const prose = await renderMarkdown(segment.markdown, boot);
      const wrapped = mountAnnotations(segment, prose, model.annotations, ctx);
      wrapped.tabIndex = 0;
      entries.push({ segment, node: wrapped });
    } else {
      const block = boot.document.blocks.find((block) => block.id === segment.id);
      if (!block) continue;
      const mount = views[block.type]?.mount;
      if (!mount) continue;
      const mounted = mount(block, model.blocks[block.id], ctx);
      mounted.dataset.blockId = block.id;
      entries.push({ segment, node: mounted, block });
    }
  }
  // A figure's caption says what kind of diagram it is, read from the source.
  const diagramName = (language, source) => {
    if (language !== 'mermaid') return 'Graph';
    const type =
      source
        .split('\n')
        .slice(1)
        .find((line) => line.trim() && !/^\s*(%%|---)/.test(line))
        ?.trim()
        .match(/^[\w-]+/)?.[0] || '';
    return (
      {
        sequenceDiagram: 'Sequence',
        flowchart: 'Flowchart',
        graph: 'Flowchart',
        classDiagram: 'Classes',
        erDiagram: 'Entities',
        gantt: 'Timeline',
        timeline: 'Timeline',
        pie: 'Breakdown',
        mindmap: 'Mind map',
        journey: 'Journey',
        gitGraph: 'Branches',
      }[type] || (type.startsWith('stateDiagram') ? 'States' : 'Diagram')
    );
  };
  const richKind = (entry) =>
    entry.segment.type === 'prose'
      ? /^(`{3,}|~{3,})(mermaid|dot|graphviz)\b/.test(entry.segment.markdown)
        ? 'diagram'
        : /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/.test(entry.segment.markdown) && entry.segment.kind !== 'heading'
          ? 'math'
          : null
      : null;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (richKind(entry) === 'diagram') {
      const grid = el('div', 'ks-viz-grid');
      while (index < entries.length && richKind(entries[index])) {
        const item = entries[index],
          kind = richKind(item),
          card = el('section', 'ks-card'),
          cardHead = el('div', 'ks-card-head'),
          body = el('div', 'ks-card-body');
        const language = item.segment.markdown.match(/^\s*[`~]+([^\s]+)/)?.[1] || 'Diagram';
        cardHead.append(
          el('span', '', kind === 'math' ? 'Formula' : diagramName(language, item.segment.markdown)),
        );
        body.append(item.node);
        index++;
        if (kind === 'math')
          while (index < entries.length && richKind(entries[index]) === 'math') {
            body.append(entries[index].node);
            index++;
          }
        card.append(cardHead, body);
        grid.append(card);
      }
      sheet.append(grid);
      index--;
      continue;
    }
    sheet.append(entry.node);
  }
  if (boot.document.frontmatter.allow_general_note !== false && (!readonly || model.general_note))
    sheet.append(mountGeneralNote());
  workspace.append(sheet);
  await enhanceRich(sheet, boot);
  // A diagram too wide for its column takes the whole row instead of shrinking until its labels can't be read.
  for (const card of sheet.querySelectorAll('.ks-card')) {
    const svg = card.querySelector('.diagram svg');
    if (svg && svg.viewBox.baseVal.width > card.clientWidth * 1.25) card.classList.add('is-wide');
  }
  updateFooter();
  updatePayload();
}
async function refreshCanvases() {
  canvases = await wire.list();
  renderRail();
  updateFooter();
  if (!model) workspace.replaceChildren(mountInbox(canvases, { href: wire.href }));
}
window.addEventListener('keydown', (event) => {
  const active = document.activeElement;
  const editing = !!active?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && model) {
    event.preventDefault();
    if (event.repeat) return;
    if (readonly) goNext();
    else submit();
    return;
  }
  if (event.key === 'Escape') {
    if (railCovers()) {
      event.preventDefault();
      toggleRail();
      return;
    }
    if (editing) {
      active.blur();
      return;
    }
    if (drawer.classList.contains('open')) {
      event.preventDefault();
      toggleDrawer(false);
    }
    return;
  }
  if (editing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === '[') {
    event.preventDefault();
    toggleRail();
  }
  if (event.key.toLowerCase() === 'p' && model) {
    event.preventDefault();
    toggleDrawer();
  }
});
// Leaving the page must not drop an edit still waiting for its debounced save.
window.addEventListener('pagehide', () => {
  clearTimeout(draftTimer);
  if (boot.mode === 'static' ? dirty : unsaved && !readonly && !submitted) {
    unsaved = false;
    wire.save(model, { keepalive: true }).catch(() => {});
  }
});
wire.events(async (event) => {
  if (event.event === 'canvas.updated' && event.id === boot.meta?.id) {
    // M4 supplies the explicit merge banner before any new revision is loaded.
    savedState = `Revision v${event.rev} available`;
    updateFooter();
  }
  if (event.event.startsWith('canvas.'))
    try {
      await refreshCanvases();
    } catch {}
});
(async () => {
  if (model) await renderCanvas();
  else await refreshCanvases();
  window.__QSHEET_READY__ = true;
})().catch((error) => {
  showError(error);
  workspace.append(el('div', 'error-banner', error.message));
});
