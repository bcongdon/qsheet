// The Markdown version of a response, for agents that would rather read than parse.
import { schemas } from '../blocks/schemas.ts';
import type { Summary } from '../core/block.ts';
import type { Annotation, AnswerField, CanvasMeta, CanvasResponse } from '../core/types.ts';

const code = (value: unknown): string =>
  '`' + (typeof value === 'string' ? value : JSON.stringify(value)) + '`';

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
      const isDefault = field.source === 'ai_default' && !note;
      const section = isDefault ? defaults : changed;
      section.push(`- ${label}: ${code(field.value)}${describeSource(field)}${suffix}`);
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
