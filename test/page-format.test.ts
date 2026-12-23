import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Block } from '../core/types.ts';
import type { DraftBlock } from '../blocks/draft/schema.ts';
import type { GalleryBlock } from '../blocks/gallery/schema.ts';
import type { HtmlBlock } from '../blocks/html/schema.ts';
import type { TriageBlock } from '../blocks/triage/schema.ts';
import type { DSLError } from '../cli/dsl-parser.ts';
import { parseDocument, signature } from '../cli/dsl-parser.ts';

function fence(type: string, body: string, length = 3) {
  const marker = '`'.repeat(length);
  return `${marker}qsheet:${type}\n${body}\n${marker}`;
}

/** The block's own type is the caller's to name; the page says which it is. */
const parseBlock = <B extends Block = Block>(type: string, body: string, length?: number) =>
  parseDocument(fence(type, body, length)).blocks[0] as B;

const choice = `id: release
prompt: Ship now?
options:
  - {value: yes, label: Ship}
  - {value: no, label: Hold}
default: yes`;

test('YAML 1.2 scalars, frontmatter, quoted colons and block scalars retain fidelity', () => {
  const page = parseDocument(
    '---\ntitle: "Ship: today"\nmode: report\n---\n# Plan\n\n' + fence('choice', choice),
  );
  assert.equal(page.frontmatter.title, 'Ship: today');
  assert.equal(page.blocks[0].default, 'yes');
  assert.equal(page.prose[0].block_id, 'plan/heading-1');
  const draft = parseBlock<DraftBlock>('draft', 'id: reply\nlabel: Reply\ndefault: |\n  first\n  second');
  assert.equal(draft.default, 'first\nsecond\n');
});

test('YAML syntax errors report exact file line and fix hint', () => {
  const markdown = '# Title\n\n' + fence('choice', 'id: x\nprompt: invalid: colon\noptions: []');
  assert.throws(
    () => parseDocument(markdown),
    (error: DSLError) => error.line === 5 && /Fix:/.test(error.message),
  );
});

test('raw draft and HTML bodies accept inner triple fences with four-backtick outer fence', () => {
  const draft = parseBlock<DraftBlock>(
    'draft',
    'id: reply\nlabel: Reply\n---\nhello\n```js\nconst x = 1\n```',
    4,
  );
  assert.equal(draft.default, 'hello\n```js\nconst x = 1\n```');
  const html = parseBlock<HtmlBlock>(
    'html',
    'id: widget\ndefault: {a: 1}\n---\n<script>window.x = 1</script>',
  );
  assert.deepEqual(html.default, { a: 1 });
  assert.match(html.body!, /<script>/);
});

test('1D and 2D galleries have distinct schema and note defaults', () => {
  const grid = parseBlock<GalleryBlock>('gallery', 'id: icons\nvariants:\n  - {id: a, label: A, src: a.png}');
  assert.equal(grid.allow_cell_notes, false);
  const matrix = parseBlock<GalleryBlock>(
    'gallery',
    `id: screens
rows:
  - {id: home, label: Home}
variants:
  - {id: a, label: A, images: {home: a.png}}`,
  );
  assert.equal(matrix.allow_cell_notes, true);

  const matrixWithoutImages =
    'id: x\nrows: [{id: home, label: Home}]\nvariants: [{id: a, label: A, src: a.png}]';
  assert.throws(() => parseBlock('gallery', matrixWithoutImages), /images/);
  const gridWithoutSrc = 'id: x\nvariants: [{id: a, label: A, images: {home: a.png}}]';
  assert.throws(() => parseBlock('gallery', gridWithoutSrc), /src/);
});

test('duplicate IDs reject at publish', () => {
  const twoBlocks = fence('choice', choice) + '\n' + fence('choice', choice);
  assert.throws(() => parseDocument(twoBlocks), /Duplicate block/);

  const twoRows = `id: x
actions: [run]
rows:
  - {id: a, cells: {summary: A}}
  - {id: a, cells: {summary: B}}`;
  assert.throws(
    () => parseBlock('triage', twoRows),
    (error: DSLError) => /Duplicate row/.test(error.message) && error.line === 6,
  );

  const twoVariants = 'id: x\nvariants: [{id: a, label: A, src: a.png}, {id: a, label: B, src: b.png}]';
  assert.throws(() => parseBlock('gallery', twoVariants), /Duplicate variant/);
});

test('missing required fields reject at publish', () => {
  for (const [type, body, field] of [
    ['choice', 'id: x\nprompt: Go?', 'options'],
    ['triage', 'id: x', 'actions'],
    ['triage', 'id: x\nactions: [run]', 'rows'],
    ['gallery', 'id: x', 'variants'],
    ['draft', 'label: Reply', 'id'],
  ])
    assert.throws(() => parseBlock(type, body), new RegExp(field));
});

test('invalid defaults and enum values reject with actionable domains', () => {
  const invalid: [string, string, RegExp][] = [
    ['choice', choice.replace('default: yes', 'default: later'), /allowed values: yes, no/],
    ['choice', choice.replace('default: yes', 'mode: multi\ndefault: yes'), /Invalid default/],
    ['choice', choice + '\nmode: many', /Choose single or multi/],
    [
      'triage',
      'id: x\nactions: [run]\nrows: [{id: a, cells: {summary: A}, default: stop}]',
      /Invalid default/,
    ],
    ['gallery', 'id: x\ndefault: b\nvariants: [{id: a, label: A, src: a.png}]', /Invalid default/],
  ];
  for (const [type, body, message] of invalid) assert.throws(() => parseBlock(type, body), message);
});

test('single namespace, unknown types and unterminated fences reject', () => {
  assert.throws(() => parseDocument('```canvas:choice\nid: x\n```'), /Rename the fence/);
  assert.throws(() => parseDocument('```qsheet:unknown\nid: x\n```'), /Unknown qsheet/);
  assert.throws(() => parseDocument('````qsheet:draft\nid: x\nlabel: X\n```'), /Unclosed/);
});

test('signatures normalize ordering and spacing while excluding suggestions', () => {
  assert.equal(
    signature({ prompt: 'Ship   now', options: [{ value: 'a', label: 'A' }], default: 'a', rationale: 'a' }),
    signature({ rationale: 'b', options: [{ label: 'A', value: 'a' }], prompt: 'Ship now', default: 'b' }),
  );
  assert.notEqual(signature({ prompt: 'A' }), signature({ prompt: 'B' }));
});

test('signatures are the ones earlier versions stored', () => {
  // Existing revisions hold these. If this fails, every answer would be flagged for review after an upgrade.
  assert.equal(
    parseBlock('choice', choice).sig,
    '3f928672df73ad5d6187b53dad3e87443660435e03b842d78423baba495d04ec',
  );
  const queue = parseBlock<TriageBlock>(
    'triage',
    'id: q\nactions: [run]\nrows: [{id: a, cells: {summary: A}}]',
  );
  assert.equal(queue.sig, 'c0b19f81919eb1fe445d1fdafefa65afb73de2d8f491ac1e646ea5b1a6cf4bb7');
  assert.equal(queue.rows[0].sig, 'f9cbb5f46fda6bc84708faf351daf4035e9ff5628d004e50c32d837f64f8e307');
});

test('anchors are deterministic, heading-aware and may be pinned', () => {
  const markdown =
    '# Plan\n\nHello\n\n<!-- anchor: freeze -->\n\nFreeze now\n\n```mermaid\ngraph LR; A-->B\n```';
  const { prose } = parseDocument(markdown);
  assert.deepEqual(prose, parseDocument(markdown).prose);
  assert.equal(prose[2].block_id, 'freeze');
  assert.equal(prose[3].block_id, 'plan/mermaid-1');
});

const parseTriage = (rest: string) =>
  parseBlock<TriageBlock>('triage', 'id: t\nactions: [early, late]\n' + rest);

test('triage layouts, row groups, detail lines and per-action matrix options validate', () => {
  const { layout, actions, rows } = parseTriage(`layout: matrix
rows:
  - {id: a, group: Work, detail: "See **this**", cells: {task: One}, options: {early: "Tue 8am"}, default: early}
  - {id: b, cells: {task: Two}}`);
  assert.equal(layout, 'matrix');
  assert.equal(rows[0].group, 'Work');
  assert.deepEqual(rows[0].options, { early: 'Tue 8am' });
  // Rows without options keep the signature they had before options existed, so answers carry forward.
  const signatureWithoutOptions = (task: string) =>
    signature({ cells: { task }, actions, selection: undefined });
  assert.equal(rows[1].sig, signatureWithoutOptions('Two'));
  assert.notEqual(rows[0].sig, signatureWithoutOptions('One'));
});

test('names the author made up are signed even when they match a field left out of signatures', () => {
  for (const name of ['line', 'default', 'rationale', 'sig']) {
    const queue = (text: string) => parseTriage(`rows: [{id: a, cells: {task: One, ${name}: ${text}}}]`);
    assert.notEqual(queue('Before').rows[0].sig, queue('After').rows[0].sig, name);
    assert.notEqual(queue('Before').sig, queue('After').sig, name);
  }
  const withOption = (text: string) =>
    parseBlock<TriageBlock>(
      'triage',
      `id: t\nactions: [default]\nrows: [{id: a, cells: {task: One}, options: {default: ${text}}}]`,
    ).rows[0].sig;
  assert.notEqual(withOption('Before'), withOption('After'));
  const withScreen = (src: string) =>
    parseBlock<GalleryBlock>(
      'gallery',
      `id: g\nrows: [{id: default, label: Home}]\nvariants: [{id: a, label: A, images: {default: ${src}}}]`,
    ).sig;
  assert.notEqual(withScreen('a.png'), withScreen('b.png'));
});

test('triage rejects unknown layouts, unknown actions in options, and groups that are not text', () => {
  const rejected: [string, RegExp][] = [
    ['layout: grid\nrows:\n  - {id: a, cells: {task: One}}', /Invalid layout/],
    ['rows:\n  - {id: a, cells: {task: One}, options: {later: "x"}}', /Unknown action "later"/],
    ['rows:\n  - {id: a, cells: {task: One}, group: [x]}', /Invalid group/],
  ];
  for (const [rest, message] of rejected) assert.throws(() => parseTriage(rest), message);
});

test('a fence may have any info string, and only a matching bare fence closes it', () => {
  const question = '\n\n' + fence('choice', choice);
  const fences: [string, string][] = [
    ['```js title="a.js"\nlet a;\n```', 'js'],
    ['``` js\nlet a;\n```', 'js'],
    ['~~~ python `x`\na = 1\n~~~~', 'python'],
    ['````\n```\n```js\n````', 'code'],
    ['```sh\n~~~\n``` not the end\n```  ', 'sh'],
    ['  ```mermaid wide\ngraph TD\n  ```', 'mermaid'],
  ];
  for (const [code, kind] of fences) {
    const { prose, blocks } = parseDocument(code + question);
    assert.deepEqual(
      prose.map((segment) => [segment.kind, segment.markdown]),
      [[kind, code]],
    );
    assert.equal(blocks.length, 1, code);
  }
  // Backticks later on the line make it inline code, not a fence.
  const inline = parseDocument('Before\n```x``` after' + question);
  assert.equal(inline.prose.length, 1);
  assert.equal(inline.blocks.length, 1);
  assert.equal(parseDocument(fence('choice', choice).replace('choice', 'choice later')).blocks.length, 1);
});

test('fences written under the earlier galley: name parse the same', () => {
  const page = '# Plan\n\n' + fence('choice', choice) + '\n';
  const { blocks } = parseDocument(page);
  assert.equal(blocks.length, 1);
  assert.deepEqual(parseDocument(page.replace('qsheet:', 'galley:')).blocks, blocks);
});

test('every page shown in the README, the agent skill and docs/ is valid', () => {
  const root = new URL('../', import.meta.url);
  const docs = fs.readdirSync(new URL('docs/', root)).filter((name) => name.endsWith('.md'));
  const pages = ['README.md', 'skills/qsheet/SKILL.md', ...docs.map((name) => 'docs/' + name)].flatMap(
    (file) => {
      const text = fs.readFileSync(new URL(file, root), 'utf8');
      return [...text.matchAll(/^````markdown\n([\s\S]*?)^````$/gm)].map((match) => match[1]);
    },
  );
  assert.ok(pages.length >= 12);
  for (const page of pages) assert.ok(parseDocument(page).blocks.length > 0);
});
