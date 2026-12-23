import type { Boot, CanvasMeta } from '../../core/types.ts';
import { mountAccentPicker } from './accent-picker.ts';
import { button, el, withKeys } from './dom.ts';
import { redrawDiagrams } from './mermaid.ts';
import { toggleTheme } from './theme.ts';
import type { Wire } from './types.ts';

const SIDEBAR_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="M6 2.75v10.5"/></svg>';
const THEME_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="5.75" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 2.25a5.75 5.75 0 0 0 0 11.5z" fill="currentColor"/></svg>';

interface TopBarOptions {
  boot: Boot;
  wire: Wire;
  onToggleSidebar(): void;
  onTogglePayload(): void;
}

export function mountTopBar({ boot, wire, onToggleSidebar, onTogglePayload }: TopBarOptions) {
  const left = el('div', 'topbar-left');
  left.append(sidebarToggle(onToggleSidebar), breadcrumb(boot.meta));

  const right = el('div', 'topbar-right');
  if (boot.meta) right.append(revisionSelect(boot.meta, boot, wire));
  if (boot.document) right.append(payloadToggle(onTogglePayload));
  // Older daemons don't send an accent and can't save one, so the picker only appears when it can work.
  if (boot.mode !== 'static' && boot.accent !== undefined) right.append(accentPicker(boot, wire));
  right.append(themeToggle());

  const bar = el('header', 'topbar');
  bar.append(left, right);
  return bar;
}

/** The only sidebar toggle, drawn as a conventional sidebar icon; [ is its shortcut. */
function sidebarToggle(onToggle: () => void) {
  const toggle = button('', onToggle, 'rail-toggle-btn');
  toggle.id = 'railToggleBtn';
  toggle.setAttribute('aria-label', 'Toggle sidebar');
  toggle.title = 'Toggle sidebar  [';
  toggle.innerHTML = SIDEBAR_ICON;
  return toggle;
}

/** Project / title. The sidebar is the way back to the Inbox. */
function breadcrumb(meta: CanvasMeta | undefined) {
  const node = el('div', 'breadcrumb');
  if (!meta) return node;
  if (meta.session) node.append(el('span', '', meta.session), el('span', 'breadcrumb-sep', '/'));
  node.append(el('span', 'breadcrumb-current', meta.title));
  return node;
}

function revisionSelect(meta: CanvasMeta, boot: Boot, wire: Wire) {
  const { currentRev, id } = meta;
  const select = el('select', 'select-quiet');
  select.setAttribute('aria-label', 'Revision');
  for (let rev = currentRev; rev >= 1; rev--) {
    const option = el('option', '', `v${rev}${rev === currentRev ? ' · current' : ''}`);
    option.value = String(rev);
    option.selected = rev === (boot.rev || currentRev);
    select.append(option);
  }
  select.onchange = () => {
    location.href = `${wire.href(id)}?rev=${select.value}`;
  };
  if (boot.mode === 'static') select.disabled = true;
  return select;
}

function payloadToggle(onToggle: () => void) {
  const toggle = withKeys(button('Payload', onToggle), 'P');
  toggle.id = 'topbarPayloadBtn';
  return toggle;
}

function accentPicker(boot: Boot, wire: Wire) {
  return mountAccentPicker(boot.accent, {
    save: (value) => wire.saveAccent(value),
    onApply: () => redrawDiagrams(document),
  });
}

function themeToggle() {
  const toggle = button('', toggleTheme, 'icon-btn theme-toggle');
  toggle.id = 'topbarThemeToggleBtn';
  toggle.title = 'Toggle color theme';
  toggle.setAttribute('aria-label', 'Toggle color theme');
  toggle.innerHTML = THEME_ICON;
  return toggle;
}
