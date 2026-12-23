import { normalizeAccent } from '../../core/accent.ts';
import { el } from './dom.ts';

/** Token names to CSS colors. */
export type AccentTokens = Record<string, string>;

interface Shift {
  toward: string;
  against: string;
  ratio: number;
}

// One chosen color becomes every accent token in both themes. Its hue is kept; its lightness moves only as far
// as it must for button labels and links to stay readable. Values are plain hex because Mermaid reads them.

const BLACK = '#000000';
const WHITE = '#ffffff';
const DARK_SHEET = '#181b22'; // --sheet in the dark theme

/** `{ light, dark }` for the accent, or null for the default accent. */
export function accentTokens(value: unknown) {
  const color = normalizeAccent(value);
  return color ? themesOf(color) : null;
}

/** The same for a color already known to be six-digit hex. */
export function themesOf(color: string) {
  const light = shiftUntilReadable(color, { toward: BLACK, against: WHITE, ratio: 4.9 });
  const dark = shiftUntilReadable(color, { toward: WHITE, against: DARK_SHEET, ratio: 6 });
  return {
    light: tokens({
      solid: light,
      hover: mix(light, BLACK, 0.16),
      text: light,
      onSolid: WHITE,
      sheet: WHITE,
      softAmount: 0.1,
      ringOpacity: 0.3,
    }),
    dark: tokens({
      solid: dark,
      hover: mix(dark, WHITE, 0.2),
      text: shiftUntilReadable(dark, { toward: WHITE, against: DARK_SHEET, ratio: 7.5 }),
      onSolid: '#0b0f14',
      sheet: DARK_SHEET,
      softAmount: 0.14,
      ringOpacity: 0.34,
    }),
  };
}

/** Overrides the accent tokens from tokens.css, or restores them when `value` is the default. */
export function applyAccent(value: unknown) {
  document.querySelector('#accentTokens')?.remove();
  const themes = accentTokens(value);
  if (!themes) return;
  const css = `:root{${declarations(themes.light)}}[data-theme="dark"]{${declarations(themes.dark)}}`;
  const style = el('style', '', css);
  style.id = 'accentTokens';
  document.head.append(style);
}

/** The WCAG contrast ratio between two hex colors. */
export function contrast(a: string, b: string) {
  const [darker, lighter] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (lighter + 0.05) / (darker + 0.05);
}

function tokens({
  solid,
  hover,
  text,
  onSolid,
  sheet,
  softAmount,
  ringOpacity,
}: {
  solid: string;
  hover: string;
  text: string;
  onSolid: string;
  sheet: string;
  softAmount: number;
  ringOpacity: number;
}): AccentTokens {
  return {
    accent: solid,
    'accent-hover': hover,
    'accent-text': text,
    'accent-ink-on': onSolid,
    'accent-soft': mix(sheet, solid, softAmount),
    'accent-border': mix(sheet, solid, 0.42),
    'focus-ring': `rgba(${channels(solid).join(', ')}, ${ringOpacity})`,
  };
}

function declarations(set: AccentTokens) {
  return Object.entries(set)
    .map(([name, value]) => `--${name}:${value}`)
    .join(';');
}

/** Moves `color` toward black or white in small steps until it reaches the contrast ratio. */
function shiftUntilReadable(color: string, { toward, against, ratio }: Shift) {
  const steps = 50;
  for (let step = 0; step <= steps; step++) {
    const shifted = mix(color, toward, step / steps);
    if (contrast(shifted, against) >= ratio) return shifted;
  }
  return toward;
}

function mix(from: string, to: string, amount: number) {
  const target = channels(to);
  const mixed = channels(from).map((channel, i) => channel + (target[i] - channel) * amount);
  return `#${mixed.map(hexPair).join('')}`;
}

function channels(hex: string) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
}

function hexPair(channel: number) {
  return Math.round(Math.max(0, Math.min(255, channel)))
    .toString(16)
    .padStart(2, '0');
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
