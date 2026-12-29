// The shapes that more than one part of qsheet uses. Everything stored on disk or sent between the server, the browser
// and the agent is here, so this is the place to look up what a field means. A block type's own question and answer
// are in its folder, in blocks/<type>/schema.ts.

export type JSONValue = string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };

/** Who a value came from. */
export type Source = 'ai_default' | 'user_override' | 'user_input';

/** One value and who chose it. */
export interface AnswerField<Value = unknown> {
  value: Value;
  source: Source;
  /** False once the user has clicked or typed here, even if that only confirmed the suggestion. */
  untouched: boolean;
  /** What the agent suggested; missing when it suggested nothing. */
  ai_default?: Value;
  /** When several can be picked: the ones the user picked or confirmed. */
  confirmed?: string[];
  /** The agent changed the question after this was answered. */
  needs_review?: boolean;
  carried_from_revision?: number;
}

/** The user's answer to one block. The rest of its shape belongs to the block's schema. */
export interface Answer {
  type: string;
  needs_review?: boolean;
  /** What the user wrote about the question as a whole. Missing when they wrote nothing. */
  note?: string;
}

/** `{ [block id]: answer }` */
export type Answers = Record<string, Answer>;

/** One question on the page. The rest of its shape belongs to the block's schema. */
export interface Block {
  id: string;
  type: string;
  /** Where it starts in the source. */
  line: number;
  /** Changes when the question does. See cli/signature.ts. */
  sig: string;
  default?: unknown;
  required?: boolean;
  rationale?: string;
}

export interface Frontmatter {
  id?: string;
  title?: string;
  summary?: string;
  session?: string;
  harness?: string;
  mode?: CanvasMode;
  tags?: string | string[];
  allow_general_note?: boolean;
}

export type CanvasMode = 'interactive' | 'report';

/** A piece of the author's own writing: a paragraph, list, heading, callout or fenced code. */
export interface ProseSegment {
  type: 'prose';
  markdown: string;
  /** What annotations on it hold on to. */
  block_id: string;
  heading_path: string[];
  /** 'heading', 'callout', 'li', 'p', or the language of fenced code. */
  kind: string;
  line: number;
  sig: string;
}

/** Where a block goes on the page. */
export interface BlockSegment {
  type: 'block';
  id: string;
}

export type Segment = ProseSegment | BlockSegment;

/** A parsed canvas. `segments` is the page in order and `prose` the prose segments among them. */
export interface CanvasDocument {
  frontmatter: Frontmatter;
  blocks: Block[];
  segments: Segment[];
  prose: ProseSegment[];
}

export type AnnotationTag = 'change' | 'question' | 'nit' | 'approve';

/** A comment on a piece of prose. */
export interface Annotation {
  id: string;
  block_id: string;
  heading_path: string[];
  /** The text it is about, when that is less than the whole piece. */
  quote?: string;
  tag?: AnnotationTag;
  comment: string;
  needs_review?: boolean;
  edited_in_revision?: number;
}

/** Everything the user has filled in. */
export interface FormAnswers {
  blocks: Answers;
  annotations: Annotation[];
  general_note: string;
}

/** The browser tab that saved a draft: who it is, the `updatedAt` it last saw, and how many edits it has made. */
export interface TabState {
  id: string;
  sees: string | null;
  edit: number;
}

/** Answers in progress, as stored in draft.json. Loose, because it is saved as the browser sent it. */
export interface Draft extends Partial<FormAnswers> {
  rev: number;
  updatedAt: string;
  tab?: TabState;
}

export type SubmissionStatus = 'submitted' | 'cancelled' | 'timeout';
export type CanvasStatus = 'pending' | 'archived' | SubmissionStatus;

export interface SummaryStats {
  total_fields: number;
  ai_default_untouched: number;
  ai_default_confirmed: number;
  user_overrides: number;
  user_inputs: number;
  annotations: number;
  /** Questions with a note on them as a whole. Missing in older responses. */
  question_notes?: number;
}

/** What the agent reads back. docs/pages.md describes it; add fields, but don't rename or remove any. */
export interface CanvasResponse extends FormAnswers {
  schema_version: '1.0';
  canvas_id: string;
  slug?: string;
  session?: string;
  revision: number;
  status: SubmissionStatus;
  submitted_at: string;
  duration_ms: number;
  summary_stats: SummaryStats;
}

/** meta.json */
export interface CanvasMeta {
  id: string;
  slug?: string;
  title: string;
  session?: string;
  harness?: string;
  summary: string;
  /** Whether the author wrote `summary`. Missing in older stores. */
  summaryAuthored?: boolean;
  mode: CanvasMode;
  cwd: string;
  status: CanvasStatus;
  currentRev: number;
  /** Where relative image paths start from. */
  assetRoot: string;
  copyAssets: boolean;
  tags: string[];
  safeHtml: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProseEdit = Omit<ProseSegment, 'type'> & { type: 'unchanged' | 'added' | 'removed' };

/** What a revision changed, as stored in vN.diff.json. */
export interface RevisionDiff {
  from: number;
  to: number;
  note: string;
  prose: ProseEdit[];
  blocks: { id: string; sig: string; previous_sig?: string }[];
  /** The answers it put up for review: `block` or `block/part`. Missing in older stores. */
  review?: string[];
}

/** One revision of a canvas with its answers: what the store returns and the API sends. */
export interface Canvas {
  meta: CanvasMeta;
  document: CanvasDocument;
  markdown: string;
  draft: Draft | null;
  submission: CanvasResponse | null;
  diff: RevisionDiff | null;
  rev: number;
  /** True for any revision but the latest. */
  readonly: boolean;
}

/**
 * Which answers a revision put up for review, by block ID: a boolean, or `{ rows: { [part]: boolean } }` for blocks
 * whose parts are reviewed one by one.
 */
export type ReviewFlags = Record<string, boolean | { rows: Record<string, boolean> }>;

/** Width and height in pixels. */
export type ImageSize = [width: number, height: number];

/** What the server writes into the page for the browser to start from. The Inbox has no canvas, so no `document`. */
export interface Boot extends Partial<Canvas> {
  /** 'static' is a standalone file with no server behind it. */
  mode: 'live' | 'static';
  /** Every canvas, for the sidebar and the Inbox. */
  canvases?: CanvasMeta[];
  basePath?: string;
  accent?: string | null;
  safeHtml?: boolean;
  cspNonce?: string;
  /** The version of each file in dist/, for its URL. */
  assets?: Record<string, string>;
  imageSizes?: Record<string, ImageSize>;
  /** Static pages only: identifies the document in the browser's storage. */
  docHash?: string;
}

/** A boot for a canvas rather than the Inbox. */
export type CanvasBoot = Boot & Pick<Canvas, 'meta' | 'document'>;
