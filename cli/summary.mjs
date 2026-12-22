const fmt = (v) => '`' + (typeof v === 'string' ? v : JSON.stringify(v)) + '`';
export function markdownSummary(response, meta = {}, file = '') {
  if (!response) return 'No submission yet.\n';
  const changed = [],
    defaults = [];
  function field(id, answer, note = '') {
    if (!answer) return;
    const line = `- ${id}: ${fmt(answer.value)}${answer.source === 'user_override' ? ` (overrode AI default ${fmt(answer.ai_default)})` : answer.source === 'ai_default' ? ` (${answer.untouched ? 'untouched' : 'confirmed'})` : ''}${note ? ` — Note: ${JSON.stringify(note)}` : ''}`;
    (answer.source === 'ai_default' && !note ? defaults : changed).push(line);
  }
  for (const [id, b] of Object.entries(response.blocks || {})) {
    if (b.type === 'triage')
      for (const [row, r] of Object.entries(b.rows))
        field(`${fmt(id)} / ${fmt(row)}`, r.action, r.note?.value);
    else {
      field(fmt(id) + (b.layout === 'matrix' ? ' (matrix)' : ''), b, b.other_text || b.overall_note);
      for (const [key, note] of Object.entries(b.variant_notes || {}))
        if (note) changed.push(`  - Variant ${fmt(key)}: ${JSON.stringify(note)}`);
      for (const [key, note] of Object.entries(b.cell_notes || {}))
        if (note) changed.push(`  - Cell ${fmt(key)}: ${JSON.stringify(note)}`);
    }
  }
  return `<!-- qsheet-response: ${response.canvas_id}@v${response.revision} status=${response.status} -->\n## qsheet Response: ${meta.title || response.canvas_id} (${fmt(response.canvas_id)} v${response.revision})\n\n### Overrides & User Input\n${changed.join('\n') || 'None.'}\n\n### Unchanged AI Defaults\n${defaults.join('\n') || 'None.'}\n\n### Inline Annotations (${response.annotations?.length || 0})\n${(response.annotations || []).map((a) => `- ${fmt('[' + (a.tag || 'comment') + ']')} ${fmt(a.block_id)}${a.quote ? ' (' + JSON.stringify(a.quote) + ')' : ''}: ${a.comment}`).join('\n') || 'None.'}${response.general_note ? '\n\nGeneral note: ' + response.general_note : ''}\n\nFull JSON: ${fmt(file)}\n`;
}
