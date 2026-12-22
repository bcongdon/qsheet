// Browser-side form state mirrors the on-disk QsheetResponse contract.
const canonical = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
export const equal = (a, b) => canonical(a) === canonical(b);
export function field(value, defaultValue, untouched = true) {
  const hasDefault = defaultValue !== undefined;
  return {
    value: value ?? null,
    source: hasDefault ? (equal(value, defaultValue) ? 'ai_default' : 'user_override') : 'user_input',
    untouched,
    ...(hasDefault ? { ai_default: defaultValue } : {}),
  };
}
export function initialBlocks(document) {
  return Object.fromEntries(
    document.blocks.map((block) => {
      if (block.type === 'triage')
        return [
          block.id,
          {
            type: 'triage',
            rows: Object.fromEntries(
              block.rows.map((row) => [
                row.id,
                {
                  action: field(row.default ?? (block.selection === 'multi' ? [] : null), row.default),
                  note: field('', undefined),
                },
              ]),
            ),
          },
        ];
      const value = block.default ?? (block.type === 'draft' ? '' : block.mode === 'multi' ? [] : null);
      return [
        block.id,
        {
          type: block.type,
          ...field(value, block.default),
          ...(block.type === 'draft' ? { edited: false } : {}),
          ...(block.type === 'gallery'
            ? {
                layout: block.rows ? 'matrix' : 'grid',
                variant_notes: {},
                ...(block.rows ? { cell_notes: {} } : {}),
                overall_note: '',
              }
            : {}),
        },
      ];
    }),
  );
}
export function createModel(boot, restored) {
  const blocks = initialBlocks(boot.document);
  for (const block of boot.document.blocks)
    if (restored?.blocks?.[block.id]?.type === block.type)
      blocks[block.id] = structuredClone(restored.blocks[block.id]);
  return {
    blocks,
    annotations: structuredClone(restored?.annotations || []),
    general_note: restored?.general_note || '',
    rev: boot.rev || boot.meta.currentRev,
  };
}
// The answers a revision flagged for review: from the server's revision diff when it lists them, else from the answers as loaded.
export function arrivedReviewFlags(boot, model) {
  const listed = boot.diff?.review;
  if (!Array.isArray(listed)) return reviewFlags(model);
  const flags = {};
  for (const key of listed) {
    const [id, row] = key.split('/');
    if (row === undefined) flags[id] = true;
    else (flags[id] ||= { rows: {} }).rows[row] = true;
  }
  return flags;
}
export function reviewFlags(model) {
  return Object.fromEntries(
    Object.entries(model.blocks).map(([id, block]) => [
      id,
      block.type === 'triage'
        ? {
            rows: Object.fromEntries(
              Object.entries(block.rows).map(([row, a]) => [row, !!a.action.needs_review]),
            ),
          }
        : !!block.needs_review,
    ]),
  );
}
export function applyReviewFlags(model, flags) {
  for (const [id, block] of Object.entries(model.blocks)) {
    const flag = flags?.[id];
    if (flag === undefined) continue;
    if (block.type === 'triage') {
      for (const [row, a] of Object.entries(block.rows)) if (flag.rows?.[row]) a.action.needs_review = true;
    } else if (flag) block.needs_review = true;
  }
  return model;
}
export function fields(model) {
  return Object.values(model.blocks).flatMap((block) =>
    block.type === 'triage' ? Object.values(block.rows).flatMap((row) => [row.action, row.note]) : [block],
  );
}
export function stats(model) {
  const answers = fields(model);
  return {
    total_fields: answers.length,
    ai_default_untouched: answers.filter((f) => f.source === 'ai_default' && f.untouched).length,
    ai_default_confirmed: answers.filter((f) => f.source === 'ai_default' && !f.untouched).length,
    user_overrides: answers.filter((f) => f.source === 'user_override').length,
    user_inputs: answers.filter((f) => f.source === 'user_input' && !f.untouched).length,
    annotations: model.annotations.length,
  };
}
export function response(boot, model, started, status = 'submitted') {
  return {
    schema_version: '1.0',
    canvas_id: boot.meta.id,
    ...(boot.meta.slug ? { slug: boot.meta.slug } : {}),
    ...(boot.meta.session ? { session: boot.meta.session } : {}),
    revision: model.rev,
    status,
    submitted_at: new Date().toISOString(),
    duration_ms: Math.max(0, Date.now() - started),
    summary_stats: stats(model),
    blocks: structuredClone(model.blocks),
    annotations: structuredClone(model.annotations),
    general_note: model.general_note,
  };
}
export function missingRequired(document, model) {
  const empty = (value) =>
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
  return document.blocks
    .filter(
      (block) =>
        (block.required ?? (block.type === 'choice' && block.mode !== 'multi')) &&
        empty(model.blocks[block.id]?.value),
    )
    .map((block) => block.id);
}
