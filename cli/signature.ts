// Signatures say whether a question changed between revisions. Revisions store them, so the same question must
// keep producing the same signature: don't change what goes in or how it is written out.
import { createHash } from 'node:crypto';

// Left out at every depth: what the agent suggests or explains can change without changing the question.
const UNSIGNED_KEYS = new Set(['default', 'rationale', 'sig', 'line', '_raw', '_bodyLine']);

// Mappings whose keys are names the author made up, so a cell called `line` counts like any other.
const AUTHOR_NAMED = new Set(['cells', 'options', 'images', 'meta']);

const isRaw = (value: unknown): value is string | NodeJS.ArrayBufferView =>
  typeof value === 'string' || ArrayBuffer.isView(value);

export function hash(value: unknown): string {
  return createHash('sha256')
    .update(isRaw(value) ? value : canonical(value))
    .digest('hex');
}

/** JSON with keys sorted and runs of whitespace collapsed, so reformatting the YAML changes nothing. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key]));
    return '{' + entries.join(',') + '}';
  }
  return JSON.stringify(typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);
}

function signedContent(value: unknown, { keepAllKeys = false } = {}): unknown {
  if (Array.isArray(value)) return value.map((item) => signedContent(item));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => keepAllKeys || !UNSIGNED_KEYS.has(key))
      .map(([key, item]) => [key, signedContent(item, { keepAllKeys: AUTHOR_NAMED.has(key) })]),
  );
}

export const signature = (value: unknown): string => hash(signedContent(value));
