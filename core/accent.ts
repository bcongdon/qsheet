/** Accent colours are stored as six-digit hex. Anything else (including a hand-edited config) reads as unset. */
export function normalizeAccent(value: unknown): string | null {
  const hex = String(value ?? '')
    .trim()
    .toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-f]{3}$/.test(hex)) return '#' + [...hex.slice(1)].map((c) => c + c).join('');
  return null;
}
