// Validation helpers for block schemas. Every problem is reported on the line the author has to change.

/** An authoring mistake, with the line it is on and how to fix it. The CLI prints the message as is. */
export class DSLError extends Error {
  line: number;

  constructor(
    line: number,
    message: string,
    hint = 'Check the YAML field names and quote strings containing colons.',
  ) {
    super(`Line ${line}: ${message} Fix: ${hint}`);
    this.name = 'DSLError';
    this.line = line;
  }
}

const isMapping = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const valueOf = (object: object, key: string): unknown => (object as Record<string, unknown>)[key];

/** What a block's `validate` reports problems with. Each stops with an error on the line that needs fixing. */
export interface Check {
  /** Stop with an error on the first line that mentions `field`. */
  fail(field: string, message: string, hint?: string): never;
  /** `object[key]` must be a nonempty string. */
  text(object: object, key: string): void;
  /** `object[key]` must be a nonempty list. */
  list(object: object, key: string): void;
  /** `object[key]` must be a YAML mapping. */
  mapping(object: object, key: string, message: string, hint: string): void;
  /** Every item needs a nonempty `key` that no other item has. `name` is what to call an item in the error. */
  uniqueIds(items: object[], key: string, name: string): void;
  /** `object[key]` is optional, but must be one of `values` when it is there. */
  oneOf(object: object, key: string, values: string[]): void;
  /** The suggestion in `object.default` must be an allowed value, or a list of them when `multi`. */
  defaultWithin(object: { default?: unknown }, allowed: string[], multi: boolean): void;
}

/** The helpers for one block. `lines` is its source and `firstLine` the document line that starts on. */
export function createCheck(lines: string[], firstLine: number): Check {
  // The parsed YAML carries no positions, so find the line by looking for the field's name.
  function lineOf(field: string) {
    const pattern = new RegExp(`(?:^|[ {,])${field}\\s*:`);
    return (
      firstLine +
      Math.max(
        0,
        lines.findIndex((line) => pattern.test(line)),
      )
    );
  }

  function lineOfLastId(key: string, id: string) {
    const pattern = new RegExp(`\\b${key}\\s*:\\s*["']?${escapeRegExp(id)}["']?(?:[, }]|$)`);
    return (
      firstLine +
      Math.max(
        0,
        lines.findLastIndex((line) => pattern.test(line)),
      )
    );
  }

  function fail(field: string, message: string, hint?: string): never {
    throw new DSLError(lineOf(field), message, hint);
  }

  function text(object: object, key: string) {
    if (!object || typeof object !== 'object') fail(key, `Invalid ${key} entry.`, 'Use a YAML mapping.');
    const value = valueOf(object, key);
    if (typeof value !== 'string' || !value.trim())
      fail(key, `Missing or invalid ${key}.`, `Set ${key}: to a nonempty string.`);
  }

  function list(object: object, key: string) {
    const value = valueOf(object, key);
    if (!Array.isArray(value) || !value.length)
      fail(key, `Missing or invalid ${key}.`, `Add a nonempty ${key}: list.`);
  }

  function mapping(object: object, key: string, message: string, hint: string) {
    if (!isMapping(valueOf(object, key))) fail(key, message, hint);
  }

  function uniqueIds(items: object[], key: string, name: string) {
    const seen = new Set<string>();
    for (const item of items) {
      text(item, key);
      const id = valueOf(item, key) as string;
      if (seen.has(id))
        throw new DSLError(
          lineOfLastId(key, id),
          `Duplicate ${name} ID "${id}".`,
          'Give every ID a unique stable value.',
        );
      seen.add(id);
    }
  }

  function oneOf(object: object, key: string, values: string[]) {
    const value = valueOf(object, key);
    if (value !== undefined && !values.includes(value as string))
      fail(key, `Invalid ${key}: ${value}.`, `Choose ${values.join(' or ')}.`);
  }

  function defaultWithin(object: { default?: unknown }, allowed: string[], multi: boolean) {
    const suggestion = object.default;
    if (suggestion === undefined) return;
    const isList = Array.isArray(suggestion);
    const values: unknown[] = isList ? suggestion : [suggestion];
    if (isList === multi && values.every((value) => allowed.includes(value as string))) return;
    fail(
      'default',
      'Invalid default outside the option/action domain.',
      `Choose ${multi ? 'a list of ' : ''}allowed values: ${allowed.join(', ')}.`,
    );
  }

  return { fail, text, list, mapping, uniqueIds, oneOf, defaultWithin };
}

const FLAGS = ['blind', 'required', 'copy_button', 'safeHtml'];

/** The rules every block follows, whatever its type. */
export function checkCommonFields(block: { id: string }, check: Check) {
  check.text(block, 'id');
  if (!/^[a-zA-Z0-9_.-]+$/.test(block.id))
    check.fail('id', 'Invalid id.', 'Use letters, digits, dots, underscores, or hyphens.');
  for (const [key, value] of Object.entries(block)) {
    const isFlag = key.startsWith('allow_') || FLAGS.includes(key);
    if (isFlag && typeof value !== 'boolean')
      check.fail(key, `Invalid ${key}.`, `Set ${key}: true or false.`);
  }
}
