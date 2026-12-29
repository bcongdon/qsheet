// The line under a row: the agent's rationale, which opens on request, and the user's note.
import { el, button } from '../../web/src/dom.ts';
import type { RowNote } from '../../web/src/row-note.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { inlineMarkdown } from './cells.ts';

export interface Rationale {
  link: HTMLElement;
  body: HTMLElement;
  toggle(): void;
}

/** The agent's reasoning: a link that shows or hides `body`. */
export function createRationale(text: string, ctx: ViewContext): Rationale {
  const body = inlineMarkdown(text, ctx, 'rationale-body');
  body.hidden = true;
  const link = button('Rationale', toggle, 'rationale-toggle');
  link.setAttribute('aria-expanded', 'false');

  function toggle() {
    body.hidden = !body.hidden;
    link.setAttribute('aria-expanded', String(!body.hidden));
  }
  return { link, body, toggle };
}

/** Rationale and the note keep their places on one line; the rationale's text opens on its own line below. */
export function extrasLine(rationale: Rationale | null, note: RowNote | null): HTMLElement[] {
  const line = el('div', 'row-aux');
  if (rationale) line.append(rationale.link);
  if (note) line.append(note.slot);
  return rationale ? [line, rationale.body] : [line];
}
