import { createHash } from 'node:crypto';
import { load, JSON_SCHEMA } from './vendor/js-yaml.mjs';

// `galley:` was this project's earlier name; documents written with it still open.
const blockFence = /^(?:qsheet|galley):/;
const types = new Set(['triage', 'choice', 'draft', 'gallery', 'html']);
export const hash = (value) =>
  createHash('sha256')
    .update(typeof value === 'string' || ArrayBuffer.isView(value) ? value : canonical(value))
    .digest('hex');
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);
}
export function signature(value) {
  const clean = (v) =>
    Array.isArray(v)
      ? v.map(clean)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => !['default', 'rationale', 'sig', 'line', '_raw', '_bodyLine'].includes(k))
              .map(([k, x]) => [k, clean(x)]),
          )
        : v;
  return hash(clean(value));
}
export class DSLError extends Error {
  constructor(line, message, hint = 'Check the YAML field names and quote strings containing colons.') {
    super(`Line ${line}: ${message} Fix: ${hint}`);
    this.name = 'DSLError';
    this.line = line;
  }
}
function yaml(text, firstLine) {
  try {
    const value = load(text, { schema: JSON_SCHEMA });
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new DSLError(firstLine, 'Expected a YAML mapping.', 'Add id: and the required fields.');
    // JSON-clone also rejects cyclic aliases; no shared mutable YAML objects reach the UI.
    return JSON.parse(JSON.stringify(value));
  } catch (error) {
    if (error instanceof DSLError) throw error;
    throw new DSLError(firstLine + (error.mark?.line || 0), error.reason || error.message);
  }
}
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'top';
function validate(block, raw, firstLine) {
  const lineFor = (field, occurrence = 0) => {
    let found = 0;
    for (let i = 0; i < raw.length; i++)
      if (new RegExp(`(?:^|[ {,])${field}\\s*:`).test(raw[i]) && found++ === occurrence) return firstLine + i;
    return firstLine;
  };
  const fail = (field, message, hint) => {
    throw new DSLError(lineFor(field), message, hint);
  };
  const text = (obj, key, required = true) => {
    if (!obj || typeof obj !== 'object') fail(key, `Invalid ${key} entry.`, 'Use a YAML mapping.');
    if ((required || obj[key] !== undefined) && (typeof obj[key] !== 'string' || !obj[key].trim()))
      fail(key, `Missing or invalid ${key}.`, `Set ${key}: to a nonempty string.`);
  };
  const arr = (obj, key) => {
    if (!Array.isArray(obj[key]) || !obj[key].length)
      fail(key, `Missing or invalid ${key}.`, `Add a nonempty ${key}: list.`);
  };
  const unique = (items, key, name) => {
    const seen = new Set();
    items.forEach((item) => {
      text(item, key);
      if (seen.has(item[key])) {
        const matches = raw
          .map((s, i) => ({ s, i }))
          .filter(({ s }) =>
            new RegExp(
              `\\b${key}\\s*:\\s*["']?${item[key].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?(?:[, }]|$)`,
            ).test(s),
          );
        throw new DSLError(
          firstLine + (matches.at(-1)?.i || 0),
          `Duplicate ${name} ID "${item[key]}".`,
          'Give every ID a unique stable value.',
        );
      }
      seen.add(item[key]);
    });
  };
  const oneOf = (obj, key, values) => {
    if (obj[key] !== undefined && !values.includes(obj[key]))
      fail(key, `Invalid ${key}: ${obj[key]}.`, `Choose ${values.join(' or ')}.`);
  };
  const checkDefault = (obj, domain, multi) => {
    if (obj.default === undefined) return;
    const values = Array.isArray(obj.default) ? obj.default : [obj.default];
    if (
      (multi ? !Array.isArray(obj.default) : Array.isArray(obj.default)) ||
      values.some((v) => !domain.includes(v))
    )
      fail(
        'default',
        'Invalid default outside the option/action domain.',
        `Choose ${multi ? 'a list of ' : ''}allowed values: ${domain.join(', ')}.`,
      );
  };
  text(block, 'id');
  if (!/^[a-zA-Z0-9_.-]+$/.test(block.id))
    fail('id', 'Invalid id.', 'Use letters, digits, dots, underscores, or hyphens.');
  for (const [key, value] of Object.entries(block))
    if (
      (key.startsWith('allow_') || ['blind', 'required', 'copy_button', 'safeHtml'].includes(key)) &&
      typeof value !== 'boolean'
    )
      fail(key, `Invalid ${key}.`, `Set ${key}: true or false.`);
  if (block.type === 'triage') {
    arr(block, 'actions');
    arr(block, 'rows');
    block.actions = block.actions.map((a) => (typeof a === 'string' ? { value: a, label: a } : a));
    unique(block.actions, 'value', 'action');
    unique(block.rows, 'id', 'row');
    block.actions.forEach((a) => {
      text(a, 'label');
      oneOf(a, 'tone', ['positive', 'neutral', 'warn', 'danger']);
    });
    oneOf(block, 'selection', ['single', 'multi']);
    oneOf(block, 'layout', ['list', 'table', 'matrix']);
    if (block.columns !== undefined) {
      arr(block, 'columns');
      unique(block.columns, 'key', 'column');
      block.columns.forEach((c) => {
        text(c, 'label');
        oneOf(c, 'type', ['text', 'markdown', 'link', 'badge', 'number', 'code']);
      });
    }
    block.rows.forEach((row) => {
      if (!row.cells || typeof row.cells !== 'object' || Array.isArray(row.cells))
        fail('cells', 'Missing or invalid cells.', 'Add cells: { summary: "..." }.');
      checkDefault(
        row,
        block.actions.map((a) => a.value),
        block.selection === 'multi',
      );
      for (const key of ['group', 'detail', 'rationale'])
        if (row[key] !== undefined && typeof row[key] !== 'string')
          fail(key, `Invalid ${key} on row ${row.id}.`, `Set ${key} to a string.`);
      if (row.options !== undefined) {
        if (!row.options || typeof row.options !== 'object' || Array.isArray(row.options))
          fail(
            'options',
            `Invalid options on row ${row.id}.`,
            'Map action values to cell text, e.g. options: { apply: "Tue 8am" }.',
          );
        const unknown = Object.keys(row.options).filter((key) => !block.actions.some((a) => a.value === key));
        if (unknown.length)
          fail(
            'options',
            `Unknown action "${unknown[0]}" in options on row ${row.id}.`,
            `Use action values: ${block.actions.map((a) => a.value).join(', ')}.`,
          );
      }
      row.sig = signature({
        cells: row.cells,
        actions: block.actions,
        selection: block.selection,
        ...(row.options ? { options: row.options } : {}),
      });
    });
    block.allow_notes ??= true;
  } else if (block.type === 'choice') {
    text(block, 'prompt');
    arr(block, 'options');
    unique(block.options, 'value', 'option');
    block.options.forEach((o) => text(o, 'label'));
    oneOf(block, 'mode', ['single', 'multi']);
    oneOf(block, 'layout', ['list', 'chips']);
    checkDefault(
      block,
      block.options.map((o) => o.value).concat(block.allow_other ? ['other'] : []),
      block.mode === 'multi',
    );
    block.required ??= block.mode !== 'multi';
  } else if (block.type === 'draft') {
    text(block, 'label');
    if (block.default !== undefined && typeof block.default !== 'string')
      fail('default', 'Invalid draft default.', 'Use default: | followed by indented text.');
    oneOf(block, 'format', ['plain', 'markdown']);
    oneOf(block, 'preview', ['none', 'tabs', 'split']);
  } else if (block.type === 'gallery') {
    arr(block, 'variants');
    unique(block.variants, 'id', 'variant');
    block.variants.forEach((v) => text(v, 'label'));
    oneOf(block, 'mode', ['single', 'multi']);
    oneOf(block, 'density', ['compact', 'medium', 'large']);
    oneOf(block, 'default_axis', ['variants_as_columns', 'screens_as_columns']);
    if (block.rows !== undefined) {
      arr(block, 'rows');
      unique(block.rows, 'id', 'row');
      block.rows.forEach((r) => text(r, 'label'));
      block.variants.forEach((v) => {
        if (!v.images || typeof v.images !== 'object' || Array.isArray(v.images))
          fail('images', 'Missing or invalid images.', 'Add images: mapping screen IDs to paths.');
        for (const [key, value] of Object.entries(v.images)) {
          if (!block.rows.some((r) => r.id === key))
            fail('images', `Unknown screenshot row "${key}".`, 'Use an ID defined in rows.');
          if (typeof value !== 'string' || !value)
            fail('images', 'Invalid image path.', 'Use a nonempty string path.');
        }
      });
    } else block.variants.forEach((v) => text(v, 'src'));
    checkDefault(
      block,
      block.variants.map((v) => v.id),
      block.mode === 'multi',
    );
    block.allow_cell_notes ??= !!block.rows;
    block.allow_variant_notes ??= true;
    block.allow_overall_note ??= true;
  } else if (block.type === 'html') {
    if (block.body === undefined) block.body = typeof block.default === 'string' ? block.default : '';
    if (typeof block.body !== 'string')
      fail('body', 'Invalid HTML body.', 'Put raw HTML below a --- separator.');
    if (block.height !== undefined && (!Number.isFinite(block.height) || block.height < 1))
      fail('height', 'Invalid iframe height.', 'Use a positive number.');
  }
  block.sig = signature(block);
}

export function parseDocument(markdown) {
  if (typeof markdown !== 'string') throw new TypeError('Markdown must be a string');
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let i = 0,
    frontmatter = {},
    segments = [],
    blocks = [],
    prose = [],
    heading = [],
    counts = {},
    pendingAnchor;
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end < 0) throw new DSLError(1, 'Unclosed frontmatter.', 'Add a closing --- line.');
    frontmatter = yaml(lines.slice(1, end).join('\n'), 2);
    i = end + 1;
    if (frontmatter.mode && !['interactive', 'report'].includes(frontmatter.mode))
      throw new DSLError(2, 'Invalid mode.', 'Choose interactive or report.');
  }
  const addProse = (raw, start, kind) => {
    if (!raw.trim()) return;
    const custom = raw.match(/<!--\s*anchor:\s*([\w./-]+)\s*-->/);
    if (custom) {
      pendingAnchor = custom[1];
      raw = raw.replace(custom[0], '').trim();
      if (!raw) return;
    }
    const h = raw.match(/^(#{1,6})\s+(.+)/);
    if (h) {
      heading = heading.slice(0, h[1].length - 1);
      heading[h[1].length - 1] = slug(h[2]);
    }
    const path = heading.filter(Boolean).join('/') || 'top';
    const key = `${path}/${kind}`;
    const n = (counts[key] = (counts[key] || 0) + 1);
    const block_id = pendingAnchor || `${path}/${kind}${kind === 'p' ? '' : '-'}${n}`;
    pendingAnchor = undefined;
    const segment = {
      type: 'prose',
      markdown: raw,
      block_id,
      heading_path: heading.filter(Boolean),
      kind,
      line: start + 1,
      sig: hash(raw),
    };
    segments.push(segment);
    prose.push(segment);
  };
  while (i < lines.length) {
    if (!lines[i].trim()) {
      i++;
      continue;
    }
    const fence = lines[i].match(/^ {0,3}(`{3,}|~{3,})([^\s]*)\s*$/);
    if (fence) {
      const start = i++,
        marker = fence[1],
        lang = fence[2];
      while (i < lines.length && !new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[i]))
        i++;
      if (i === lines.length && blockFence.test(lang))
        throw new DSLError(
          start + 1,
          'Unclosed qsheet fence.',
          'Close it with at least as many matching backticks.',
        );
      const raw = lines.slice(start + 1, i);
      if (blockFence.test(lang)) {
        const type = lang.replace(blockFence, '');
        if (!types.has(type))
          throw new DSLError(
            start + 1,
            `Unknown qsheet block "${type}".`,
            'Use triage, choice, draft, gallery, or html.',
          );
        const separator = ['draft', 'html'].includes(type) ? raw.indexOf('---') : -1;
        const block = {
          ...yaml((separator >= 0 ? raw.slice(0, separator) : raw).join('\n'), start + 2),
          type,
          line: start + 1,
        };
        if (separator >= 0) {
          const body = raw.slice(separator + 1).join('\n');
          if (type === 'draft') block.default = body;
          else block.body = body;
        }
        validate(block, raw, start + 2);
        if (blocks.some((b) => b.id === block.id))
          throw new DSLError(
            start + 2,
            `Duplicate block ID "${block.id}".`,
            'Give every block a unique stable id.',
          );
        blocks.push(block);
        segments.push({ type: 'block', id: block.id });
      } else {
        if (lang.startsWith('canvas:'))
          throw new DSLError(
            start + 1,
            'Unsupported canvas namespace.',
            'Rename the fence to qsheet:<type>.',
          );
        addProse(lines.slice(start, Math.min(i + 1, lines.length)).join('\n'), start, lang || 'code');
      }
      i++;
      continue;
    }
    const start = i,
      kind = /^#{1,6} /.test(lines[i])
        ? 'heading'
        : /^>\s*\[!/.test(lines[i])
          ? 'callout'
          : /^[-*+] |^\d+\. /.test(lines[i])
            ? 'li'
            : 'p';
    i++;
    if (kind !== 'heading')
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^ {0,3}(`{3,}|~{3,})/.test(lines[i]) &&
        !/^#{1,6} /.test(lines[i])
      )
        i++;
    addProse(lines.slice(start, i).join('\n'), start, kind);
  }
  return { frontmatter, blocks, segments, prose };
}
