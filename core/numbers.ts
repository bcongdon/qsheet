// Commas count only where they group thousands, so a decimal comma isn't read as a number a hundred times too big.
const NUMBER = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?$/;

/** The number a person typed, or null if it doesn't read as one, or has more digits than a number can hold. */
export function readNumber(text: string): number | null {
  const trimmed = text.trim();
  const digits = trimmed.replace(/\D/g, '').replace(/^0+/, '');
  if (!NUMBER.test(trimmed) || !/\d/.test(trimmed) || digits.length > 15) return null;
  return Number(trimmed.replaceAll(',', ''));
}
