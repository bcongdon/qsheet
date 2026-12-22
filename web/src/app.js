// Starts the page and connects its parts. Each part owns one thing and lives in its own file; what they share is
// the state object from page-state.js. Parts never import each other's instances: they get what they need here.
import './styles/index.css';
import { applyAccent } from './accent.js';
import { art } from './art.js';
import { renderCanvas } from './canvas-page.js';
import { el } from './dom.js';
import { createFooter } from './footer.js';
import { createInbox } from './inbox.js';
import { applyReviewFlags, createModel } from './model.js';
import { createPageState, currentPayload, nextPendingCanvas } from './page-state.js';
import { createPayloadDrawer } from './payload-drawer.js';
import { createResetDialog } from './reset-dialog.js';
import { createSaving } from './saving.js';
import { installShortcuts } from './shortcuts.js';
import { createSidebar } from './sidebar.js';
import { createSubmit } from './submit.js';
import { applySavedTheme } from './theme.js';
import { mountTopBar } from './top-bar.js';
import { transport } from './transport.js';

const boot = window.__QSHEET_BOOT__ || { mode: 'live', canvases: [] };
const wire = transport(boot);
const state = createPageState(boot, wire);

applySavedTheme();
applyAccent(boot.accent);

const shell = el('div', 'app-shell');
const main = el('main', 'main');
const workspace = el('div', 'workspace-scroll');
workspace.id = 'workspace';

const sidebar = createSidebar({
  shell,
  main,
  startsClosed: !state.model,
  currentId: boot.meta?.id,
  href: wire.href,
  basePath: boot.basePath,
});
const inbox = state.model ? null : createInbox({ href: wire.href, basePath: boot.basePath });
const saving = createSaving(state, wire, {
  onStatus: () => footer.update(),
  onEdit: () => drawer.update(),
});
const drawer = createPayloadDrawer({
  getPayload: () => currentPayload(state),
  onError: saving.showError,
});
const submission = createSubmit(
  { state, wire, saving, workspace },
  {
    onSubmitting: () => footer.update(),
    onStaticSubmit: () => drawer.toggle(true),
    onStatusChange: async () => {
      await refreshCanvases();
      await showCanvas();
    },
  },
);
const resetDialog = createResetDialog(resetAnswers);
const footer = createFooter(state, {
  onReset: resetDialog.open,
  onReopen: submission.reopen,
  onDismiss: submission.dismiss,
  onSubmit: submission.submit,
  onNext: openNextCanvas,
});
const topBar = mountTopBar({
  boot,
  wire,
  onToggleSidebar: sidebar.toggle,
  onTogglePayload: () => drawer.toggle(),
});

main.append(topBar, submission.banner, workspace);
if (state.model) main.append(footer.node);
shell.append(main);
const app = document.querySelector('#app') || document.body.appendChild(el('div'));
app.replaceChildren(shell);
document.body.append(drawer.node, resetDialog.node);

installShortcuts({
  hasCanvas: () => !!state.model,
  sidebar,
  drawer,
  submitOrNext: () => (state.readonly ? openNextCanvas() : submission.submit()),
});

async function showCanvas() {
  await renderCanvas(workspace, state, saving.changed);
  footer.update();
  drawer.update();
}

async function refreshCanvases() {
  state.canvases = await wire.list();
  sidebar.showCanvases(state.canvases);
  footer.update();
  inbox?.show(state.canvases);
}

function openNextCanvas() {
  const next = nextPendingCanvas(state);
  if (next) location.href = wire.href(next.id);
}

function resetAnswers() {
  if (state.readonly) return;
  state.model = applyReviewFlags(createModel(boot, null), state.arrivedForReview);
  saving.changed();
  showCanvas();
}

async function onServerEvent({ event, id, rev }) {
  // The page keeps showing this revision; loading the new one is up to the user.
  // The page may have opened on this revision just before its event arrived.
  if (event === 'canvas.updated' && id === boot.meta?.id && rev > boot.meta.currentRev)
    saving.setStatus(`Revision v${rev} available`);
  if (event === 'canvas.archived' && id === boot.meta?.id) {
    boot.meta.status = 'archived';
    state.readonly = true;
    await showCanvas();
  }
  if (!event.startsWith('canvas.')) return;
  try {
    await refreshCanvases();
  } catch {}
}

async function start() {
  sidebar.showCanvases(state.canvases);
  if (inbox) workspace.append(inbox.node);
  wire.events(onServerEvent);
  if (state.model) await showCanvas();
  else await refreshCanvases();
  window.__QSHEET_READY__ = true;
}

start().catch((error) => {
  saving.showError(error);
  inbox?.node.remove();
  workspace.append(art('sorry', boot.basePath), el('div', 'error-banner', error.message));
});
