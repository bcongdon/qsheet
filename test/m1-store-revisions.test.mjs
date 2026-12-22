import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, initialBlocks, jailedPath, myersDiff } from '../cli/store.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-store-'));
const choice = (
  def = 'yes',
  prompt = 'Ship?',
  options = '[{value: yes, label: Ship}, {value: no, label: Hold}]',
) =>
  `# Release\n\nThe release plan.\n\n\`\`\`qsheet:choice\nid: release\nprompt: ${prompt}\noptions: ${options}\ndefault: ${def}\n\`\`\``;
const field = (value = 'no') => ({ value, ai_default: 'yes', source: 'user_override', untouched: false });
test('Inbox summaries describe the current task and respect authored copy', () => {
  const store = new Store(tmp());
  const { meta } = store.create(choice());
  assert.equal(meta.summary, 'Ship?');
  assert.equal(store.update(meta.id, choice('yes', 'Release today?')).meta.summary, 'Release today?');
  const authored = '---\nsummary: Check the launch date\n---\n' + choice();
  assert.equal(store.update(meta.id, authored).meta.summary, 'Check the launch date');
  assert.equal(store.update(meta.id, choice()).meta.summary, 'Check the launch date');
  assert.equal(store.update(meta.id, choice(), { summary: '' }).meta.summary, 'Ship?');
  assert.equal(store.create(authored).meta.summary, 'Check the launch date');
  assert.equal(store.create('# Background').meta.summary, '');
  const queue =
    '```qsheet:triage\nid: queue\ntitle: Review changes\nactions: [run]\nrows: [{id: a, cells: {summary: A}}]\n```';
  assert.equal(store.create(queue + '\n\n' + choice()).meta.summary, 'Review changes');
});

test('atomic CRUD, listing, immutable submission, archive and invalid IDs', () => {
  const store = new Store(tmp()),
    a = store.create(choice(), { session: 'one' }),
    id = a.meta.id;
  assert.match(id, /^g_[a-z2-7]{16}$/);
  assert.equal(store.list({ status: 'pending', session: 'one' }).length, 1);
  const blocks = initialBlocks(a.document);
  blocks.release = { ...blocks.release, ...field() };
  store.saveDraft(id, { rev: 1, blocks });
  const saved = store.submit(id, { blocks, duration_ms: 123 });
  assert.equal(saved.submission.schema_version, '1.0');
  assert.equal(saved.submission.summary_stats.user_overrides, 1);
  assert.equal(store.get(id).draft, null);
  assert.equal(store.get(id).submission.duration_ms, 123);
  assert.ok(fs.existsSync(saved.path));
  assert.equal(store.submissions(id).length, 1);
  assert.equal(store.archive(id).status, 'archived');
  assert.equal(store.list({ status: 'pending' }).length, 0);
  assert.equal(
    fs.readdirSync(store.dir(id)).some((n) => n.includes('.tmp.')),
    false,
  );
  assert.throws(() => store.get('../escape'), /Invalid canvas ID/);
});
test('same signature preserves override and marks carried revision despite changed suggestion', () => {
  const store = new Store(tmp()),
    a = store.create(choice()),
    id = a.meta.id;
  store.saveDraft(id, {
    blocks: { release: { type: 'choice', ...field() } },
    annotations: [],
    general_note: 'Remember this',
  });
  const b = store.update(id, choice('no'));
  assert.equal(b.draft.blocks.release.value, 'no');
  assert.equal(b.draft.blocks.release.source, 'ai_default');
  assert.equal(b.draft.blocks.release.carried_from_revision, 1);
  assert.equal(b.draft.general_note, 'Remember this');
  assert.equal(store.get(id, { rev: 1 }).markdown, choice());
  assert.equal(store.get(id, { rev: 1 }).readonly, true);
});
test('untouched defaults adopt new suggestion', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  store.saveDraft(a.meta.id, { blocks: initialBlocks(a.document) });
  const b = store.update(a.meta.id, choice('no'));
  assert.equal(b.draft.blocks.release.value, 'no');
  assert.equal(b.draft.blocks.release.untouched, true);
  assert.equal(b.draft.blocks.release.carried_from_revision, undefined);
});
test('changed signatures retain valid prior values for review and clear invalid ones', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  store.saveDraft(a.meta.id, { blocks: { release: { type: 'choice', ...field() } } });
  const b = store.update(a.meta.id, choice('yes', 'Ship this week?'));
  assert.equal(b.draft.blocks.release.value, 'no');
  assert.equal(b.draft.blocks.release.needs_review, true);
  const c = store.update(a.meta.id, choice('yes', 'Ship this week?', '[{value: yes, label: Ship}]'));
  assert.equal(c.draft.blocks.release.value, null);
  assert.equal(c.draft.blocks.release.needs_review, true);
});
test('new IDs initialize and removed IDs remain only in historical revisions', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  const b = store.update(a.meta.id, choice().replace('id: release', 'id: next'));
  assert.deepEqual(Object.keys(b.draft.blocks), ['next']);
  assert.equal(store.get(a.meta.id, { rev: 1 }).document.blocks[0].id, 'release');
});
test('triage row signatures preserve independent notes, invalidate only changed row', () => {
  const md =
    '```qsheet:triage\nid: queue\nactions: [run, skip]\nrows:\n  - {id: a, cells: {summary: A}, default: run}\n  - {id: b, cells: {summary: B}, default: run}\n```';
  const store = new Store(tmp()),
    a = store.create(md),
    blocks = initialBlocks(a.document);
  blocks.queue.rows.a.action = {
    value: 'skip',
    source: 'user_override',
    untouched: false,
    ai_default: 'run',
  };
  blocks.queue.rows.a.note = { value: 'Keep this', source: 'user_input', untouched: false };
  store.saveDraft(a.meta.id, { blocks });
  const b = store.update(a.meta.id, md.replace('summary: B', 'summary: Updated B'));
  assert.equal(b.draft.blocks.queue.rows.a.action.carried_from_revision, 1);
  assert.equal(b.draft.blocks.queue.rows.a.action.needs_review, undefined);
  assert.equal(b.draft.blocks.queue.rows.a.note.value, 'Keep this');
  assert.equal(b.draft.blocks.queue.rows.b.action.needs_review, true);
});
test('prose annotations re-anchor by quote and flag edited text', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  const p = a.document.prose.find((p) => p.kind === 'p');
  store.saveDraft(a.meta.id, {
    blocks: initialBlocks(a.document),
    annotations: [
      {
        id: 'n1',
        block_id: p.block_id,
        quote: 'release plan',
        comment: 'Confirm',
        heading_path: p.heading_path,
      },
    ],
  });
  const b = store.update(a.meta.id, choice().replace('The release plan.', 'The release plan is final.'));
  assert.equal(b.draft.annotations[0].needs_review, true);
  assert.equal(b.draft.annotations[0].edited_in_revision, 2);
  assert.equal(b.draft.annotations[0].block_id, p.block_id);
});
test('local prose and gallery assets auto-copy with deterministic collision-safe names', () => {
  const source = tmp();
  fs.mkdirSync(path.join(source, 'shots'));
  fs.writeFileSync(path.join(source, 'shots', 'a.svg'), '<svg>A</svg>');
  fs.writeFileSync(path.join(source, 'a.svg'), '<svg>B</svg>');
  const md =
    '# Images\n\n![a](shots/a.svg)\n\n```qsheet:gallery\nid: pictures\nvariants: [{id: a, label: A, src: a.svg}]\n```';
  const store = new Store(tmp()),
    a = store.create(md, { sourcePath: path.join(source, 'review.md') });
  const assets = fs.readdirSync(path.join(store.dir(a.meta.id), 'assets'));
  assert.equal(assets.length, 2);
  assert.notEqual(assets[0], assets[1]);
  assert.match(a.document.prose[1].markdown, new RegExp(`/c/${a.meta.id}/assets/`));
  assert.match(a.document.blocks[0].variants[0].src, /\/assets\//);
  fs.unlinkSync(path.join(source, 'shots/a.svg'));
  assert.doesNotThrow(() => store.get(a.meta.id));
  assert.throws(
    () => store.create(md, { sourcePath: path.join(source, 'review.md') }),
    /Missing local image/,
  );
});
test('asset opt-out enforces realpath jail for traversal, symlinks and null bytes', () => {
  const source = tmp(),
    outside = tmp();
  fs.writeFileSync(path.join(source, 'a.svg'), '<svg/>');
  fs.writeFileSync(path.join(outside, 'b.svg'), '<svg/>');
  fs.symlinkSync(path.join(outside, 'b.svg'), path.join(source, 'escape.svg'));
  assert.throws(
    () => jailedPath(source, '../escape'),
    (e) => e.statusCode === 403,
  );
  assert.throws(
    () => jailedPath(source, 'a%00.svg'),
    (e) => e.statusCode === 403,
  );
  assert.throws(
    () => jailedPath(source, 'escape.svg'),
    (e) => e.statusCode === 403,
  );
  const store = new Store(tmp()),
    a = store.create('![a](a.svg)', { assetRoot: source, copyAssets: false });
  assert.match(a.document.prose[0].markdown, /\/files\/a.svg/);
  assert.equal(fs.existsSync(path.join(store.dir(a.meta.id), 'assets')), false);
  assert.throws(
    () => store.create('![a](escape.svg)', { assetRoot: source, copyAssets: false }),
    (e) => e.statusCode === 403,
  );
});
test('remote and data images are not copied or fetched', () => {
  const store = new Store(tmp()),
    md = '![a](https://example.invalid/a.png)\n\n![b](data:image/png;base64,AA==)',
    a = store.create(md);
  assert.equal(a.markdown, md);
  assert.equal(fs.existsSync(path.join(store.dir(a.meta.id), 'assets')), false);
});
test('failed publish or stale browser write never changes accepted revision', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  assert.throws(
    () => store.update(a.meta.id, choice() + '\n\n![missing](missing.png)'),
    /Missing local image/,
  );
  assert.equal(store.get(a.meta.id).meta.currentRev, 1);
  store.update(a.meta.id, choice('no'));
  assert.throws(
    () => store.saveDraft(a.meta.id, { rev: 1, blocks: {} }),
    (e) => e.statusCode === 409,
  );
  assert.throws(
    () => store.submit(a.meta.id, { revision: 1, blocks: {} }),
    (e) => e.statusCode === 409,
  );
});
test('submission rejects invalid domains, unknown blocks and oversized HTML', () => {
  const store = new Store(tmp()),
    a = store.create(choice());
  assert.throws(
    () => store.submit(a.meta.id, { blocks: { release: { type: 'choice', value: 'bad' } } }),
    /Invalid response value/,
  );
  assert.throws(
    () => store.submit(a.meta.id, { blocks: { unknown: { type: 'choice', value: 'yes' } } }),
    /Unknown response block/,
  );
  const b = store.create('```qsheet:html\nid: slider\n---\n<input>\n```');
  assert.throws(
    () => store.submit(b.meta.id, { blocks: { slider: { type: 'html', value: 'x'.repeat(70000) } } }),
    /Invalid response value|64 KB/,
  );
});
test('Myers diff reconstructs additions, removals and unchanged blocks', () => {
  const p = (s) => ({ markdown: s, block_id: s, type: 'prose' }),
    diff = myersDiff(['a', 'b', 'c'].map(p), ['a', 'd', 'c', 'e'].map(p));
  assert.deepEqual(
    diff.filter((x) => x.type !== 'added').map((x) => x.markdown),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    diff.filter((x) => x.type !== 'removed').map((x) => x.markdown),
    ['a', 'd', 'c', 'e'],
  );
  assert.deepEqual(
    diff.map((x) => x.type),
    ['unchanged', 'removed', 'added', 'unchanged', 'added'],
  );
});
test('un-defaulted user input survives later revisions and gallery notes retain valid cells', () => {
  const store = new Store(tmp()),
    md = '```qsheet:draft\nid: reply\nlabel: Reply\n```';
  const a = store.create(md),
    blocks = initialBlocks(a.document);
  blocks.reply = { ...blocks.reply, value: 'User supplied', source: 'user_input', untouched: false };
  store.saveDraft(a.meta.id, { blocks });
  const b = store.update(a.meta.id, md);
  assert.equal(b.draft.blocks.reply.value, 'User supplied');
  assert.equal(b.draft.blocks.reply.carried_from_revision, 1);
  const src = tmp();
  fs.writeFileSync(path.join(src, 'a.svg'), '<svg/>');
  const gallery =
    '```qsheet:gallery\nid: gallery\nrows: [{id: home, label: Home}, {id: detail, label: Detail}]\nvariants: [{id: a, label: A, images: {home: a.svg}}, {id: b, label: B, images: {home: a.svg}}]\n```';
  const c = store.create(gallery, { assetRoot: src }),
    answers = initialBlocks(c.document);
  Object.assign(answers.gallery, {
    value: 'a',
    source: 'user_input',
    untouched: false,
    variant_notes: { a: 'Keep', b: 'Remove' },
    cell_notes: { 'a:home': 'Keep screenshot', 'b:detail': 'Remove screenshot' },
  });
  store.saveDraft(c.meta.id, { blocks: answers });
  const d = store.update(c.meta.id, gallery.replace(', {id: b, label: B, images: {home: a.svg}}', ''), {
    assetRoot: src,
  });
  assert.deepEqual(d.draft.blocks.gallery.variant_notes, { a: 'Keep' });
  assert.deepEqual(d.draft.blocks.gallery.cell_notes, { 'a:home': 'Keep screenshot' });
  assert.equal(d.draft.blocks.gallery.needs_review, true);
});
test('server derives attribution rather than trusting claimed source', () => {
  const store = new Store(tmp()),
    a = store.create(choice()),
    blocks = initialBlocks(a.document);
  Object.assign(blocks.release, { value: 'no', source: 'ai_default', untouched: false });
  const response = store.submit(a.meta.id, { blocks }).submission;
  assert.equal(response.blocks.release.source, 'user_override');
  assert.equal(response.summary_stats.user_overrides, 1);
});
test('draft attribution uses exact text and cancelling preserves browser draft', () => {
  const store = new Store(tmp()),
    a = store.create('```qsheet:draft\nid: reply\nlabel: Reply\ndefault: "Hello world"\n```'),
    blocks = initialBlocks(a.document);
  Object.assign(blocks.reply, { value: 'Hello  world', untouched: false });
  store.saveDraft(a.meta.id, { blocks });
  const result = store.submit(a.meta.id, { status: 'cancelled', blocks }).submission;
  assert.equal(result.blocks.reply.source, 'user_override');
  assert.equal(result.blocks.reply.edited, true);
  assert.equal(store.get(a.meta.id).draft.blocks.reply.value, 'Hello  world');
});
