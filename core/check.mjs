// Validation helpers for block schemas. Every problem is reported on the line the author has to change.

/** An authoring mistake, with the line it is on and how to fix it. The CLI prints the message as is. */
export class DSLError extends Error {
  constructor(line, message, hint = 'Check the YAML field names and quote strings containing colons.') {
    super(`Line ${line}: ${message} Fix: ${hint}`);
    this.name = 'DSLError';
    this.line = line;
  }
}

const isMapping = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The helpers for one block. `lines` is its source and `firstLine` the document line that starts on. */
export function createCheck(lines, firstLine) {
  // The parsed YAML carries no positions, so find the line by looking for the field's name.
  function lineOf(field) {
    const pattern = new RegExp(`(?:^|[ {,])${field}\\s*:`);
    return (
      firstLine +
      Math.max(
        0,
        lines.findIndex((line) => pattern.test(line)),
      )
    );
  }

  function lineOfLastId(key, id) {
    const pattern = new RegExp(`\\b${key}\\s*:\\s*["']?${escapeRegExp(id)}["']?(?:[, }]|$)`);
    return (
      firstLine +
      Math.max(
        0,
        lines.findLastIndex((line) => pattern.test(line)),
      )
    );
  }

  /** Stop with an error on the first line that mentions `field`. */
  function fail(field, message, hint) {
    throw new DSLError(lineOf(field), message, hint);
  }

  /** `object[key]` must be a nonempty string. */
  function text(object, key) {
    if (!object || typeof object !== 'object') fail(key, `Invalid ${key} entry.`, 'Use a YAML mapping.');
    if (typeof object[key] !== 'string' || !object[key].trim())
      fail(key, `Missing or invalid ${key}.`, `Set ${key}: to a nonempty string.`);
  }

  /** `object[key]` must be a nonempty list. */
  function list(object, key) {
    if (!Array.isArray(object[key]) || !object[key].length)
      fail(key, `Missing or invalid ${key}.`, `Add a nonempty ${key}: list.`);
  }

  /** `object[key]` must be a YAML mapping. */
  function mapping(object, key, message, hint) {
    if (!isMapping(object[key])) fail(key, message, hint);
  }

  /** Every item needs a nonempty `key` that no other item has. `name` is what to call an item in the error. */
  function uniqueIds(items, key, name) {
    const seen = new Set();
    for (const item of items) {
      text(item, key);
      const id = item[key];
      if (seen.has(id))
        throw new DSLError(
          lineOfLastId(key, id),
          `Duplicate ${name} ID "${id}".`,
          'Give every ID a unique stable value.',
        );
      seen.add(id);
    }
  }

  /** `object[key]` is optional, but must be one of `values` when it is there. */
  function oneOf(object, key, values) {
    if (object[key] !== undefined && !values.includes(object[key]))
      fail(key, `Invalid ${key}: ${object[key]}.`, `Choose ${values.join(' or ')}.`);
  }

  /** The suggestion in `object.default` must be an allowed value, or a list of them when `multi`. */
  function defaultWithin(object, allowed, multi) {
    if (object.default === undefined) return;
    const isList = Array.isArray(object.default);
    const values = isList ? object.default : [object.default];
    if (isList === multi && values.every((value) => allowed.includes(value))) return;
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
export function checkCommonFields(block, check) {
  check.text(block, 'id');
  if (!/^[a-zA-Z0-9_.-]+$/.test(block.id))
    check.fail('id', 'Invalid id.', 'Use letters, digits, dots, underscores, or hyphens.');
  for (const [key, value] of Object.entries(block)) {
    const isFlag = key.startsWith('allow_') || FLAGS.includes(key);
    if (isFlag && typeof value !== 'boolean')
      check.fail(key, `Invalid ${key}.`, `Set ${key}: true or false.`);
  }
}
