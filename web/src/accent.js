import { normalizeAccent } from '../../core/accent.mjs';
import { el, button } from './dom.js';
// One chosen colour becomes every accent token in both themes. Its hue is kept; its lightness moves only as far
// as it must for button labels and links to stay readable. Values are plain hex because Mermaid reads them.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) =>
  '#' +
  rgb
    .map((c) =>
      Math.round(Math.max(0, Math.min(255, c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mix = (from, to, amount) => {
  const a = channels(from),
    b = channels(to);
  return toHex(a.map((c, i) => c + (b[i] - c) * amount));
};
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) =>
    (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const until = (color, toward, against, ratio) => {
  for (let step = 0; step <= 50; step++) {
    const next = mix(color, toward, step / 50);
    if (contrast(next, against) >= ratio) return next;
  }
  return toward;
};
const alpha = (hex, a) => `rgba(${channels(hex).join(', ')}, ${a})`;
function tokens({ solid, hover, text, on, sheet, soft, border, ring }) {
  return {
    accent: solid,
    teal: solid,
    'accent-hover': hover,
    'accent-text': text,
    'accent-ink-on': on,
    'accent-soft': mix(sheet, solid, soft),
    'accent-border': mix(sheet, solid, border),
    'dot-pending': text,
    'focus-ring': alpha(solid, ring),
  };
}
export function accentTokens(value) {
  const color = normalizeAccent(value);
  if (!color) return null;
  const light = until(color, '#000000', '#ffffff', 4.9),
    sheet = '#161a20',
    dark = until(color, '#ffffff', sheet, 6);
  return {
    light: tokens({
      solid: light,
      hover: mix(light, '#000000', 0.16),
      text: light,
      on: '#ffffff',
      sheet: '#ffffff',
      soft: 0.1,
      border: 0.42,
      ring: 0.3,
    }),
    dark: tokens({
      solid: dark,
      hover: mix(dark, '#ffffff', 0.2),
      text: until(dark, '#ffffff', sheet, 7.5),
      on: '#0b0f14',
      sheet,
      soft: 0.14,
      border: 0.42,
      ring: 0.34,
    }),
  };
}
export function applyAccent(value) {
  document.querySelector('#accentTokens')?.remove();
  const sets = accentTokens(value);
  if (!sets) return;
  const css = (set) =>
      Object.entries(set)
        .map(([name, v]) => `--${name}:${v}`)
        .join(';'),
    style = el('style', '', `:root{${css(sets.light)}}[data-theme="dark"]{${css(sets.dark)}}`);
  style.id = 'accentTokens';
  document.head.append(style);
}
const DEFAULT = '#0f766e';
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
/** A button showing the current accent, opening a small panel of presets and a custom colour. `save` persists the choice. */
export function mountAccentPicker(initial, { save, onApply }) {
  let current = normalizeAccent(initial),
    saved = current,
    timer;
  const wrap = el('div', 'accent-picker'),
    toggle = button('', () => {}, 'icon-btn accent-toggle'),
    panel = el('div', 'accent-panel'),
    status = el('p', 'accent-status');
  toggle.setAttribute('aria-label', 'Accent color');
  toggle.title = 'Accent color';
  toggle.append(el('span', 'accent-dot'));
  panel.id = 'accentPanel';
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Accent color');
  toggle.setAttribute('popovertarget', panel.id);
  const swatches = el('div', 'accent-swatches');
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Preset colors');
  const custom = el('input', 'accent-custom');
  custom.type = 'color';
  const label = el('label', 'accent-custom-row');
  label.append(custom, el('span', '', 'Custom color'));
  status.setAttribute('role', 'status');
  status.hidden = true;
  const sync = () => {
    for (const b of swatches.children)
      b.setAttribute('aria-pressed', String((b.dataset.accent || null) === current));
    custom.value = current || DEFAULT;
  };
  const choose = (value, wait = 0) => {
    current = normalizeAccent(value);
    applyAccent(current);
    sync();
    status.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const sent = current;
      onApply();
      try {
        await save(sent);
        saved = sent;
      } catch (error) {
        if (sent !== current) return;
        current = saved;
        applyAccent(current);
        sync();
        onApply();
        status.textContent = `Couldn't save: ${error.message}`;
        status.hidden = false;
      }
    }, wait);
  };
  for (const [name, value] of PRESETS) {
    const b = button('', () => choose(value), 'accent-swatch'),
      sets = accentTokens(value || DEFAULT);
    b.style.setProperty('--swatch-light', sets.light.accent);
    b.style.setProperty('--swatch-dark', value ? sets.dark.accent : '#14b8a6');
    b.dataset.accent = value || '';
    b.title = value ? name : `${name} (default)`;
    b.setAttribute('aria-label', b.title);
    swatches.append(b);
  }
  // Dragging in the system colour picker fires continuously; the page follows it and the save waits for a pause.
  custom.addEventListener('input', () => choose(custom.value, 250));
  panel.append(swatches, label, status);
  wrap.append(toggle, panel);
  sync();
  return wrap;
}
