import type { CanvasResponse } from '../../core/types.ts';
import { button, el } from './dom.ts';
import { copyJSON, downloadJSON } from './export-json.ts';

const COPIED_MS = 1600;
// Both labels are always there, one hidden, so the button keeps its width when they swap.
const COPY_ICON_AND_LABEL =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="copy-sheets"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1"/></g><path class="copy-tick" pathLength="1" d="M3 8.5l3.2 3.2L13 4.8"/></svg><span class="copy-label"><span>Copy JSON for agent</span><span aria-hidden="true">Copied</span></span>';

interface DrawerOptions {
  /** The JSON the agent receives, or null on a page without answers. */
  getPayload(): CanvasResponse | null;
  onError(error: unknown): void;
  onToggle(open: boolean): void;
}

/** The drawer showing the JSON the agent receives. */
export function createPayloadDrawer({ getPayload, onError, onToggle }: DrawerOptions) {
  const preview = el('pre', 'json-pre');
  preview.id = 'jsonPreview';
  const body = el('div', 'drawer-body');
  body.append(preview);

  const closeButton = button('Close', () => toggle(false), 'btn btn-quiet');
  const head = el('div', 'drawer-head');
  head.append(el('span', 'drawer-title', 'Payload'), closeButton);

  const actions = el('div', 'drawer-actions');
  actions.append(
    ...copyControls(getPayload, onError),
    button('Download .response.json', () => {
      const payload = getPayload();
      if (payload) downloadJSON(payload);
    }),
  );

  const panel = el('aside', 'drawer-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'JSON Payload');
  panel.append(head, actions, body);

  const node = el('div', 'drawer-backdrop');
  node.append(panel);
  node.onclick = (event) => {
    if (event.target === node) toggle(false);
  };

  let returnFocusTo: HTMLElement | null | undefined;
  const isOpen = () => node.classList.contains('open');

  function toggle(open = !isOpen()) {
    if (open === isOpen()) return;
    const focused = document.activeElement as HTMLElement | null;
    node.classList.toggle('open', open);
    onToggle(open);
    if (open) {
      returnFocusTo = focused;
      update();
      closeButton.focus();
    } else if (returnFocusTo?.isConnected) returnFocusTo.focus();
  }

  function update() {
    const payload = getPayload();
    if (payload) preview.textContent = JSON.stringify(payload, null, 2);
  }

  return { node, isOpen, toggle, update };
}

/** The copy button, and the text that tells screen readers it worked. */
function copyControls(getPayload: DrawerOptions['getPayload'], onError: DrawerOptions['onError']) {
  const status = el('span', 'sr-only');
  status.setAttribute('role', 'status');
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  // The icon turns into a tick for a moment, but only once the text is really on the clipboard.
  async function copy() {
    try {
      await copyJSON(getPayload());
    } catch (error) {
      onError(error);
      return;
    }
    copyButton.classList.add('is-copied');
    status.textContent = 'Copied';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copyButton.classList.remove('is-copied');
      status.textContent = '';
    }, COPIED_MS);
  }

  const copyButton = button('', copy, 'btn copy-btn');
  copyButton.setAttribute('aria-label', 'Copy JSON for agent');
  copyButton.innerHTML = COPY_ICON_AND_LABEL;
  return [copyButton, status];
}
