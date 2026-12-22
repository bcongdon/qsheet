import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDocument, signature } from '../cli/dsl-parser.mjs';
const fence = (type, body, n = 3) => '`'.repeat(n) + 'qsheet:' + type + '\n' + body + '\n' + '`'.repeat(n);
const choice =
  'id: release\nprompt: Ship now?\noptions:\n  - {value: yes, label: Ship}\n  - {value: no, label: Hold}\ndefault: yes';
test('YAML 1.2 scalars, frontmatter, quoted colons and block scalars retain fidelity', () => {
  const doc = parseDocument(
    '---\ntitle: "Ship: today"\nmode: report\n---\n# Plan\n\n' + fence('choice', choice),
  );
  assert.equal(doc.frontmatter.title, 'Ship: today');
  assert.equal(doc.blocks[0].default, 'yes');
  assert.equal(doc.prose[0].block_id, 'plan/heading-1');
  const draft = parseDocument(fence('draft', 'id: reply\nlabel: Reply\ndefault: |\n  first\n  second'))
    .blocks[0];
  assert.equal(draft.default, 'first\nsecond\n');
});
test('YAML syntax errors report exact file line and fix hint', () => {
  assert.throws(
    () => parseDocument('# Title\n\n' + fence('choice', 'id: x\nprompt: invalid: colon\noptions: []')),
    (e) => e.line === 5 && /Fix:/.test(e.message),
  );
});
test('raw draft and HTML bodies accept inner triple fences with four-backtick outer fence', () => {
  const draft = parseDocument(
    fence('draft', 'id: reply\nlabel: Reply\n---\nhello\n```js\nconst x = 1\n```', 4),
  ).blocks[0];
  assert.equal(draft.default, 'hello\n```js\nconst x = 1\n```');
  const html = parseDocument(fence('html', 'id: widget\ndefault: {a: 1}\n---\n<script>window.x = 1</script>'))
    .blocks[0];
  assert.deepEqual(html.default, { a: 1 });
  assert.match(html.body, /<script>/);
});
test('1D and 2D galleries have distinct schema and note defaults', () => {
  const grid = parseDocument(fence('gallery', 'id: icons\nvariants:\n  - {id: a, label: A, src: a.png}'))
    .blocks[0];
  assert.equal(grid.allow_cell_notes, false);
  const matrix = parseDocument(
    fence(
      'gallery',
      'id: screens\nrows:\n  - {id: home, label: Home}\nvariants:\n  - {id: a, label: A, images: {home: a.png}}',
    ),
  ).blocks[0];
  assert.equal(matrix.allow_cell_notes, true);
  assert.throws(
    () =>
      parseDocument(
        fence('gallery', 'id: x\nrows: [{id: home, label: Home}]\nvariants: [{id: a, label: A, src: a.png}]'),
      ),
    /images/,
  );
  assert.throws(
    () => parseDocument(fence('gallery', 'id: x\nvariants: [{id: a, label: A, images: {home: a.png}}]')),
    /src/,
  );
});
test('duplicates and missing required fields reject at publish', () => {
  assert.throws(
    () => parseDocument(fence('choice', choice) + '\n' + fence('choice', choice)),
    /Duplicate block/,
  );
  assert.throws(
    () =>
      parseDocument(
        fence(
          'triage',
          'id: x\nactions: [run]\nrows:\n  - {id: a, cells: {summary: A}}\n  - {id: a, cells: {summary: B}}',
        ),
      ),
    (e) => /Duplicate row/.test(e.message) && e.line === 6,
  );
  assert.throws(
    () =>
      parseDocument(
        fence('gallery', 'id: x\nvariants: [{id: a, label: A, src: a.png}, {id: a, label: B, src: b.png}]'),
      ),
    /Duplicate variant/,
  );
  for (const [type, body, field] of [
    ['choice', 'id: x\nprompt: Go?', 'options'],
    ['triage', 'id: x', 'actions'],
    ['triage', 'id: x\nactions: [run]', 'rows'],
    ['gallery', 'id: x', 'variants'],
    ['draft', 'label: Reply', 'id'],
  ])
    assert.throws(() => parseDocument(fence(type, body)), new RegExp(field));
});
test('invalid defaults and enum values reject with actionable domains', () => {
  assert.throws(
    () => parseDocument(fence('choice', choice.replace('default: yes', 'default: later'))),
    /allowed values: yes, no/,
  );
  assert.throws(
    () =>
      parseDocument(
        fence('triage', 'id: x\nactions: [run]\nrows: [{id: a, cells: {summary: A}, default: stop}]'),
      ),
    /Invalid default/,
  );
  assert.throws(
    () => parseDocument(fence('gallery', 'id: x\ndefault: b\nvariants: [{id: a, label: A, src: a.png}]')),
    /Invalid default/,
  );
  assert.throws(() => parseDocument(fence('choice', choice + '\nmode: many')), /Choose single or multi/);
  assert.throws(
    () => parseDocument(fence('choice', choice.replace('default: yes', 'mode: multi\ndefault: yes'))),
    /Invalid default/,
  );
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
test('anchors are deterministic, heading-aware and may be pinned', () => {
  const md = '# Plan\n\nHello\n\n<!-- anchor: freeze -->\n\nFreeze now\n\n```mermaid\ngraph LR; A-->B\n```';
  const a = parseDocument(md),
    b = parseDocument(md);
  assert.deepEqual(a.prose, b.prose);
  assert.equal(a.prose[2].block_id, 'freeze');
  assert.equal(a.prose[3].block_id, 'plan/mermaid-1');
});
test('triage layouts, row groups, detail lines and per-action matrix options validate', () => {
  const triage = (extra) => fence('triage', 'id: t\nactions: [early, late]\n' + extra);
  const ok = parseDocument(
    triage(
      'layout: matrix\nrows:\n  - {id: a, group: Work, detail: "See **this**", cells: {task: One}, options: {early: "Tue 8am"}, default: early}\n  - {id: b, cells: {task: Two}}',
    ),
  ).blocks[0];
  assert.equal(ok.layout, 'matrix');
  assert.equal(ok.rows[0].group, 'Work');
  assert.deepEqual(ok.rows[0].options, { early: 'Tue 8am' });
  // Rows without options keep the signature they had before options existed, so answers carry forward.
  assert.equal(
    ok.rows[1].sig,
    signature({ cells: { task: 'Two' }, actions: ok.actions, selection: undefined }),
  );
  assert.notEqual(
    ok.rows[0].sig,
    signature({ cells: { task: 'One' }, actions: ok.actions, selection: undefined }),
  );
  assert.throws(
    () => parseDocument(triage('layout: grid\nrows:\n  - {id: a, cells: {task: One}}')),
    /Invalid layout/,
  );
  assert.throws(
    () => parseDocument(triage('rows:\n  - {id: a, cells: {task: One}, options: {later: "x"}}')),
    /Unknown action "later"/,
  );
  assert.throws(
    () => parseDocument(triage('rows:\n  - {id: a, cells: {task: One}, group: [x]}')),
    /Invalid group/,
  );
});
test('fences written under the earlier galley: name parse the same', () => {
  const doc = (ns) =>
    '# Plan\n\n```' +
    ns +
    ':choice\nid: when\nprompt: Ship when?\noptions:\n  - { value: now, label: Now }\n  - { value: later, label: Later }\n```\n';
  assert.deepEqual(parseDocument(doc('galley')).blocks, parseDocument(doc('qsheet')).blocks);
  assert.equal(parseDocument(doc('qsheet')).blocks.length, 1);
});

test('every page shown in the README and the agent skill is valid', () => {
  let pages = 0;
  for (const file of ['README.md', 'skills/qsheet/SKILL.md'])
    for (const [, page] of fs
      .readFileSync(new URL('../' + file, import.meta.url), 'utf8')
      .matchAll(/^````markdown\n([\s\S]*?)^````$/gm)) {
      pages++;
      assert.ok(parseDocument(page).blocks.length > 0);
    }
  assert.ok(pages >= 5);
});
