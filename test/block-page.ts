// What the tests in blocks/<type>/ share: one block on a page, its answer, and that answer after a revision.
import { parseDocument } from '../cli/dsl-parser.ts';
import { reviseDraft } from '../cli/revisions.ts';
import { markdownSummary } from '../cli/summary.ts';
import { initialBlocks } from '../core/form.ts';
import type { Answer, Block, CanvasResponse } from '../core/types.ts';
import { answerAs } from './answer-as.ts';
import { browserFixture, type Cleanup } from './browser-helper.ts';

export const pageWith = (type: string, body: string) => `\`\`\`\`qsheet:${type}\n${body}\n\`\`\`\`\n`;

export const blockFrom = <B extends Block>(type: string, body: string) =>
  parseDocument(pageWith(type, body)).blocks[0] as B;

/** The answer a page starts with. */
export const initialAnswer = <A extends Answer>(type: string, body: string): A => {
  const document = parseDocument(pageWith(type, body));
  return answerAs<A>({ blocks: initialBlocks(document) }, document.blocks[0].id);
};

/** What is left of `answer` once the agent has changed the block from `before` to `after`. */
export function reviseAnswer<A extends Answer>(type: string, before: string, after: string, answer: A): A {
  const [oldDocument, document] = [before, after].map((body) => parseDocument(pageWith(type, body)));
  const { id } = document.blocks[0];
  const { draft } = reviseDraft({ oldDocument, document, saved: { blocks: { [id]: answer } }, revision: 2 });
  return answerAs<A>(draft, id);
}

/** The Markdown an agent reads for one answer. */
export const summaryOf = (id: string, answer: Answer) =>
  markdownSummary({ blocks: { [id]: answer }, annotations: [] } as unknown as CanvasResponse);

/** A page with one block open in Chrome. `saved` waits for a save and returns the answer. */
export async function openBlock<A extends Answer>(t: Cleanup, type: string, body: string) {
  const fixture = await browserFixture(t, { source: pageWith(type, body) });
  const { page, store, c } = fixture;
  const { id } = c.document.blocks[0];
  page.setDefaultTimeout(8000);
  return {
    ...fixture,
    block: page.locator(`[data-block-id="${id}"]`),
    async saved() {
      await page.waitForTimeout(100);
      await page.waitForFunction(() =>
        document.querySelector('.footer-status')!.textContent.startsWith('Saved'),
      );
      return answerAs<A>(store.get(c.meta.id).draft!, id);
    },
    /** Submits and returns what the agent gets. */
    async submitted() {
      await page.keyboard.press('Meta+Enter');
      await page.locator('.sheet.is-readonly').waitFor();
      return answerAs<A>(store.get(c.meta.id).submission!, id);
    },
  };
}
