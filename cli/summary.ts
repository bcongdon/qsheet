// The Markdown version of a response, for agents that would rather read than parse.
import { schemas } from '../blocks/schemas.ts';
import type { Summary } from '../core/block.ts';
import type { Annotation, AnswerField, CanvasMeta, CanvasResponse } from '../core/types.ts';

const code = (value: unknown): string =>
  '`' + (typeof value === 'string' ? value : JSON.stringify(value)) + '`';

/** How a line ends, and whether it only repeats what the agent suggested. */
interface Provenance {
  text: string;
  isDefault: boolean;
}

/**
 * Who chose what in a several-answer field that has or had suggestions, else null. A suggestion nobody clicked is
 * submitted along with the user's picks, so the value alone would pass it off as one of them.
 */
function describePicks({
  value,
  untouched,
  confirmed,
  ai_default: suggestion,
  carried_from_revision: carriedFrom,
}: AnswerField): Provenance | null {
  // Only a several-answer field has `confirmed`. A ranking's value is a list too, but not a list of picks.
  if (untouched || !Array.isArray(value) || !Array.isArray(confirmed)) return null;
  const suggested: unknown[] = Array.isArray(suggestion) ? suggestion : [];
  const clicked = value.filter((item) => confirmed.includes(item));
  // Not looked up in `suggested`: after a revision these can be from an earlier suggestion.
  const notClicked = value.filter((item) => !confirmed.includes(item));
  const missing = suggested.filter((item) => !value.includes(item));
  if (!suggested.length && !notClicked.length) return null;

  const isAsSuggested = !missing.length && value.length === suggested.length;
  if (isAsSuggested && !notClicked.length) return { text: ' (confirmed)', isDefault: true };
  // The agent may have suggested these after the user answered, and then nobody removed them.
  const missingLabel = carriedFrom === undefined ? 'user removed' : 'suggested, but not in the answer';
  const parts = [
    clicked.length && `user clicked: ${code(clicked)}`,
    missing.length && `${missingLabel}: ${code(missing)}`,
    notClicked.length && `only suggested, not clicked: ${code(notClicked)}`,
  ];
  return { text: ` — ${parts.filter(Boolean).join('; ')}`, isDefault: isAsSuggested && !clicked.length };
}

function describeSource(field: AnswerField): string {
  if (field.source === 'user_override') return ` (overrode AI default ${code(field.ai_default)})`;
  if (field.source === 'ai_default') return field.untouched ? ' (untouched)' : ' (confirmed)';
  return '';
}

/** What a block's `summarize` writes with. Lines sort themselves into what the user changed and what they left. */
function createSummary(): Summary & { changed: string[]; defaults: string[] } {
  const changed: string[] = [];
  const defaults: string[] = [];
  return {
    changed,
    defaults,
    code,
    answer(label, field, note) {
      if (!field) return;
      const suffix = note ? ` — Note: ${JSON.stringify(note)}` : '';
      const { text, isDefault } = describePicks(field) ?? {
        text: describeSource(field),
        isDefault: field.source === 'ai_default',
      };
      const section = isDefault && !note ? defaults : changed;
      section.push(`- ${label}: ${code(field.value)}${text}${suffix}`);
    },
    note(label, text) {
      if (text) changed.push(`  - ${label}: ${JSON.stringify(text)}`);
    },
  };
}

function describeAnnotation({ tag, block_id: blockId, quote, comment }: Annotation): string {
  const quoted = quote ? ` (${JSON.stringify(quote)})` : '';
  return `- ${code(`[${tag || 'comment'}]`)} ${code(blockId)}${quoted}: ${comment}`;
}

export function markdownSummary(
  response: CanvasResponse | null,
  meta: Partial<CanvasMeta> = {},
  file = '',
): string {
  if (!response) return 'No submission yet.\n';
  const { canvas_id: id, revision, status, general_note: generalNote } = response;
  const summary = createSummary();
  for (const [blockId, answer] of Object.entries(response.blocks || {})) {
    schemas[answer.type].summarize(blockId, answer, summary);
    if (answer.note) summary.changed.push(`- Note on ${code(blockId)}: ${JSON.stringify(answer.note)}`);
  }
  const annotations = (response.annotations || []).map(describeAnnotation);
  const list = (lines: string[]) => lines.join('\n') || 'None.';
  return `<!-- qsheet-response: ${id}@v${revision} status=${status} -->
## qsheet Response: ${meta.title || id} (${code(id)} v${revision})

### Overrides & User Input
${list(summary.changed)}

### Unchanged AI Defaults
${list(summary.defaults)}

### Inline Annotations (${annotations.length})
${list(annotations)}${generalNote ? `\n\nGeneral note: ${generalNote}` : ''}

Full JSON: ${code(file)}
`;
}
