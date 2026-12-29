import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFrom, initialAnswer, openBlock, reviseAnswer } from '../../test/block-page.ts';
import { parsePatch } from './parse-patch.ts';
import schema, { type DiffAnswer, type DiffBlock } from './schema.ts';

const PATCH = `diff --git a/app.yaml b/app.yaml
index 1111111..2222222 100644
--- a/app.yaml
+++ b/app.yaml
@@ -5,3 +5,3 @@ server:
   host: local
-  port: 80
+  port: 8080

@@ -20,2 +20,3 @@ log:
   level: info
+  format: json
   path: app.log
diff --git a/new.txt b/new.txt
new file mode 100644
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+one
+two
\\ No newline at end of file
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
---- gone`;
const FROM_PATCH = `id: d\nprompt: Edits\ndefault: accept\n---\n${PATCH}`;

test('a patch becomes one edit per hunk, named by file and old line', () => {
  const { edits, patch } = blockFrom<DiffBlock>('diff', FROM_PATCH);
  assert.equal(patch, undefined);
  assert.deepEqual(
    edits.map(({ id, before, after }) => [id, before, after]),
    [
      ['app.yaml:6', '  host: local\n  port: 80\n', '  host: local\n  port: 8080\n'],
      ['app.yaml:21', '  level: info\n  path: app.log', '  level: info\n  format: json\n  path: app.log'],
      ['new.txt:1', '', 'one\ntwo'],
      ['old.txt:1', '--- gone', ''],
    ],
  );
});

test('a patch that would hide or garble a change is refused', () => {
  const file = '--- a/x\n+++ b/x\n';
  for (const [patch, message] of [
    ['', /no hunks/],
    [`${file}@@ -1,3 +1,3 @@\n a\n-b\n+c\n\`\`\``, /cut short.*four backticks/],
    [`${file}@@ -1,3 +1,3 @@\n a\n-b\n+c`, /cut short/],
    [`${file}@@ -1 +1 @@\n-a\n+b\n+c`, /after the lines/],
    ['diff --git a/x b/x\nold mode 100644\nnew mode 100755', /changes the mode/],
    ['diff --cc x\n@@@ -1,1 -1,1 +1,2 @@@', /merge with conflicts/],
    ['@@ -1 +1 @@\n-a\n+b', /No file is named/],
    [`${file}@@ @@\n-a\n+b`, /which lines/],
    [`${file}@@ -1 +1 @@\n-a\n+b\n@@ ... @@\n-c`, /which lines/],
    [`${file}@@ -1 +1 @@\n-a\nb`, /cut short by "b"/],
    [`${file}@@ -1 +1 @@\n a`, /changes nothing/],
    [
      `diff --git a/i.png b/i.png\nBinary files differ\ndiff --git a/x b/x\n${file}@@ -1 +1 @@\n-a`,
      /changes a binary file/,
    ],
    [
      'diff --git a/a.txt b/b.txt\nsimilarity index 100%\nrename from a.txt\nrename to b.txt',
      /renames or copies/,
    ],
  ] as const)
    assert.throws(() => parsePatch(patch), message, patch);
  assert.throws(
    () => blockFrom('diff', 'id: d\nprompt: P\n---\nnot a patch'),
    /Fix: Paste the output of git/,
  );
  assert.throws(() => blockFrom('diff', 'id: d\nprompt: P\nedits: []\n---\nx'), /not both/);
});

test('paths come out as they are on disk, and lines that look like headers stay lines', () => {
  const pathOf = (git: string, before: string, after: string) =>
    parsePatch(`${git}--- ${before}\n+++ ${after}\n@@ -1 +1 @@\n-a\n+b`)[0].file;
  const quoted = '"a/caf\\303\\251 \\"1\\".txt"';
  assert.equal(pathOf(`diff --git ${quoted} "b/x"\n`, quoted, quoted.replace('a/', 'b/')), 'café "1".txt');
  assert.equal(pathOf('diff --git i/b/x.txt w/b/x.txt\n', 'i/b/x.txt', 'w/b/x.txt'), 'b/x.txt');
  assert.equal(pathOf('diff --git b/x.txt b/x.txt\n', 'b/x.txt', 'b/x.txt'), 'b/x.txt');
  assert.equal(pathOf('diff --git a/my file b/my file\n', 'a/my file\t', 'b/my file\t'), 'my file');
  const [edit] = parsePatch('--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n--- old\n+++ new\n end');
  assert.deepEqual([edit.before, edit.after], ['-- old\nend', '++ new\nend']);
  // A blank line at the end is a change like any other.
  const [blank] = parsePatch('--- a/x\n+++ b/x\n@@ -1,2 +1 @@\n end\n-');
  assert.deepEqual([blank.before, blank.after], ['end\n', 'end']);
});

test('an edit in a patch keeps its answer when only its line changes', () => {
  const hunk = (line: number, text: string) => `@@ -${line} +${line} @@\n-${text}\n+${text}!\n`;
  const page = (...hunks: string[]) => `id: d\nprompt: P\n---\n--- a/x\n+++ b/x\n${hunks.join('')}`;
  const before = page(hunk(3, 'one'), hunk(25, 'two'));
  const answer = initialAnswer<DiffAnswer>('diff', before);
  Object.assign(answer.rows['x:25'].action, { value: 'reject', untouched: false });
  answer.rows['x:25'].note.value = 'Not before Friday';
  const { rows } = reviseAnswer('diff', before, page(hunk(26, 'two'), hunk(40, 'three')), answer);
  assert.deepEqual([rows['x:26'].action.value, rows['x:26'].note.value], ['reject', 'Not before Friday']);
  assert.equal(!!rows['x:26'].action.needs_review, false);
  assert.deepEqual([rows['x:40'].action.value, rows['x:40'].note.value], [null, '']);
});

test('edits written out need a difference and a known default', () => {
  const edit = (rest: string) => `id: d\nprompt: P\nedits: [{id: a, file: x, ${rest}}]`;
  assert.throws(() => blockFrom('diff', edit('before: a, after: a')), /changes nothing/);
  assert.throws(() => blockFrom('diff', edit('before: a, after: b, default: merge')), /Invalid default/);
  assert.equal(blockFrom<DiffBlock>('diff', edit('before: a')).edits[0].after, '');
});

test('a revision keeps the answer to an edit that only moved, and asks again about one that changed', () => {
  const edits = (port: number, line: number) =>
    `id: d\nprompt: P\nedits:
  - { id: a, file: x, line: 1, before: "p: 1", after: "p: ${port}" }
  - { id: b, file: x, line: ${line}, before: q, after: r }`;
  const answer = initialAnswer<DiffAnswer>('diff', edits(2, 9));
  for (const row of Object.values(answer.rows))
    Object.assign(row.action, { value: 'reject', untouched: false });
  answer.rows.a.note.value = 'Why?';
  const { rows } = reviseAnswer('diff', edits(2, 9), edits(3, 12), answer);
  assert.deepEqual([rows.a.action.value, !!rows.a.action.needs_review], ['reject', true]);
  assert.deepEqual([rows.b.action.value, !!rows.b.action.needs_review], ['reject', false]);
  assert.equal(rows.a.note.value, 'Why?');
  assert.throws(() => {
    rows.a.action.value = 'merge';
    schema.acceptAnswer(blockFrom<DiffBlock>('diff', edits(3, 12)), { type: 'diff', rows });
  }, /Invalid action/);
});

test('accepting, rejecting and commenting, by mouse and keys', { timeout: 60000 }, async (t) => {
  const { page, block, saved, submitted, errors } = await openBlock<DiffAnswer>(t, 'diff', FROM_PATCH);
  const edit = (id: string) => block.locator(`[data-row-id="${id}"]`);
  const actions = async () => Object.values((await saved()).rows).map((row) => row.action.value);
  // Lines are shown as they are, marks apart, and nothing stands for the missing side of a new file.
  assert.deepEqual(await edit('new.txt:1').locator('.diff-text').allTextContents(), ['one', 'two']);
  assert.equal(await edit('old.txt:1').locator('.diff-line').count(), 1);

  const boxes = () =>
    block.locator('.diff-edit').evaluateAll((nodes) =>
      nodes.map((node) => {
        const { top, height } = node.getBoundingClientRect();
        return [top, height];
      }),
    );
  const before = await boxes();
  await edit('app.yaml:6').focus();
  await page.keyboard.press('r');
  await page.keyboard.press('a');
  await page.keyboard.press('n');
  await page.keyboard.type('Really?');
  assert.deepEqual(await boxes(), before);
  // ⌘↵ in a comment finishes the comment; it doesn't submit.
  await page.keyboard.press('Meta+Enter');
  assert.equal(await edit('new.txt:1').evaluate((node) => node === document.activeElement), true);
  const { rows } = await saved();
  assert.deepEqual(
    [rows['app.yaml:6'].action.value, rows['app.yaml:21'].action.untouched],
    ['reject', false],
  );
  assert.equal(rows['new.txt:1'].note.value, 'Really?');

  await block.getByRole('button', { name: 'Reject all' }).click();
  assert.deepEqual(await actions(), ['reject', 'reject', 'reject', 'reject']);
  await block.getByRole('button', { name: 'Reset' }).click();
  assert.deepEqual(await actions(), ['accept', 'accept', 'accept', 'accept']);
  assert.equal((await saved()).rows['new.txt:1'].note.value, '');
  await edit('old.txt:1').getByRole('radio', { name: 'Reject' }).click();
  const answer = await submitted();
  assert.equal(answer.rows['old.txt:1'].action.source, 'user_override');
  assert.deepEqual(errors, []);
});
