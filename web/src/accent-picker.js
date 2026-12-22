import { normalizeAccent } from '../../core/accent.mjs';
import { accentTokens, applyAccent } from './accent.js';
import { button, el } from './dom.js';

// The default accent's colors in tokens.css: null means "use those".
const DEFAULT_LIGHT = '#37706a';
const DEFAULT_DARK = '#79b5aa';
const PRESETS = [
  ['Teal', null],
  ['Blue', '#2563eb'],
  ['Indigo', '#4f46e5'],
  ['Purple', '#8b3fc7'],
  ['Pink', '#be2f6e'],
  ['Red', '#c2362b'],
  ['Orange', '#b4530a'],
  ['Green', '#2f7d32'],
  ['Graphite', '#4b5563'],
];
const DRAG_PAUSE_MS = 250;

/**
 * A button showing the current accent, opening a small panel of presets and a custom color. `save` persists the
 * choice; `onApply` runs once a choice settles, for anything that can't follow the CSS tokens by itself.
 */
export function mountAccentPicker(initial, { save, onApply }) {
  let current = normalizeAccent(initial);
  let saved = current;
  let timer;

  const swatches = el('div', 'accent-swatches');
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Preset colors');
  swatches.append(...PRESETS.map(([name, value]) => swatch(name, value, () => choose(value))));

  const custom = el('input', 'accent-custom');
  custom.type = 'color';
  // Dragging in the system color picker fires continuously; the page follows it and the save waits for a pause.
  custom.addEventListener('input', () => choose(custom.value, DRAG_PAUSE_MS));
  const customRow = el('label', 'accent-custom-row');
  customRow.append(custom, el('span', '', 'Custom color'));

  const status = el('p', 'accent-status');
  status.setAttribute('role', 'status');
  status.hidden = true;

  function show(accent) {
    current = accent;
    applyAccent(accent);
    markCurrent();
  }

  function markCurrent() {
    for (const node of swatches.children)
      node.setAttribute('aria-pressed', String((node.dataset.accent || null) === current));
    custom.value = current || DEFAULT_LIGHT;
  }

  function choose(value, delay = 0) {
    show(normalizeAccent(value));
    status.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(saveCurrent, delay);
  }

  async function saveCurrent() {
    const sent = current;
    onApply();
    try {
      await save(sent);
      saved = sent;
    } catch (error) {
      // A newer choice is already on its way; leave it alone.
      if (sent !== current) return;
      show(saved);
      onApply();
      status.textContent = `Couldn't save: ${error.message}`;
      status.hidden = false;
    }
  }

  const panel = el('div', 'accent-panel');
  panel.id = 'accentPanel';
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Accent color');
  panel.append(swatches, customRow, status);

  const picker = el('div', 'accent-picker');
  picker.append(panelToggle(panel.id), panel);
  markCurrent();
  return picker;
}

function panelToggle(panelId) {
  // The browser opens the panel, through popovertarget.
  const toggle = button('', () => {}, 'icon-btn accent-toggle');
  toggle.setAttribute('popovertarget', panelId);
  toggle.setAttribute('aria-label', 'Accent color');
  toggle.title = 'Accent color';
  toggle.append(el('span', 'accent-dot'));
  return toggle;
}

function swatch(name, value, onChoose) {
  const node = button('', onChoose, 'accent-swatch');
  const themes = accentTokens(value || DEFAULT_LIGHT);
  node.style.setProperty('--swatch-light', themes.light.accent);
  node.style.setProperty('--swatch-dark', value ? themes.dark.accent : DEFAULT_DARK);
  node.dataset.accent = value || '';
  node.title = value ? name : `${name} (default)`;
  node.setAttribute('aria-label', node.title);
  return node;
}
