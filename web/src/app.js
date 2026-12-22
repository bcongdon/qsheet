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
import { CLOSED, createPageState, currentPayload, nextPendingCanvas } from './page-state.js';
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
workspace.tabIndex = -1;

const sidebar = createSidebar({
  shell,
  main,
  startsClosed: !state.model,
  currentId: boot.meta?.id,
  href: wire.href,
});
const inbox = state.model ? null : createInbox({ href: wire.href });
const saving = createSaving(state, wire, {
  onStatus: () => footer.update(),
  onEdit: () => {
    drawer.update();
    submission.clearAnswered();
  },
  onMerged: () => showCanvas(),
});
const drawer = createPayloadDrawer({
  getPayload: () => currentPayload(state),
  onError: saving.showError,
  // The page behind the drawer is out of reach until it closes, for the keyboard as much as for the mouse.
  onToggle: (open) => (shell.inert = open),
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
  onLoadRevision: () => location.assign(wire.href(boot.meta.id)),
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
  inbox?.show(state.canvases);
  await followCanvas(state.canvases.find((canvas) => canvas.id === boot.meta?.id));
  footer.update();
}

/** Notice what happened to this canvas elsewhere: in another tab, on another device or from the agent. */
async function followCanvas(latest) {
  if (!latest || boot.readonly || state.submitting) return;
  // The page keeps showing this revision; loading the new one is up to the user.
  if (latest.currentRev > boot.meta.currentRev) state.newRevision = latest.currentRev;
  else if (latest.status !== boot.meta.status && CLOSED.includes(latest.status)) await showClosed(latest);
}

async function showClosed(latest) {
  saving.keepUnsaved();
  if (latest.status !== 'archived') {
    const { draft, submission } = await wire.load();
    state.model = createModel(boot, submission || draft);
    state.submission = submission;
  }
  boot.meta.status = latest.status;
  state.readonly = true;
  await showCanvas();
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

async function onServerEvent({ event }) {
  if (!event.startsWith('canvas.')) return;
  try {
    await refreshCanvases();
  } catch {}
}

async function onReconnect() {
  saving.retry();
  await onServerEvent({ event: 'canvas.updated' });
}

async function start() {
  if (state.model) await saving.restoreUnsaved();
  sidebar.showCanvases(state.canvases);
  if (inbox) workspace.append(inbox.node);
  wire.events(onServerEvent, onReconnect);
  // So that the space bar and arrows scroll, and Tab starts at the content.
  if (document.activeElement === document.body) workspace.focus({ preventScroll: true });
  if (state.model) await showCanvas();
  else inbox.show(state.canvases);
  window.__QSHEET_READY__ = true;
}

start().catch((error) => {
  saving.showError(error);
  inbox?.node.remove();
  workspace.append(art('sorry'), el('div', 'error-banner', error.message));
});
