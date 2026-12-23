// Canvases on disk. Each is a folder in `<store>/canvases/`:
//   meta.json                   title, status, current revision
//   latest.md                   the current source
//   draft.json                  answers in progress; gone once submitted
//   revisions/vN.md             the source of each revision, with vN.assets.json (image URLs), vN.diff.json
//                               (what changed) and vN.draft.json (answers when the next one replaced it)
//   submissions/vN-<time>.json  every response, never changed once written
//   assets/                     copied images
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { badRequest, httpError, messageOf } from '../core/errors.ts';
import { initialBlocks } from '../core/form.ts';
import { mergeChanges } from '../core/merge.ts';
import type {
  Canvas,
  CanvasDocument,
  CanvasMeta,
  CanvasMode,
  CanvasResponse,
  CanvasStatus,
  Draft,
  FormAnswers,
  RevisionDiff,
  TabState,
} from '../core/types.ts';
import { publishImages, withImageURLs } from './assets.ts';
import type { ImageOptions } from './assets.ts';
import { defaultStore } from './config.ts';
import { parseDocument } from './dsl-parser.ts';
import { atomicWrite, readJSON } from './files.ts';
import { inboxSummary } from './inbox-summary.ts';
import { withLock } from './lock.ts';
import { reviseDraft } from './revisions.ts';
import { acceptSubmission } from './submission.ts';
import type { SubmissionPayload } from './submission.ts';

export { initialBlocks } from '../core/form.ts';

const CANVAS_ID = /^g_[a-z2-7]{16}$/;
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** The specified 16-character base32 wire format carries 80 random bits. */
function randomId(): string {
  // 256 is a multiple of 32, so taking the low five bits of each byte stays uniform.
  return 'g_' + Array.from(randomBytes(16), (byte) => BASE32[byte & 31]).join('');
}

function defaultTitle(document: CanvasDocument): string {
  const heading = document.prose.find((segment) => segment.kind === 'heading');
  return heading?.markdown.replace(/^#+\s*/, '') || 'Untitled';
}

/** Tags as a list. `--tags` gives them as text with commas, and so may an author. */
function tagList(tags: string | string[] | undefined): string[] {
  const list = typeof tags === 'string' ? tags.split(',') : [tags ?? []].flat();
  return list.map((tag) => String(tag).trim()).filter(Boolean);
}

/** A file that must be there: only files this store wrote, and never removed, are read with it. */
function readStored<T>(file: string): T {
  const value = readJSON<T>(file);
  if (value === null) throw new Error(`${file} is empty`);
  return value;
}

const now = () => new Date().toISOString();
const revisionOf = (name: string) => Number(name.match(/^v(\d+)-/)?.[1]);

/** What `create` and `update` take. Most are the flags of `qsheet create` and `qsheet update`. */
export interface PublishOptions extends ImageOptions {
  title?: string;
  session?: string;
  harness?: string;
  mode?: CanvasMode;
  /** As a list, or as text with commas. */
  tags?: string | string[];
  safeHtml?: boolean;
  summary?: string;
  /** What this revision changed, for the person reading it. */
  note?: string;
}

/** A response as stored: what it says, the file it is in, and the name of that file without `.json`. */
export interface StoredSubmission {
  submission: CanvasResponse;
  path: string;
  submissionId: string;
}

/** What the browser saves. It is checked only for being answers, so any field may be missing or wrong. */
interface DraftPayload extends Partial<FormAnswers> {
  rev?: number | string;
  tab?: TabState;
}

export class Store {
  readonly root: string;

  constructor(root = defaultStore()) {
    this.root = path.resolve(root);
    fs.mkdirSync(path.join(this.root, 'canvases'), { recursive: true });
  }

  dir(id: string): string {
    if (!CANVAS_ID.test(id)) throw httpError(400, 'Invalid canvas ID');
    return path.join(this.root, 'canvases', id);
  }

  /** Run a change to one canvas while nothing else changes it: not the daemon, and not a CLI command. */
  #locked<T>(id: string, change: () => T): T {
    this.meta(id); // answers 404 for a canvas that isn't there
    return withLock(path.join(this.dir(id), 'write.lock'), change);
  }

  create(markdown: string, options: PublishOptions = {}): Canvas {
    const document = parseDocument(markdown);
    const { frontmatter } = document;
    const id = randomId();
    const dir = this.dir(id);
    const images = publishImages({ id, canvasDir: dir, document, options });
    const createdAt = now();
    const meta: CanvasMeta = {
      id,
      slug: frontmatter.id,
      title: options.title || frontmatter.title || defaultTitle(document),
      session: options.session ?? frontmatter.session,
      harness: options.harness ?? frontmatter.harness,
      ...inboxSummary(document, options),
      mode: options.mode || frontmatter.mode || 'interactive',
      cwd: process.cwd(),
      status: 'pending',
      currentRev: 1,
      assetRoot: images.assetRoot,
      copyAssets: images.copyAssets,
      tags: tagList(options.tags ?? frontmatter.tags),
      safeHtml: options.safeHtml ?? process.env.QSHEET_SAFE_HTML === '1',
      createdAt,
      updatedAt: createdAt,
    };
    fs.mkdirSync(path.join(dir, 'submissions'), { recursive: true });
    atomicWrite(path.join(dir, 'revisions/v1.md'), markdown);
    atomicWrite(path.join(dir, 'revisions/v1.assets.json'), images.map);
    atomicWrite(path.join(dir, 'latest.md'), markdown);
    // Written last: a canvas exists once it has a meta.json.
    atomicWrite(path.join(dir, 'meta.json'), meta);
    return this.get(id);
  }

  update(id: string, markdown: string, options: PublishOptions = {}): Canvas {
    return this.#locked(id, () => {
      const previous = this.get(id);
      const document = parseDocument(markdown);
      const revision = previous.meta.currentRev + 1;
      const dir = this.dir(id);
      const images = publishImages({
        id,
        canvasDir: dir,
        document,
        options: inheritImageOptions(options, previous.meta),
      });
      const saved = previous.draft || previous.submission || {};
      // `previous.document` has its image URLs filled in, so compare with the source instead.
      const oldDocument = parseDocument(previous.markdown);
      const { draft, diff } = reviseDraft({ oldDocument, document, saved, revision, note: options.note });

      atomicWrite(path.join(dir, `revisions/v${revision}.md`), markdown);
      atomicWrite(path.join(dir, `revisions/v${revision}.assets.json`), images.map);
      atomicWrite(path.join(dir, `revisions/v${revision}.diff.json`), diff);
      atomicWrite(path.join(dir, `revisions/v${revision - 1}.draft.json`), saved);
      atomicWrite(path.join(dir, 'draft.json'), draft);
      atomicWrite(path.join(dir, 'latest.md'), markdown);
      const meta: CanvasMeta = {
        ...previous.meta,
        currentRev: revision,
        status: 'pending',
        updatedAt: now(),
        assetRoot: images.assetRoot,
        copyAssets: images.copyAssets,
        ...inboxSummary(document, options, previous),
      };
      const { frontmatter } = document;
      const title = options.title ?? frontmatter.title;
      if (title !== undefined) meta.title = title;
      const session = options.session ?? frontmatter.session;
      if (session !== undefined) meta.session = session;
      const mode = options.mode ?? frontmatter.mode;
      if (mode !== undefined) meta.mode = mode;
      const harness = options.harness ?? frontmatter.harness;
      if (harness !== undefined) meta.harness = harness;
      meta.tags = tagList(options.tags ?? frontmatter.tags ?? meta.tags);
      // Written last: this is what makes the new revision current.
      atomicWrite(path.join(dir, 'meta.json'), meta);
      return this.get(id);
    });
  }

  meta(id: string): CanvasMeta {
    const meta = readJSON<CanvasMeta>(path.join(this.dir(id), 'meta.json'));
    if (!meta) throw httpError(404, `Canvas ${id} does not exist`);
    return meta;
  }

  get(id: string, { rev }: { rev?: number | string } = {}): Canvas {
    const dir = this.dir(id);
    const meta = this.meta(id);
    const revision = !rev || rev === 'latest' ? meta.currentRev : Number(rev);
    if (!Number.isInteger(revision) || revision < 1 || revision > meta.currentRev)
      throw httpError(404, 'Revision does not exist');
    const isCurrent = revision === meta.currentRev;
    const markdown = fs.readFileSync(path.join(dir, `revisions/v${revision}.md`), 'utf8');
    const imageURLs = this.imageURLs(id, revision);
    const submissions = this.submissions(id).filter(({ submission }) => submission.revision === revision);
    return {
      meta,
      document: withImageURLs(parseDocument(markdown), imageURLs),
      markdown,
      draft: readJSON<Draft>(path.join(dir, isCurrent ? 'draft.json' : `revisions/v${revision}.draft.json`)),
      submission: submissions.at(-1)?.submission || null,
      diff: readJSON<RevisionDiff>(path.join(dir, `revisions/v${revision}.diff.json`)),
      rev: revision,
      readonly: !isCurrent,
    };
  }

  /** Null for a canvas that can't be read, so that one damaged file doesn't take the others down with it. */
  #listedMeta(id: string): CanvasMeta | null {
    try {
      return readJSON<CanvasMeta>(path.join(this.dir(id), 'meta.json'));
    } catch (error) {
      process.stderr.write(`qsheet: skipping ${id}: ${messageOf(error)}\n`);
      return null;
    }
  }

  /** Each image path as written in a revision, and the URL it is served at. */
  imageURLs(id: string, revision: number): Record<string, string> {
    return readJSON<Record<string, string>>(
      path.join(this.dir(id), `revisions/v${revision}.assets.json`),
      {},
    );
  }

  /** The metadata of every canvas, pending ones first and then the latest changed. */
  list({ status, session }: { status?: string; session?: string } = {}): CanvasMeta[] {
    const matches = (meta: CanvasMeta | null): meta is CanvasMeta =>
      !!meta &&
      (!status || status === 'all' || meta.status === status) &&
      (!session || meta.session === session);
    const pendingFirst = (meta: CanvasMeta) => (meta.status === 'pending' ? 0 : 1);
    return fs
      .readdirSync(path.join(this.root, 'canvases'))
      .filter((name) => CANVAS_ID.test(name))
      .map((id) => this.#listedMeta(id))
      .filter(matches)
      .sort((a, b) => pendingFirst(a) - pendingFirst(b) || b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Whether any revision shows the file at this URL path from where it is, rather than from a copy. Old revisions stay
   * readable, so their images count too.
   */
  servesInPlace(id: string, pathname: string): boolean {
    const { currentRev } = this.meta(id);
    for (let revision = 1; revision <= currentRev; revision++) {
      const imageURLs = this.imageURLs(id, revision);
      // Browsers tidy `./` away before asking.
      if (Object.values(imageURLs).some((url) => new URL(url, 'http://qsheet.local').pathname === pathname))
        return true;
    }
    return false;
  }

  /**
   * Replace the answers in progress. A browser tab also sends `tab: { id, sees, edit }`: who it is, the `updatedAt` it
   * last saw, and how many edits it has made. It gets a 412 when another tab saved since, and should then merge.
   */
  saveDraft(id: string, draft: unknown): Draft {
    return this.#locked(id, () => {
      if (!isAnswers(draft)) throw badRequest('Invalid draft');
      const { currentRev, status } = this.meta(id);
      refuseArchived(status);
      if (draft.rev !== undefined && Number(draft.rev) !== currentRev)
        throw httpError(409, 'Revision changed; reload before saving');
      const { tab } = draft;
      const current = tab ? this.#draft(id) : null;
      if (tab && current) {
        if (current.tab?.id === tab.id) {
          // Sent earlier but arrived later, as happens when a page closes while it is saving.
          if (current.tab.edit > tab.edit) return current;
        } else if (current.updatedAt !== tab.sees) {
          throw httpError(412, 'These answers were changed somewhere else');
        }
      }
      return this.#writeDraft(id, { ...draft, rev: currentRev });
    });
  }

  /**
   * Add answers that couldn't be saved to the ones there are now. `base` is what they were before the edits in `model`,
   * and `rev` the revision they answer; an older one's are first carried over the way `update` does it.
   */
  mergeDraft(id: string, { rev, base, model }: { rev: unknown; base: unknown; model: unknown }): Draft {
    return this.#locked(id, () => {
      const { currentRev, status } = this.meta(id);
      if (status !== 'pending') throw httpError(409, 'This canvas takes no more answers');
      if (
        typeof rev !== 'number' ||
        !Number.isInteger(rev) ||
        rev < 1 ||
        rev > currentRev ||
        !isAnswers(base) ||
        !isAnswers(model)
      )
        throw badRequest('Invalid unsaved answers');
      const document = this.#parsedRevision(id, currentRev);
      const theirs = this.#draft(id) || {
        blocks: initialBlocks(document),
        annotations: [],
        general_note: '',
      };
      const merged = mergeChanges(
        answersIn(this.#carryTo(id, currentRev, rev, base)),
        answersIn(this.#carryTo(id, currentRev, rev, model)),
        answersIn(theirs),
      );
      return this.#writeDraft(id, { ...merged, rev: currentRev });
    });
  }

  #carryTo(id: string, target: number, rev: number, answers: Partial<FormAnswers>): Partial<FormAnswers> {
    let saved = answers;
    for (let revision = rev + 1; revision <= target; revision++) {
      const oldDocument = this.#parsedRevision(id, revision - 1);
      const document = this.#parsedRevision(id, revision);
      saved = reviseDraft({ oldDocument, document, saved, revision }).draft;
    }
    return saved;
  }

  #parsedRevision(id: string, revision: number): CanvasDocument {
    return parseDocument(fs.readFileSync(path.join(this.dir(id), `revisions/v${revision}.md`), 'utf8'));
  }

  #draft(id: string): Draft | null {
    return readJSON<Draft>(path.join(this.dir(id), 'draft.json'));
  }

  #writeDraft(id: string, draft: Omit<Draft, 'updatedAt'>): Draft {
    const saved: Draft = { ...draft, updatedAt: now() };
    atomicWrite(path.join(this.dir(id), 'draft.json'), saved);
    return saved;
  }

  /** Every response, oldest first. */
  submissions(id: string): StoredSubmission[] {
    const dir = path.join(this.dir(id), 'submissions');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((name) => /^v\d+-.*\.json$/.test(name))
      .sort((a, b) => revisionOf(a) - revisionOf(b) || (a < b ? -1 : 1)) // v10 comes after v9
      .map((name) => ({
        submission: readStored<CanvasResponse>(path.join(dir, name)),
        path: path.join(dir, name),
        submissionId: path.basename(name, '.json'),
      }));
  }

  submit(id: string, payload: SubmissionPayload): StoredSubmission {
    return this.#locked(id, () => {
      const canvas = this.get(id);
      refuseArchived(canvas.meta.status);
      const submittedAt = now();
      const submission = acceptSubmission(canvas, payload, submittedAt);
      const timestamp = submittedAt.replace(/[-:.]/g, '');
      const submissionId = `v${submission.revision}-${timestamp}-${randomBytes(3).toString('hex')}`;
      const target = path.join(this.dir(id), 'submissions', `${submissionId}.json`);
      atomicWrite(target, submission, { durable: true });
      // A cancelled canvas can be reopened, so it keeps its draft.
      if (submission.status === 'submitted')
        fs.rmSync(path.join(this.dir(id), 'draft.json'), { force: true });
      this.#setStatus(id, canvas.meta, submission.status, submittedAt);
      return { submission, path: target, submissionId };
    });
  }

  reopen(id: string): CanvasMeta {
    return this.#locked(id, () => {
      const { meta } = this.get(id);
      if (meta.status !== 'cancelled') throw httpError(409, 'Only a dismissed canvas can be reopened');
      return this.#setStatus(id, meta, 'pending');
    });
  }

  archive(id: string): CanvasMeta {
    return this.#locked(id, () => {
      return this.#setStatus(id, this.get(id).meta, 'archived');
    });
  }

  #setStatus(id: string, meta: CanvasMeta, status: CanvasStatus, updatedAt = now()): CanvasMeta {
    const changed = { ...meta, status, updatedAt };
    atomicWrite(path.join(this.dir(id), 'meta.json'), changed);
    return changed;
  }
}

/** Loose on purpose: a draft may be incomplete. Submitting checks every answer. */
function isAnswers(value: unknown): value is DraftPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { blocks, annotations } = value as { blocks?: unknown; annotations?: unknown };
  return (
    (blocks === undefined || (typeof blocks === 'object' && !Array.isArray(blocks))) &&
    (annotations === undefined || Array.isArray(annotations))
  );
}

const answersIn = ({ blocks = {}, annotations, general_note }: Partial<FormAnswers>): FormAnswers => ({
  blocks,
  annotations: annotations || [],
  general_note: general_note || '',
});

function refuseArchived(status: CanvasStatus): void {
  if (status === 'archived')
    throw httpError(409, 'This canvas is archived; a new revision makes it pending again');
}

/** A revision looks for images where the last one did, unless told otherwise. */
function inheritImageOptions(options: PublishOptions, meta: CanvasMeta): PublishOptions {
  const inherited = { ...options };
  if (!options.sourcePath && !options.assetRoot) inherited.assetRoot = meta.assetRoot;
  if (options.copyAssets === undefined && !options.noCopyAssets) inherited.copyAssets = meta.copyAssets;
  return inherited;
}
