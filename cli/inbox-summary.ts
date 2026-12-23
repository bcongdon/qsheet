import type { Block, CanvasDocument, CanvasMeta } from '../core/types.ts';

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** A question that may carry the words the Inbox falls back on. */
interface Question extends Block {
  prompt?: unknown;
  title?: unknown;
}

type Authored = Pick<CanvasDocument, 'frontmatter'> & { blocks: Question[] };

/** An earlier revision's meta and document. */
interface Earlier {
  meta: CanvasMeta;
  document: Authored;
}

/** Whether a canvas's stored summary was written by its author rather than taken from its first question. */
function wasAuthored({ meta, document }: Earlier): boolean {
  if (meta.summaryAuthored !== undefined) return meta.summaryAuthored;
  // Older stores have no authorship flag. Their generated summary was the list of block types.
  const generated = [...new Set(document.blocks.map((block) => block.type))].join(' · ');
  return !!document.frontmatter.summary || meta.summary !== generated;
}

/**
 * The line shown under a canvas's title in the Inbox: what the author wrote, now or in an earlier revision, else
 * the first question. An empty summary goes back to the question.
 */
export function inboxSummary(
  document: Authored,
  options: { summary?: string },
  previous?: Earlier,
): { summary: string; summaryAuthored: boolean } {
  const summary = options.summary ?? document.frontmatter.summary;
  if (isText(summary)) return { summary, summaryAuthored: true };
  if (summary === undefined && previous && wasAuthored(previous))
    return { summary: previous.meta.summary, summaryAuthored: true };
  const question = document.blocks.flatMap((block) => [block.prompt, block.title]).find(isText);
  return { summary: question?.trim() ?? '', summaryAuthored: false };
}
