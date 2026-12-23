// Turns a canvas's Markdown into `{ frontmatter, blocks, segments, prose }`. `segments` is the page in order:
// prose as written, and `{ type: 'block', id }` where a question goes.
import { load, JSON_SCHEMA } from './vendor/js-yaml.mjs';
import { hash, signature } from './signature.ts';
import { schemas } from '../blocks/schemas.ts';
import { DSLError, checkCommonFields, createCheck } from '../core/check.ts';
import { messageOf } from '../core/errors.ts';
import type { Block, CanvasDocument, Frontmatter, ProseSegment, Segment } from '../core/types.ts';

export { DSLError, signature };

// `galley:` was this project's earlier name; documents written with it still open.
const BLOCK_FENCE = /^(?:qsheet|galley):/;
// As in CommonMark: anything may follow the fence, except that backticks after backticks make it inline code.
const OPENING_FENCE = /^ {0,3}(?:(`{3,})([^`]*)|(~{3,})(.*))$/;
const HEADING = /^#{1,6} /;

function parseYAML(text: string, firstLine: number): Record<string, unknown> {
  try {
    const value = load(text, { schema: JSON_SCHEMA });
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new DSLError(firstLine, 'Expected a YAML mapping.', 'Add id: and the required fields.');
    // JSON-clone also rejects cyclic aliases; no shared mutable YAML objects reach the UI.
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof DSLError) throw error;
    // js-yaml's own errors say where they are and why.
    const { mark, reason } = error as { mark?: { line?: number }; reason?: string };
    throw new DSLError(firstLine + (mark?.line || 0), reason || messageOf(error));
  }
}

/** Returns the frontmatter and the index of the first line after it. */
function parseFrontmatter(lines: string[]): { frontmatter: Frontmatter; next: number } {
  if (lines[0] !== '---') return { frontmatter: {}, next: 0 };
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new DSLError(1, 'Unclosed frontmatter.', 'Add a closing --- line.');
  const frontmatter = parseYAML(lines.slice(1, end).join('\n'), 2) as Frontmatter;
  if (frontmatter.mode && !['interactive', 'report'].includes(frontmatter.mode))
    throw new DSLError(2, 'Invalid mode.', 'Choose interactive or report.');
  return { frontmatter, next: end + 1 };
}

function schemaFor(type: string, line: number) {
  if (Object.hasOwn(schemas, type)) return schemas[type];
  const types = Object.keys(schemas);
  const last = types.pop();
  throw new DSLError(line, `Unknown qsheet block "${type}".`, `Use ${types.join(', ')}, or ${last}.`);
}

/** `lines` is what's between the fences and `fenceLine` the number of the opening one. */
function parseBlock(type: string, lines: string[], fenceLine: number): Block {
  const schema = schemaFor(type, fenceLine);
  const firstLine = fenceLine + 1;
  const separator = schema.rawBody ? lines.indexOf('---') : -1;
  const yamlLines = separator < 0 ? lines : lines.slice(0, separator);
  // The author's fields, which `checkCommonFields` and `validate` check just below.
  const block = { ...parseYAML(yamlLines.join('\n'), firstLine), type, line: fenceLine } as Block &
    Record<string, unknown>;
  if (schema.rawBody && separator >= 0) block[schema.rawBody] = lines.slice(separator + 1).join('\n');

  const check = createCheck(lines, firstLine);
  checkCommonFields(block, check);
  schema.validate(block, check);
  for (const { part, content } of schema.signedParts(block)) part.sig = signature(content);
  block.sig = signature(block);
  return block;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'top';

/** Builds prose segments, giving each a `block_id` that annotations can hold on to across revisions. */
function createProseReader() {
  const counts: Record<string, number> = {};
  let headings: string[] = [];
  let pinnedId: string | undefined;

  return function readProse(markdown: string, line: number, kind: string): ProseSegment | null {
    const anchor = markdown.match(/<!--\s*anchor:\s*([\w./-]+)\s*-->/);
    if (anchor) {
      pinnedId = anchor[1];
      markdown = markdown.replace(anchor[0], '').trim();
    }
    // An anchor on its own names the segment after it.
    if (!markdown.trim()) return null;

    const heading = markdown.match(/^(#{1,6})\s+(.+)/);
    if (heading) {
      const depth = heading[1].length - 1;
      headings = headings.slice(0, depth);
      headings[depth] = slug(heading[2]);
    }
    const headingPath = headings.filter(Boolean);
    const place = `${headingPath.join('/') || 'top'}/${kind}`;
    counts[place] = (counts[place] || 0) + 1;
    const blockId = pinnedId || `${place}${kind === 'p' ? '' : '-'}${counts[place]}`;
    pinnedId = undefined;
    return {
      type: 'prose',
      markdown,
      block_id: blockId,
      heading_path: headingPath,
      kind,
      line,
      sig: hash(markdown),
    };
  };
}

/** A line that opens a fence, as its marker and language (the first word after it), or null. */
function openingFence(line: string): { marker: string; language: string } | null {
  const match = line.match(OPENING_FENCE);
  if (!match) return null;
  const [, backticks, afterBackticks, tildes, afterTildes] = match;
  const [language] = (afterBackticks ?? afterTildes).trim().split(/\s/);
  return { marker: backticks ?? tildes, language };
}

function proseKind(line: string): string {
  if (HEADING.test(line)) return 'heading';
  if (/^>\s*\[!/.test(line)) return 'callout';
  if (/^[-*+] |^\d+\. /.test(line)) return 'li';
  return 'p';
}

/** The index after a run of prose starting at `start`: a heading is one line, the rest go on to a blank line. */
function endOfProse(lines: string[], start: number): number {
  let end = start + 1;
  if (HEADING.test(lines[start])) return end;
  const isProse = (line: string) => line.trim() && !openingFence(line) && !HEADING.test(line);
  while (end < lines.length && isProse(lines[end])) end++;
  return end;
}

/** The index of the line closing a fence, or `lines.length` if nothing does. */
function endOfFence(lines: string[], start: number, marker: string): number {
  const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
  const offset = lines.slice(start + 1).findIndex((line) => closing.test(line));
  return offset < 0 ? lines.length : start + 1 + offset;
}

export function parseDocument(markdown: string): CanvasDocument {
  if (typeof markdown !== 'string') throw new TypeError('Markdown must be a string');
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const { frontmatter, next } = parseFrontmatter(lines);
  const segments: Segment[] = [];
  const blocks: Block[] = [];
  const readProse = createProseReader();

  function addProse(start: number, end: number, kind: string) {
    const segment = readProse(lines.slice(start, end).join('\n'), start + 1, kind);
    if (segment) segments.push(segment);
  }

  function addBlock(type: string, start: number, end: number) {
    const block = parseBlock(type, lines.slice(start + 1, end), start + 1);
    if (blocks.some((other) => other.id === block.id))
      throw new DSLError(
        start + 2,
        `Duplicate block ID "${block.id}".`,
        'Give every block a unique stable id.',
      );
    blocks.push(block);
    segments.push({ type: 'block', id: block.id });
  }

  /** Read the fenced section starting at `start` and return the index after it. */
  function addFence(start: number, { marker, language }: { marker: string; language: string }): number {
    const end = endOfFence(lines, start, marker);
    if (BLOCK_FENCE.test(language)) {
      if (end === lines.length)
        throw new DSLError(
          start + 1,
          'Unclosed qsheet fence.',
          'Close it with at least as many matching backticks.',
        );
      addBlock(language.replace(BLOCK_FENCE, ''), start, end);
      return end + 1;
    }
    if (language.startsWith('canvas:'))
      throw new DSLError(start + 1, 'Unsupported canvas namespace.', 'Rename the fence to qsheet:<type>.');
    addProse(start, end + 1, language || 'code');
    return end + 1;
  }

  let index = next;
  while (index < lines.length) {
    if (!lines[index].trim()) {
      index++;
      continue;
    }
    const fence = openingFence(lines[index]);
    if (fence) {
      index = addFence(index, fence);
      continue;
    }
    const end = endOfProse(lines, index);
    addProse(index, end, proseKind(lines[index]));
    index = end;
  }
  return {
    frontmatter,
    blocks,
    segments,
    prose: segments.filter((segment): segment is ProseSegment => segment.type === 'prose'),
  };
}
