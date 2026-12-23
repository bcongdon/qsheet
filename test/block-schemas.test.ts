// Every block type has to honour the contract in blocks/README.md. New types are covered as soon as they are in
// blocks/schemas.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { BlockSchema } from '../core/block.ts';
import type { Answer, Block, CanvasDocument } from '../core/types.ts';
import type { GalleryAnswer } from '../blocks/gallery/schema.ts';
import type { TriageAnswer } from '../blocks/triage/schema.ts';
import { parseDocument } from '../cli/dsl-parser.ts';
import { reviseDraft } from '../cli/revisions.ts';
import { schemas } from '../blocks/schemas.ts';
import { initialBlocks, missingRequired, parseReviewFlags } from '../core/form.ts';
import { answerAs } from './answer-as.ts';

const examplesDir = new URL('../examples/', import.meta.url);
const examplePages = fs
  .readdirSync(examplesDir)
  .filter((name) => name.endsWith('.md'))
  .map((name) => parseDocument(fs.readFileSync(new URL(name, examplesDir), 'utf8')));

const parseBlock = (type: string, body: string) =>
  parseDocument(`\`\`\`\`qsheet:${type}\n${body}\n\`\`\`\``).blocks[0];

/** The schema's own example, and every block of the type on the example pages. */
const blocksOfType = (schema: BlockSchema) => [
  parseBlock(schema.type, schema.example),
  ...examplePages.flatMap((page) => page.blocks).filter((block) => block.type === schema.type),
];

const asDocument = (block: Block): CanvasDocument => ({
  frontmatter: {},
  blocks: [block],
  segments: [],
  prose: [],
});
const initialAnswer = (block: Block) => initialBlocks(asDocument(block))[block.id];

/** The draft of a second revision whose only block is `block`, given the answer to the first. */
const revise = (oldBlock: Block, block: Block, answer: Answer) =>
  reviseDraft({
    oldDocument: asDocument(oldBlock),
    document: asDocument(block),
    saved: { blocks: { [block.id]: answer } },
    revision: 2,
  });

for (const [type, schema] of Object.entries(schemas)) {
  test(`${type}: has every member of the contract`, () => {
    assert.equal(schema.type, type);
    assert.equal(typeof schema.example, 'string');
    if (schema.rawBody !== undefined) assert.equal(typeof schema.rawBody, 'string');
    const members: (keyof BlockSchema)[] = [
      'validate',
      'initialAnswer',
      'isValidValue',
      'isAnswered',
      'acceptAnswer',
      'carryAnswer',
      'signedParts',
      'fields',
      'reviewedParts',
      'imageRefs',
      'summarize',
    ];
    for (const member of members) assert.equal(typeof schema[member], 'function', member);
  });

  test(`${type}: accepts its own initial answer unchanged`, () => {
    for (const block of blocksOfType(schema)) {
      const answer = initialAnswer(block);
      const accepted = schema.acceptAnswer(block, structuredClone(answer));
      assert.deepEqual(accepted, answer, block.id);
      assert.ok(schema.fields(answer).length > 0);
      for (const field of schema.fields(answer)) assert.equal(field.untouched, true);
    }
  });

  test(`${type}: a revision with no changes carries answers over`, () => {
    const values = (answer: Answer) =>
      schema.fields(answer).map(({ value, untouched }) => ({ value, untouched }));
    for (const block of blocksOfType(schema)) {
      const untouched = initialAnswer(block);
      const answered = structuredClone(untouched);
      for (const field of schema.fields(answered))
        Object.assign(field, { source: 'user_input', untouched: false });

      for (const answer of [untouched, answered]) {
        const { draft, diff } = revise(block, structuredClone(block), answer);
        assert.deepEqual(values(draft.blocks![block.id]), values(answer), block.id);
        assert.deepEqual(diff.review, [], block.id);
      }
      const carried = revise(block, structuredClone(block), answered).draft.blocks![block.id];
      assert.ok(schema.fields(carried).some((field) => field.carried_from_revision === 1));
    }
  });

  test(`${type}: image references read and write the block`, () => {
    for (const block of blocksOfType(schema)) {
      const copy = structuredClone(block);
      for (const image of schema.imageRefs(copy)) image.set(`/moved/${image.get()}`);
      const moved = schema.imageRefs(copy).map((image) => image.get());
      const original = schema.imageRefs(block).map((image) => image.get());
      assert.deepEqual(
        moved,
        original.map((src) => `/moved/${src}`),
      );
    }
  });
}

test('a required triage is answered once every enabled row has an action', () => {
  const block = parseBlock(
    'triage',
    `id: queue
required: true
actions: [run, skip]
rows: [{id: a, cells: {t: A}, default: run}, {id: b, cells: {t: B}}, {id: c, cells: {t: C}, disabled: true}]`,
  );
  const document = asDocument(block);
  const blocks = initialBlocks(document);
  assert.deepEqual(missingRequired(document, blocks), ['queue']);
  answerAs<TriageAnswer>({ blocks }, 'queue').rows.b.action.value = 'skip';
  assert.deepEqual(missingRequired(document, blocks), []);
});

test('a review flag keeps a row ID that contains a slash', () => {
  assert.deepEqual(parseReviewFlags(['release', 'queue/web/42', 'queue/api']), {
    release: true,
    queue: { rows: { 'web/42': true, api: true } },
  });
});

test('notes on the images of a gallery without rows survive a revision', () => {
  const block = parseBlock(
    'gallery',
    'id: icons\nallow_cell_notes: true\nvariants: [{id: a, label: A, src: a.png}, {id: b, label: B, src: b.png}]',
  );
  const answer = { ...initialAnswer(block), cell_notes: { 'a:image': 'Keep', 'gone:image': 'Drop' } };
  const { draft } = revise(block, structuredClone(block), answer);
  assert.deepEqual(answerAs<GalleryAnswer>({ blocks: draft.blocks! }, 'icons').cell_notes, {
    'a:image': 'Keep',
  });
});

test('a cell note survives when the IDs it is about contain a colon', () => {
  const block = parseBlock(
    'gallery',
    `id: screens
rows: [{id: "home:top", label: Home}]
variants: [{id: "v:1", label: One, images: {"home:top": a.png}}]`,
  );
  const answer = { ...initialAnswer(block), cell_notes: { 'v:1:home:top': 'Keep', 'v:2:home:top': 'Drop' } };
  const { draft } = revise(block, structuredClone(block), answer);
  assert.deepEqual(answerAs<GalleryAnswer>({ blocks: draft.blocks! }, 'screens').cell_notes, {
    'v:1:home:top': 'Keep',
  });
});
