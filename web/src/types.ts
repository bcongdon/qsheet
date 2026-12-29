// What the parts of the page pass each other. Shapes the server also knows are in core/types.ts.
import type {
  Block,
  Boot,
  Canvas,
  CanvasBoot,
  CanvasMeta,
  CanvasResponse,
  Draft,
  FormAnswers,
  ReviewFlags,
  TabState,
} from '../../core/types.ts';

/** The page's form state: the answers and the revision they are for. */
export interface Model extends FormAnswers {
  rev: number;
}

/** What every block view and annotation gets. blocks/README.md documents it. */
export interface ViewContext {
  /** Draw it, but accept no input. */
  readonly: boolean;
  boot: CanvasBoot;
  /** Which answers arrived flagged as changed by the agent. */
  review: ReviewFlags;
  /** Call after every change to the answer. */
  changed(): void;
}

/**
 * What a block's view.ts exports. Methods, for the reason given at `BlockSchema`: a view for one type of block also
 * counts as a `BlockView`.
 */
export interface BlockView<B extends Block = Block, A = unknown> {
  mount(block: B, answer: A, ctx: ViewContext): HTMLElement;
  /** Work that has to finish before the page is drawn. */
  prepare?(boot: CanvasBoot): Promise<void>;
  /** Whether the block takes over the window when it is the only thing on the page. */
  fillsPage?(block: B): boolean;
  /**
   * What the link for a note on the whole question says, when "Add note" could be about a part of it. `false` leaves
   * the link out, for a block with its own place for such a note.
   */
  questionNote?: string | false;
}

/** Everything the parts of the page share. See page-state.ts. */
export interface PageState {
  boot: Boot;
  /** The answers so far, or null on the Inbox. */
  model: Model | null;
  /** Which answers arrived flagged as changed by the agent; Reset keeps these flags rather than erasing them. */
  arrivedForReview: ReviewFlags;
  readonly: boolean;
  /** The payload last submitted, or null if the answers have changed since. */
  submission: CanvasResponse | null;
  submitting: boolean;
  /** The number of a revision published after this page was opened, or null. */
  newRevision: number | null;
  /** What the footer says about saving, including any error. */
  saveStatus: string;
  canvases: CanvasMeta[];
  startedAt: number;
}

/** The page state once there is a canvas on the page, which is whenever answers are handled. */
export type CanvasState = PageState & { boot: CanvasBoot; model: Model };

/** Answers the server hasn't confirmed, and what they were when it last did. */
export interface UnsavedAnswers {
  rev: number;
  base: FormAnswers;
  model: FormAnswers;
}

/** An event from the server. `event` is its name, such as 'canvas.updated' or 'draft'. */
export interface CanvasEvent {
  event: string;
  id: string;
  rev: number;
  session?: string;
}

/** How the page loads and stores answers. See transport.ts. */
export interface Wire {
  /** The URL of a canvas, or of the Inbox without an ID. */
  href(id?: string): string;
  /** The saved answers to start from. */
  restore(): Draft | CanvasResponse | null | undefined;
  /** `tab` says which tab is saving and what it last saw; `keepalive` lets the request outlive the page. */
  save(model: Model, options?: { tab?: TabState; keepalive?: boolean }): Promise<Pick<Draft, 'updatedAt'>>;
  /** Adds unsaved answers to whatever the server has now, and returns the result. */
  merge(unsaved: UnsavedAnswers): Promise<Draft>;
  load(): Promise<Canvas>;
  submit(payload: CanvasResponse): Promise<{ submission: CanvasResponse }>;
  reopen(): Promise<CanvasMeta>;
  list(): Promise<CanvasMeta[]>;
  saveAccent(accent: string | null): Promise<unknown>;
  /** `onReconnect` runs when the stream is back after a break, since events sent meanwhile are lost. */
  events(onEvent: (event: CanvasEvent) => void, onReconnect: () => void): void;
}
