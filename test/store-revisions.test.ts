import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Answer, Answers, Canvas, ProseSegment } from '../core/types.ts';
import type { ChoiceAnswer } from '../blocks/choice/schema.ts';
import type { DraftAnswer } from '../blocks/draft/schema.ts';
import type { GalleryAnswer, GalleryBlock } from '../blocks/gallery/schema.ts';
import type { TriageAnswer } from '../blocks/triage/schema.ts';
import { errorField } from '../core/errors.ts';
import { jailedPath } from '../cli/files.ts';
import { diffProse } from '../cli/prose-diff.ts';
import { Store, initialBlocks } from '../cli/store.ts';
import type { PublishOptions } from '../cli/store.ts';
import { answerAs } from './answer-as.ts';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-store-'));
const block = (type: string, body: string) => `\`\`\`qsheet:${type}\n${body}\n\`\`\``;

/** A canvas with one `choice` block called "release". */
const releasePage = ({
  suggested = 'yes',
  prompt = 'Ship?',
  options = '[{value: yes, label: Ship}, {value: no, label: Hold}]',
} = {}) =>
  '# Release\n\nThe release plan.\n\n' +
  block('choice', `id: release\nprompt: ${prompt}\noptions: ${options}\ndefault: ${suggested}`);

/** The user picked "no" where the agent suggested "yes". */
const pickedNo = () => ({
  type: 'choice',
  value: 'no',
  ai_default: 'yes',
  source: 'user_override',
  untouched: false,
});

/** An answer in a canvas's draft, as the answer type of its block. */
const draftAnswer = <A extends Answer>(canvas: Canvas, id: string) =>
  answerAs<A>({ blocks: canvas.draft!.blocks! }, id);

/** An answer among those a page starts with, as the answer type of its block. */
const answerIn = <A extends Answer>(blocks: Answers, id: string) => answerAs<A>({ blocks }, id);

function releaseStore() {
  const store = new Store(tempDir());
  const canvas = store.create(releasePage());
  return { store, canvas, id: canvas.meta.id };
}

test('Inbox summaries describe the current task and respect authored copy', () => {
  const { store, canvas, id } = releaseStore();
  const summaryAfter = (markdown: string, options?: PublishOptions) =>
    store.update(id, markdown, options).meta.summary;
  const authored = '---\nsummary: Check the launch date\n---\n' + releasePage();
  assert.equal(canvas.meta.summary, 'Ship?');
  assert.equal(summaryAfter(releasePage({ prompt: 'Release today?' })), 'Release today?');
  assert.equal(summaryAfter(authored), 'Check the launch date');
  assert.equal(summaryAfter(releasePage()), 'Check the launch date');
  assert.equal(summaryAfter(releasePage(), { summary: '' }), 'Ship?');
  assert.equal(store.create(authored).meta.summary, 'Check the launch date');
  assert.equal(store.create('# Background').meta.summary, '');
  const queue = block(
    'triage',
    'id: queue\ntitle: Review changes\nactions: [run]\nrows: [{id: a, cells: {summary: A}}]',
  );
  assert.equal(store.create(queue + '\n\n' + releasePage()).meta.summary, 'Review changes');
});

test('atomic CRUD, listing, immutable submission, archive and invalid IDs', () => {
  const store = new Store(tempDir());
  const canvas = store.create(releasePage(), { session: 'one' });
  const { id } = canvas.meta;
  assert.match(id, /^g_[a-z2-7]{16}$/);
  assert.equal(store.list({ status: 'pending', session: 'one' }).length, 1);

  const blocks = initialBlocks(canvas.document);
  Object.assign(blocks.release, pickedNo());
  store.saveDraft(id, { rev: 1, blocks });
  const saved = store.submit(id, { blocks, duration_ms: 123 });
  assert.equal(saved.submission.schema_version, '1.0');
  assert.equal(saved.submission.summary_stats.user_overrides, 1);
  assert.equal(store.get(id).draft, null);
  assert.equal(store.get(id).submission!.duration_ms, 123);
  assert.ok(fs.existsSync(saved.path));
  assert.equal(store.submissions(id).length, 1);

  assert.equal(store.archive(id).status, 'archived');
  assert.equal(store.list({ status: 'pending' }).length, 0);
  const leftovers = fs.readdirSync(store.dir(id)).filter((name) => name.includes('.tmp.'));
  assert.deepEqual(leftovers, []);
  assert.throws(() => store.get('../escape'), /Invalid canvas ID/);
});

test('responses are listed in revision order past revision 9', () => {
  const { store, id } = releaseStore();
  for (let revision = 2; revision <= 10; revision++) {
    store.update(id, releasePage());
    if (revision === 2 || revision === 10) store.submit(id, {});
  }
  const revisions = store.submissions(id).map(({ submission }) => submission.revision);
  assert.deepEqual(revisions, [2, 10]);
});

test('same signature preserves override and marks carried revision despite changed suggestion', () => {
  const { store, id } = releaseStore();
  store.saveDraft(id, {
    blocks: { release: pickedNo() },
    annotations: [],
    general_note: 'Remember this',
  });
  const revised = store.update(id, releasePage({ suggested: 'no' }));
  const release = draftAnswer<ChoiceAnswer>(revised, 'release');
  assert.equal(release.value, 'no');
  assert.equal(release.source, 'ai_default');
  assert.equal(release.carried_from_revision, 1);
  assert.equal(revised.draft!.general_note, 'Remember this');
  assert.equal(store.get(id, { rev: 1 }).markdown, releasePage());
  assert.equal(store.get(id, { rev: 1 }).readonly, true);
});

test('untouched defaults adopt new suggestion', () => {
  const { store, canvas, id } = releaseStore();
  store.saveDraft(id, { blocks: initialBlocks(canvas.document) });
  const release = draftAnswer<ChoiceAnswer>(store.update(id, releasePage({ suggested: 'no' })), 'release');
  assert.equal(release.value, 'no');
  assert.equal(release.untouched, true);
  assert.equal(release.carried_from_revision, undefined);
});

test('an answer nobody gave takes a first suggestion, and a new one when the question changes too', () => {
  const store = new Store(tempDir());
  const withoutDefault = releasePage().replace('\ndefault: yes', '');
  const canvas = store.create(withoutDefault);
  const { id } = canvas.meta;
  store.saveDraft(id, { blocks: initialBlocks(canvas.document) });
  const suggested = draftAnswer<ChoiceAnswer>(store.update(id, releasePage()), 'release');
  assert.deepEqual([suggested.value, suggested.source, suggested.untouched], ['yes', 'ai_default', true]);
  const reworded = draftAnswer<ChoiceAnswer>(
    store.update(id, releasePage({ prompt: 'Ship now?', suggested: 'no' })),
    'release',
  );
  assert.deepEqual([reworded.value, reworded.source, reworded.untouched], ['no', 'ai_default', true]);
  assert.equal(reworded.needs_review, true);
});

test('a confirmed suggestion stays confirmed, even when the agent then suggests something else', () => {
  const { store, canvas, id } = releaseStore();
  const blocks = initialBlocks(canvas.document);
  answerIn<ChoiceAnswer>(blocks, 'release').untouched = false;
  store.saveDraft(id, { blocks });
  const kept = draftAnswer<ChoiceAnswer>(store.update(id, releasePage()), 'release');
  assert.deepEqual([kept.value, kept.source, kept.untouched], ['yes', 'ai_default', false]);
  assert.equal(kept.carried_from_revision, 1);
  const disagreed = draftAnswer<ChoiceAnswer>(store.update(id, releasePage({ suggested: 'no' })), 'release');
  assert.deepEqual([disagreed.value, disagreed.source, disagreed.untouched], ['yes', 'user_override', false]);
  assert.equal(disagreed.ai_default, 'no');
  assert.equal(disagreed.needs_review, undefined);
});

test('text typed beside an answer survives whatever happens to the answer', () => {
  const store = new Store(tempDir());
  const page = ({ suggested = 'other', prompt = 'Where?', options = '{value: a, label: A}' } = {}) =>
    block(
      'choice',
      `id: place\nprompt: ${prompt}\nallow_other: true\noptions: [${options}, {value: b, label: B}]\ndefault: ${suggested}`,
    ) +
    '\n\n' +
    block(
      'gallery',
      `id: icon\nprompt: ${prompt}\nvariants: [{id: a, label: A, src: "data:,"}, {id: b, label: B, src: "data:,"}]\ndefault: ${suggested === 'other' ? 'a' : 'b'}`,
    );
  const canvas = store.create(page());
  const { id } = canvas.meta;
  const saved = initialBlocks(canvas.document);
  answerIn<ChoiceAnswer>(saved, 'place').other_text = 'The roof';
  answerIn<GalleryAnswer>(saved, 'icon').overall_note = 'Softer corners';
  const revised = (changes?: Parameters<typeof page>[0], blocks = saved) => {
    store.saveDraft(id, { blocks });
    const updated = store.update(id, page(changes));
    const place = draftAnswer<ChoiceAnswer>(updated, 'place');
    const icon = draftAnswer<GalleryAnswer>(updated, 'icon');
    assert.equal(place.other_text, 'The roof');
    assert.equal(icon.overall_note, 'Softer corners');
    return [place.value, icon.value];
  };
  assert.deepEqual(revised(), ['other', 'a']);
  assert.deepEqual(revised({ suggested: 'b' }), ['b', 'b']);
  const picked = structuredClone(saved);
  Object.assign(picked.place, { value: 'a', untouched: false });
  // Changing the options away from what was picked clears the pick.
  assert.deepEqual(revised({ options: '{value: c, label: C}' }, picked), [null, 'a']);
});

test('changed signatures retain valid prior values for review and clear invalid ones', () => {
  const { store, id } = releaseStore();
  store.saveDraft(id, { blocks: { release: pickedNo() } });
  const reworded = draftAnswer<ChoiceAnswer>(
    store.update(id, releasePage({ prompt: 'Ship this week?' })),
    'release',
  );
  assert.equal(reworded.value, 'no');
  assert.equal(reworded.needs_review, true);
  const withoutNo = releasePage({ prompt: 'Ship this week?', options: '[{value: yes, label: Ship}]' });
  const cleared = draftAnswer<ChoiceAnswer>(store.update(id, withoutNo), 'release');
  assert.equal(cleared.value, null);
  assert.equal(cleared.needs_review, true);
});

test('new IDs initialize and removed IDs remain only in historical revisions', () => {
  const { store, id } = releaseStore();
  const updated = store.update(id, releasePage().replace('id: release', 'id: next'));
  assert.deepEqual(Object.keys(updated.draft!.blocks!), ['next']);
  assert.equal(store.get(id, { rev: 1 }).document.blocks[0].id, 'release');
});

test('triage row signatures preserve independent notes, invalidate only changed row', () => {
  const queue = block(
    'triage',
    `id: queue
actions: [run, skip]
rows:
  - {id: a, cells: {summary: A}, default: run}
  - {id: b, cells: {summary: B}, default: run}`,
  );
  const store = new Store(tempDir());
  const canvas = store.create(queue);
  const { id } = canvas.meta;
  const blocks = initialBlocks(canvas.document);
  answerIn<TriageAnswer>(blocks, 'queue').rows.a = {
    action: { value: 'skip', source: 'user_override', untouched: false, ai_default: 'run' },
    note: { value: 'Keep this', source: 'user_input', untouched: false },
  };
  store.saveDraft(id, { blocks });
  const updated = store.update(id, queue.replace('summary: B', 'summary: Updated B'));
  const { a, b } = draftAnswer<TriageAnswer>(updated, 'queue').rows;
  assert.equal(a.action.carried_from_revision, 1);
  assert.equal(a.action.needs_review, undefined);
  assert.equal(a.note.value, 'Keep this');
  assert.equal(b.action.needs_review, true);
  assert.deepEqual(updated.diff!.review, ['queue/b']);
});

test('prose annotations re-anchor by quote and flag edited text', () => {
  const { store, canvas, id } = releaseStore();
  const paragraph = canvas.document.prose.find((segment) => segment.kind === 'p')!;
  store.saveDraft(id, {
    blocks: initialBlocks(canvas.document),
    annotations: [
      {
        id: 'n1',
        block_id: paragraph.block_id,
        quote: 'release plan',
        comment: 'Confirm',
        heading_path: paragraph.heading_path,
      },
    ],
  });
  const edited = releasePage().replace('The release plan.', 'The release plan is final.');
  const [annotation] = store.update(id, edited).draft!.annotations!;
  assert.equal(annotation.needs_review, true);
  assert.equal(annotation.edited_in_revision, 2);
  assert.equal(annotation.block_id, paragraph.block_id);
});

test('local prose and gallery assets auto-copy with deterministic collision-safe names', () => {
  const source = tempDir();
  const shot = path.join(source, 'shots', 'a.svg');
  fs.mkdirSync(path.dirname(shot));
  fs.writeFileSync(shot, '<svg>A</svg>');
  fs.writeFileSync(path.join(source, 'a.svg'), '<svg>B</svg>');
  const gallery = block('gallery', 'id: pictures\nvariants: [{id: a, label: A, src: a.svg}]');
  const markdown = '# Images\n\n![a](shots/a.svg)\n\n' + gallery;
  const options = { sourcePath: path.join(source, 'review.md') };
  const store = new Store(tempDir());
  const { meta, document } = store.create(markdown, options);
  const assets = fs.readdirSync(path.join(store.dir(meta.id), 'assets'));
  assert.equal(assets.length, 2);
  assert.notEqual(assets[0], assets[1]);
  assert.match(document.prose[1].markdown, new RegExp(`/c/${meta.id}/assets/`));
  assert.match((document.blocks[0] as GalleryBlock).variants[0].src, /\/assets\//);
  fs.unlinkSync(shot);
  assert.doesNotThrow(() => store.get(meta.id));
  assert.throws(() => store.create(markdown, options), /Missing local image/);
});

test('asset opt-out enforces realpath jail for traversal, symlinks and null bytes', () => {
  const source = tempDir();
  const outside = tempDir();
  fs.writeFileSync(path.join(source, 'a.svg'), '<svg/>');
  fs.writeFileSync(path.join(outside, 'b.svg'), '<svg/>');
  fs.symlinkSync(path.join(outside, 'b.svg'), path.join(source, 'escape.svg'));
  const isForbidden = (error: unknown) => errorField(error, 'statusCode') === 403;
  for (const name of ['../escape', 'a%00.svg', 'escape.svg'])
    assert.throws(() => jailedPath(source, name), isForbidden, name);

  const store = new Store(tempDir());
  const options = { assetRoot: source, copyAssets: false };
  const { meta, document } = store.create('![a](a.svg)', options);
  assert.match(document.prose[0].markdown, /\/files\/a.svg/);
  assert.equal(fs.existsSync(path.join(store.dir(meta.id), 'assets')), false);
  assert.throws(() => store.create('![a](escape.svg)', options), isForbidden);
});

test('remote and data images are not copied or fetched', () => {
  const store = new Store(tempDir());
  const markdown = '![a](https://example.invalid/a.png)\n\n![b](data:image/png;base64,AA==)';
  const canvas = store.create(markdown);
  assert.equal(canvas.markdown, markdown);
  assert.equal(fs.existsSync(path.join(store.dir(canvas.meta.id), 'assets')), false);
});

test('failed publish or stale browser write never changes accepted revision', () => {
  const { store, id } = releaseStore();
  assert.throws(() => store.update(id, releasePage() + '\n\n![missing](missing.png)'), /Missing local image/);
  assert.equal(store.get(id).meta.currentRev, 1);
  store.update(id, releasePage({ suggested: 'no' }));
  const isConflict = (error: unknown) => errorField(error, 'statusCode') === 409;
  assert.throws(() => store.saveDraft(id, { rev: 1, blocks: {} }), isConflict);
  assert.throws(() => store.submit(id, { revision: 1, blocks: {} }), isConflict);
});

test('submission rejects invalid domains, unknown blocks and oversized HTML', () => {
  const { store, id } = releaseStore();
  assert.throws(
    () => store.submit(id, { blocks: { release: { type: 'choice', value: 'bad' } as Answer } }),
    /Invalid response value/,
  );
  assert.throws(
    () => store.submit(id, { blocks: { unknown: { type: 'choice', value: 'yes' } as Answer } }),
    /Unknown response block/,
  );
  const widget = store.create(block('html', 'id: slider\n---\n<input>'));
  assert.throws(
    () =>
      store.submit(widget.meta.id, {
        blocks: { slider: { type: 'html', value: 'x'.repeat(70000) } as Answer },
      }),
    /Invalid response value|64 KB/,
  );
});

test('Myers diff reconstructs additions, removals and unchanged blocks', () => {
  const segments = (letters: string) =>
    [...letters].map((letter) => ({ markdown: letter, block_id: letter, type: 'prose' }) as ProseSegment);
  const diff = diffProse(segments('abc'), segments('adce'));
  const textWithout = (type: string) =>
    diff
      .filter((edit) => edit.type !== type)
      .map((edit) => edit.markdown)
      .join('');
  assert.equal(textWithout('added'), 'abc');
  assert.equal(textWithout('removed'), 'adce');
  assert.deepEqual(
    diff.map((edit) => edit.type),
    ['unchanged', 'removed', 'added', 'unchanged', 'added'],
  );
});

test('un-defaulted user input survives later revisions', () => {
  const store = new Store(tempDir());
  const markdown = block('draft', 'id: reply\nlabel: Reply');
  const canvas = store.create(markdown);
  const blocks = initialBlocks(canvas.document);
  Object.assign(blocks.reply, { value: 'User supplied', source: 'user_input', untouched: false });
  store.saveDraft(canvas.meta.id, { blocks });
  const reply = draftAnswer<DraftAnswer>(store.update(canvas.meta.id, markdown), 'reply');
  assert.equal(reply.value, 'User supplied');
  assert.equal(reply.carried_from_revision, 1);
});

test('gallery notes stay with the variants and cells that remain', () => {
  const source = tempDir();
  fs.writeFileSync(path.join(source, 'a.svg'), '<svg/>');
  const variantB = ', {id: b, label: B, images: {home: a.svg}}';
  const markdown = block(
    'gallery',
    `id: gallery
rows: [{id: home, label: Home}, {id: detail, label: Detail}]
variants: [{id: a, label: A, images: {home: a.svg}}${variantB}]`,
  );
  const store = new Store(tempDir());
  const canvas = store.create(markdown, { assetRoot: source });
  const { id } = canvas.meta;
  const blocks = initialBlocks(canvas.document);
  Object.assign(blocks.gallery, {
    value: 'a',
    source: 'user_input',
    untouched: false,
    variant_notes: { a: 'Keep', b: 'Remove' },
    cell_notes: { 'a:home': 'Keep screenshot', 'b:detail': 'Remove screenshot' },
  });
  store.saveDraft(id, { blocks });
  const updated = store.update(id, markdown.replace(variantB, ''), { assetRoot: source });
  const gallery = draftAnswer<GalleryAnswer>(updated, 'gallery');
  assert.deepEqual(gallery.variant_notes, { a: 'Keep' });
  assert.deepEqual(gallery.cell_notes, { 'a:home': 'Keep screenshot' });
  assert.equal(gallery.needs_review, true);
});

test('server derives attribution rather than trusting claimed source', () => {
  const { store, canvas, id } = releaseStore();
  const blocks = initialBlocks(canvas.document);
  Object.assign(blocks.release, { value: 'no', source: 'ai_default', untouched: false });
  const { submission } = store.submit(id, { blocks });
  assert.equal(answerAs<ChoiceAnswer>(submission!, 'release').source, 'user_override');
  assert.equal(submission!.summary_stats.user_overrides, 1);
});

test('draft attribution uses exact text and cancelling preserves browser draft', () => {
  const store = new Store(tempDir());
  const canvas = store.create(block('draft', 'id: reply\nlabel: Reply\ndefault: "Hello world"'));
  const { id } = canvas.meta;
  const blocks = initialBlocks(canvas.document);
  Object.assign(blocks.reply, { value: 'Hello  world', untouched: false });
  store.saveDraft(id, { blocks });
  const { submission } = store.submit(id, { status: 'cancelled', blocks });
  assert.equal(answerAs<DraftAnswer>(submission!, 'reply').source, 'user_override');
  assert.equal(answerAs<DraftAnswer>(submission!, 'reply').edited, true);
  assert.equal(draftAnswer<DraftAnswer>(store.get(id), 'reply').value, 'Hello  world');
});

test('updates from several processes at once each get their own revision', async () => {
  const dir = tempDir();
  const store = new Store(dir);
  const { meta } = store.create('# One\n');
  const script = `
    import { Store } from ${JSON.stringify(new URL('../cli/store.ts', import.meta.url).href)};
    new Store(process.argv[1]).update(process.argv[2], '# ' + process.argv[3] + '\\n');`;
  const run = promisify(execFile);
  await Promise.all(
    [1, 2, 3, 4].map((n) =>
      run(process.execPath, ['--input-type=module', '-e', script, dir, meta.id, `Try ${n}`]),
    ),
  );
  assert.equal(store.get(meta.id).meta.currentRev, 5);
  const texts = [2, 3, 4, 5].map((rev) => store.get(meta.id, { rev }).markdown);
  assert.equal(new Set(texts).size, 4);
});
