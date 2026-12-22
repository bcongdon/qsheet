import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { parseDocument, hash, canonical } from './dsl-parser.mjs';

export function atomicWrite(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(
      tmp,
      typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n',
    );
    fs.renameSync(tmp, target);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
}
const readJSON = (file, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
};
const forbidden = (message) => Object.assign(new Error(message), { statusCode: 403 });
export function jailedPath(root, relative) {
  let name;
  try {
    name = decodeURIComponent(relative);
  } catch {
    throw forbidden('Invalid asset path');
  }
  if (name.includes('\0') || name.split(/[\\/]/).includes('..') || path.isAbsolute(name))
    throw forbidden('Asset path is outside assetRoot');
  const jail = fs.realpathSync(root),
    candidate = fs.realpathSync(path.resolve(jail, name));
  if (candidate !== jail && !candidate.startsWith(jail + path.sep))
    throw forbidden('Asset symlink escapes assetRoot');
  return candidate;
}
function randomId() {
  // The specified 16-character base32 wire format carries 80 random bits.
  const bytes = randomBytes(12),
    alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let bits = 0,
    acc = 0,
    output = '';
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5 && output.length < 16) {
      bits -= 5;
      output += alphabet[(acc >>> bits) & 31];
    }
  }
  return 'g_' + output;
}
const exact = (v) =>
  Array.isArray(v)
    ? '[' + v.map(exact).join(',') + ']'
    : v && typeof v === 'object'
      ? '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + exact(v[k]))
          .join(',') +
        '}'
      : JSON.stringify(v);
const equal = (a, b) => exact(a) === exact(b);
export function answerField(value, defaultValue, untouched = true) {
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
                  action: answerField(row.default ?? (block.selection === 'multi' ? [] : null), row.default),
                  note: answerField('', undefined),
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
          ...answerField(value, block.default),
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
function validValue(block, value) {
  if (value === null || value === undefined) return true;
  if (block.type === 'draft') return typeof value === 'string';
  if (block.type === 'html') {
    try {
      return Buffer.byteLength(JSON.stringify(value)) <= 65536;
    } catch {
      return false;
    }
  }
  const domain =
    block.type === 'triage'
      ? block.actions.map((a) => a.value)
      : block.type === 'gallery'
        ? block.variants.map((v) => v.id)
        : block.options.map((o) => o.value).concat(block.allow_other ? ['other'] : []);
  const multi = block.type === 'triage' ? block.selection === 'multi' : block.mode === 'multi';
  return multi
    ? Array.isArray(value) && new Set(value).size === value.length && value.every((v) => domain.includes(v))
    : !Array.isArray(value) && domain.includes(value);
}
function preserve(oldUnit, newUnit, prior, fresh, valid, revision) {
  if (!prior) return fresh;
  if (oldUnit.sig === newUnit.sig) {
    if (!['user_override', 'user_input'].includes(prior.source)) return fresh;
    return {
      ...fresh,
      ...prior,
      ...answerField(prior.value, newUnit.default, prior.untouched),
      carried_from_revision: revision,
    };
  }
  if (!valid(prior.value))
    return { ...fresh, ...answerField(null, newUnit.default, false), needs_review: true };
  return {
    ...fresh,
    ...prior,
    ...answerField(prior.value, newUnit.default, prior.untouched),
    needs_review: true,
    carried_from_revision: revision,
  };
}
export function mergeAnswers(oldDocument, newDocument, prior = {}, revision = 1) {
  const output = initialBlocks(newDocument);
  for (const block of newDocument.blocks) {
    const old = oldDocument.blocks.find((b) => b.id === block.id && b.type === block.type),
      existing = prior.blocks?.[block.id] ?? prior[block.id];
    if (!old || !existing) continue;
    if (block.type === 'triage') {
      for (const row of block.rows) {
        const oldRow = old.rows.find((r) => r.id === row.id),
          oldAnswer = existing.rows?.[row.id];
        if (oldRow && oldAnswer) {
          output[block.id].rows[row.id].action = preserve(
            oldRow,
            row,
            oldAnswer.action,
            output[block.id].rows[row.id].action,
            (v) => validValue(block, v),
            revision,
          );
          output[block.id].rows[row.id].note = { ...output[block.id].rows[row.id].note, ...oldAnswer.note };
        }
      }
    } else {
      output[block.id] = preserve(
        old,
        block,
        existing,
        output[block.id],
        (v) => validValue(block, v),
        revision,
      );
      if (block.type === 'gallery') {
        const ids = new Set(block.variants.map((v) => v.id)),
          rows = new Set((block.rows || []).map((r) => r.id));
        output[block.id].variant_notes = Object.fromEntries(
          Object.entries(existing.variant_notes || {}).filter(([k]) => ids.has(k)),
        );
        if (block.rows)
          output[block.id].cell_notes = Object.fromEntries(
            Object.entries(existing.cell_notes || {}).filter(([k]) => {
              const [v, r] = k.split(':');
              return ids.has(v) && rows.has(r);
            }),
          );
      }
    }
  }
  return output;
}

// Myers shortest-edit-path diff, with path reconstruction. Inputs are prose blocks.
export function myersDiff(before, after) {
  const n = before.length,
    m = after.length,
    trace = [],
    v = new Map([[1, 0]]);
  let depth;
  outer: for (let d = 0; d <= n + m; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && (v.get(k - 1) ?? -Infinity) < (v.get(k + 1) ?? -Infinity))
          ? (v.get(k + 1) ?? 0)
          : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && before[x].markdown === after[y].markdown) {
        x++;
        y++;
      }
      v.set(k, x);
      if (x >= n && y >= m) {
        depth = d;
        break outer;
      }
    }
  }
  let x = n,
    y = m,
    edits = [];
  for (let d = depth; d >= 0; d--) {
    const vv = trace[d],
      k = x - y;
    const prevK =
      k === -d || (k !== d && (vv.get(k - 1) ?? -Infinity) < (vv.get(k + 1) ?? -Infinity)) ? k + 1 : k - 1;
    const prevX = vv.get(prevK) ?? 0,
      prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      edits.push({ ...after[y - 1], type: 'unchanged' });
      x--;
      y--;
    }
    if (d === 0) break;
    if (x === prevX) {
      edits.push({ ...after[y - 1], type: 'added' });
      y--;
    } else {
      edits.push({ ...before[x - 1], type: 'removed' });
      x--;
    }
  }
  return edits.reverse();
}
const external = (src) => /^(?:https?:|data:|blob:)/i.test(src);
export function imageReferences(document) {
  const refs = [];
  for (const s of document.prose) {
    for (const match of s.markdown.matchAll(
      /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g,
    ))
      refs.push(match[1] || match[2]);
  }
  for (const block of document.blocks.filter((b) => b.type === 'gallery'))
    for (const v of block.variants) refs.push(...(block.rows ? Object.values(v.images) : [v.src]));
  return [...new Set(refs)];
}
function rewritten(document, map) {
  const doc = structuredClone(document);
  for (const s of doc.segments)
    if (s.type === 'prose')
      s.markdown = s.markdown.replace(/(!\[[^\]]*\]\(\s*)(?:<([^>]+)>|([^\s)]+))/g, (all, prefix, a, b) =>
        map[a || b] ? prefix + '<' + map[a || b] + '>' : all,
      );
  doc.prose = doc.segments.filter((s) => s.type === 'prose');
  for (const block of doc.blocks.filter((b) => b.type === 'gallery'))
    for (const v of block.variants)
      if (block.rows)
        for (const key of Object.keys(v.images)) v.images[key] = map[v.images[key]] || v.images[key];
      else v.src = map[v.src] || v.src;
  return doc;
}
function inboxSummary(document, options, previous) {
  const summary = options.summary ?? document.frontmatter.summary;
  if (typeof summary === 'string' && summary.trim()) return { summary, summaryAuthored: true };
  if (summary === undefined && previous) {
    // Older stores have no authorship flag. Their generated summary was the list of block types.
    const { meta, document: old } = previous;
    const legacy = [...new Set(old.blocks.map((block) => block.type))].join(' · ');
    if (meta.summaryAuthored ?? (old.frontmatter.summary || meta.summary !== legacy)) {
      return { summary: meta.summary, summaryAuthored: true };
    }
  }
  for (const block of document.blocks) {
    for (const text of [block.prompt, block.title]) {
      if (typeof text === 'string' && text.trim()) return { summary: text.trim(), summaryAuthored: false };
    }
  }
  return { summary: '', summaryAuthored: false };
}

export class Store {
  constructor(
    root = process.env.QSHEET_DIR ||
      path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state'), 'qsheet'),
  ) {
    this.root = path.resolve(root);
    fs.mkdirSync(path.join(this.root, 'canvases'), { recursive: true });
  }
  dir(id) {
    if (!/^g_[a-z2-7]{16}$/.test(id))
      throw Object.assign(new Error('Invalid canvas ID'), { statusCode: 400 });
    return path.join(this.root, 'canvases', id);
  }
  config() {
    return readJSON(path.join(this.root, 'config.json'), {});
  }
  assets(id, document, options = {}) {
    const root = fs.realpathSync(
      path.resolve(
        options.assetRoot ||
          path.dirname(options.sourcePath || options.file || path.join(process.cwd(), 'input.md')),
      ),
    );
    const copy = options.copyAssets !== false && !options.noCopyAssets;
    const map = {};
    // Validate every file before copying; a failed publish cannot create a partial revision.
    const files = imageReferences(document)
      .filter((src) => !external(src))
      .map((src) => {
        let file;
        try {
          file = copy ? fs.realpathSync(path.resolve(root, decodeURIComponent(src))) : jailedPath(root, src);
          if (!fs.statSync(file).isFile()) throw new Error('not a file');
        } catch (e) {
          if (e.statusCode === 403) throw e;
          throw new Error(`Missing local image "${src}". Fix the path or provide --asset-root.`);
        }
        return { src, file, bytes: fs.readFileSync(file) };
      });
    for (const { src, file, bytes } of files) {
      if (copy) {
        const name = hash(bytes).slice(0, 12) + '-' + path.basename(file).replace(/[^a-zA-Z0-9_.-]/g, '-');
        const target = path.join(this.dir(id), 'assets', name);
        if (!fs.existsSync(target)) atomicWrite(target, bytes);
        map[src] = `/c/${id}/assets/${name}`;
      } else map[src] = `/c/${id}/files/${src.split('/').map(encodeURIComponent).join('/')}`;
    }
    return { map, assetRoot: root, copyAssets: copy };
  }
  create(markdown, options = {}) {
    const document = parseDocument(markdown),
      id = randomId();
    const assets = this.assets(id, document, options),
      fm = document.frontmatter,
      now = new Date().toISOString();
    const meta = {
      id,
      slug: fm.id,
      title:
        options.title ||
        fm.title ||
        document.prose.find((p) => p.kind === 'heading')?.markdown.replace(/^#+\s*/, '') ||
        'Untitled',
      session: options.session ?? fm.session,
      harness: fm.harness,
      ...inboxSummary(document, options),
      mode: options.mode || fm.mode || 'interactive',
      cwd: process.cwd(),
      status: 'pending',
      currentRev: 1,
      assetRoot: assets.assetRoot,
      copyAssets: assets.copyAssets,
      tags: options.tags || fm.tags || [],
      safeHtml: options.safeHtml ?? process.env.QSHEET_SAFE_HTML === '1',
      createdAt: now,
      updatedAt: now,
    };
    fs.mkdirSync(path.join(this.dir(id), 'submissions'), { recursive: true });
    atomicWrite(path.join(this.dir(id), 'revisions/v1.md'), markdown);
    atomicWrite(path.join(this.dir(id), 'revisions/v1.assets.json'), assets.map);
    atomicWrite(path.join(this.dir(id), 'latest.md'), markdown);
    atomicWrite(path.join(this.dir(id), 'meta.json'), meta);
    return this.get(id);
  }
  update(id, markdown, options = {}) {
    const previous = this.get(id),
      document = parseDocument(markdown),
      rev = previous.meta.currentRev + 1;
    const assetOptions = { ...options };
    if (!options.sourcePath && !options.assetRoot) assetOptions.assetRoot = previous.meta.assetRoot;
    if (options.copyAssets === undefined && !options.noCopyAssets)
      assetOptions.copyAssets = previous.meta.copyAssets;
    const assets = this.assets(id, document, assetOptions);
    const draft = previous.draft || previous.submission || {};
    const oldRaw = parseDocument(previous.markdown);
    const blocks = mergeAnswers(oldRaw, document, draft, rev - 1);
    const annotations = (draft.annotations || []).map((a) => {
      const old = oldRaw.prose.find((s) => s.block_id === a.block_id),
        target =
          document.prose.find(
            (s) => s.block_id === a.block_id && (!a.quote || s.markdown.includes(a.quote)),
          ) || document.prose.find((s) => a.quote && s.markdown.includes(a.quote));
      return {
        ...a,
        ...(target ? { block_id: target.block_id, heading_path: target.heading_path } : {}),
        ...(old?.markdown !== target?.markdown ? { needs_review: true, edited_in_revision: rev } : {}),
      };
    });
    const diff = {
      from: rev - 1,
      to: rev,
      note: options.note || '',
      prose: myersDiff(oldRaw.prose, document.prose),
      blocks: document.blocks.map((b) => ({
        id: b.id,
        sig: b.sig,
        previous_sig: oldRaw.blocks.find((o) => o.id === b.id)?.sig,
      })),
      // Answers this revision put up for review, kept apart from the draft so the browser can restore them after a reset.
      review: Object.entries(blocks).flatMap(([id, b]) =>
        b.type === 'triage'
          ? Object.entries(b.rows)
              .filter(([, r]) => r.action.needs_review)
              .map(([row]) => `${id}/${row}`)
          : b.needs_review
            ? [id]
            : [],
      ),
    };
    atomicWrite(path.join(this.dir(id), `revisions/v${rev}.md`), markdown);
    atomicWrite(path.join(this.dir(id), `revisions/v${rev}.assets.json`), assets.map);
    atomicWrite(path.join(this.dir(id), `revisions/v${rev}.diff.json`), diff);
    atomicWrite(path.join(this.dir(id), `revisions/v${rev - 1}.draft.json`), draft);
    atomicWrite(path.join(this.dir(id), 'draft.json'), {
      rev,
      updatedAt: new Date().toISOString(),
      blocks,
      annotations,
      general_note: draft.general_note || '',
    });
    atomicWrite(path.join(this.dir(id), 'latest.md'), markdown);
    const meta = {
      ...previous.meta,
      currentRev: rev,
      status: 'pending',
      updatedAt: new Date().toISOString(),
      assetRoot: assets.assetRoot,
      copyAssets: assets.copyAssets,
    };
    Object.assign(meta, inboxSummary(document, options, previous));
    for (const key of ['title', 'session', 'mode', 'tags', 'harness'])
      if (options[key] !== undefined || document.frontmatter[key] !== undefined)
        meta[key] = options[key] ?? document.frontmatter[key];
    atomicWrite(path.join(this.dir(id), 'meta.json'), meta);
    return this.get(id);
  }
  get(id, { rev } = {}) {
    const dir = this.dir(id),
      meta = readJSON(path.join(dir, 'meta.json'));
    if (!meta) throw Object.assign(new Error(`Canvas ${id} does not exist`), { statusCode: 404 });
    const requested = !rev || rev === 'latest' ? meta.currentRev : Number(rev);
    if (!Number.isInteger(requested) || requested < 1 || requested > meta.currentRev)
      throw Object.assign(new Error('Revision does not exist'), { statusCode: 404 });
    const markdown = fs.readFileSync(path.join(dir, `revisions/v${requested}.md`), 'utf8');
    const document = rewritten(
      parseDocument(markdown),
      readJSON(path.join(dir, `revisions/v${requested}.assets.json`), {}),
    );
    const submission =
      this.submissions(id)
        .filter((s) => s.submission.revision === requested)
        .at(-1)?.submission || null;
    const draft =
      requested === meta.currentRev
        ? readJSON(path.join(dir, 'draft.json'))
        : readJSON(path.join(dir, `revisions/v${requested}.draft.json`));
    return {
      meta,
      document,
      markdown,
      draft,
      submission,
      diff: readJSON(path.join(dir, `revisions/v${requested}.diff.json`)),
      rev: requested,
      readonly: requested !== meta.currentRev,
    };
  }
  list({ status, session } = {}) {
    return fs
      .readdirSync(path.join(this.root, 'canvases'))
      .filter((n) => /^g_[a-z2-7]{16}$/.test(n))
      .map((id) => readJSON(path.join(this.dir(id), 'meta.json')))
      .filter(
        (m) =>
          m && (!status || status === 'all' || m.status === status) && (!session || m.session === session),
      )
      .sort(
        (a, b) =>
          (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );
  }
  saveDraft(id, draft) {
    const current = this.get(id);
    if (draft.rev !== undefined && Number(draft.rev) !== current.meta.currentRev)
      throw Object.assign(new Error('Revision changed; reload before saving'), { statusCode: 409 });
    const saved = { ...draft, rev: current.meta.currentRev, updatedAt: new Date().toISOString() };
    atomicWrite(path.join(this.dir(id), 'draft.json'), saved);
    return saved;
  }
  submissions(id) {
    const dir = path.join(this.dir(id), 'submissions');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((n) => /^v\d+-.*\.json$/.test(n))
      .sort()
      .map((name) => ({
        submission: readJSON(path.join(dir, name)),
        path: path.join(dir, name),
        submissionId: name.slice(0, -5),
      }));
  }
  submit(id, payload) {
    const current = this.get(id),
      revision = payload.revision ?? payload.rev ?? current.meta.currentRev;
    if (revision !== current.meta.currentRev)
      throw Object.assign(new Error('Cannot submit an outdated revision'), { statusCode: 409 });
    const blocks = { ...initialBlocks(current.document), ...payload.blocks };
    for (const block of current.document.blocks) {
      const answer = blocks[block.id];
      if (!answer || answer.type !== block.type)
        throw Object.assign(new Error(`Invalid response for ${block.id}`), { statusCode: 400 });
      if (block.type === 'triage') {
        for (const row of block.rows) {
          const r = answer.rows?.[row.id];
          if (!r || !validValue(block, r.action?.value))
            throw Object.assign(new Error(`Invalid action for ${block.id}/${row.id}`), { statusCode: 400 });
          if (!r.note || typeof r.note.value !== 'string')
            throw Object.assign(new Error(`Invalid note for ${block.id}/${row.id}`), { statusCode: 400 });
          r.action = {
            ...r.action,
            ...answerField(r.action.value, row.default, r.action.untouched === true),
          };
          r.note = { ...r.note, ...answerField(r.note.value, undefined, r.note.untouched === true) };
        }
        if (Object.keys(answer.rows).some((key) => !block.rows.some((r) => r.id === key)))
          throw Object.assign(new Error(`Unknown response row in ${block.id}`), { statusCode: 400 });
      } else if (!validValue(block, answer.value))
        throw Object.assign(new Error(`Invalid response value for ${block.id}`), { statusCode: 400 });
      if (block.type !== 'triage')
        Object.assign(answer, answerField(answer.value, block.default, answer.untouched === true));
      if (block.type === 'draft') answer.edited = !equal(answer.value, block.default ?? '');
      if (block.type === 'html' && Buffer.byteLength(JSON.stringify(answer)) > 65536)
        throw Object.assign(new Error('HTML payload exceeds 64 KB'), { statusCode: 400 });
    }
    for (const key of Object.keys(blocks))
      if (!current.document.blocks.some((b) => b.id === key))
        throw Object.assign(new Error(`Unknown response block ${key}`), { statusCode: 400 });
    const fields = Object.values(blocks).flatMap((b) =>
      b.type === 'triage' ? Object.values(b.rows).flatMap((r) => [r.action, r.note]) : [b],
    );
    const annotations = payload.annotations || [],
      now = new Date().toISOString();
    if (
      !Array.isArray(annotations) ||
      annotations.some(
        (a) =>
          !a ||
          typeof a.id !== 'string' ||
          typeof a.block_id !== 'string' ||
          typeof a.comment !== 'string' ||
          !Array.isArray(a.heading_path),
      )
    )
      throw Object.assign(new Error('Invalid inline annotations'), { statusCode: 400 });
    if (payload.general_note !== undefined && typeof payload.general_note !== 'string')
      throw Object.assign(new Error('Invalid general note'), { statusCode: 400 });
    const submission = {
      schema_version: '1.0',
      canvas_id: id,
      ...(current.meta.slug ? { slug: current.meta.slug } : {}),
      ...(current.meta.session ? { session: current.meta.session } : {}),
      revision,
      status: payload.status || 'submitted',
      submitted_at: now,
      duration_ms: Math.max(0, Number(payload.duration_ms) || 0),
      summary_stats: {
        total_fields: fields.length,
        ai_default_untouched: fields.filter((f) => f.source === 'ai_default' && f.untouched).length,
        ai_default_confirmed: fields.filter((f) => f.source === 'ai_default' && !f.untouched).length,
        user_overrides: fields.filter((f) => f.source === 'user_override').length,
        user_inputs: fields.filter((f) => f.source === 'user_input' && !f.untouched).length,
        annotations: annotations.length,
      },
      blocks,
      annotations,
      general_note: payload.general_note || '',
    };
    if (!['submitted', 'cancelled', 'timeout'].includes(submission.status))
      throw Object.assign(new Error('Invalid response status'), { statusCode: 400 });
    const submissionId = `v${revision}-${now.replace(/[-:.]/g, '')}-${randomBytes(3).toString('hex')}`;
    const target = path.join(this.dir(id), 'submissions', submissionId + '.json');
    atomicWrite(target, submission);
    if (submission.status === 'submitted') {
      try {
        fs.unlinkSync(path.join(this.dir(id), 'draft.json'));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    atomicWrite(path.join(this.dir(id), 'meta.json'), {
      ...current.meta,
      status: submission.status,
      updatedAt: now,
    });
    return { submission, path: target, submissionId };
  }
  reopen(id) {
    const current = this.get(id);
    if (current.meta.status !== 'cancelled')
      throw Object.assign(new Error('Only a dismissed canvas can be reopened'), { statusCode: 409 });
    const meta = { ...current.meta, status: 'pending', updatedAt: new Date().toISOString() };
    atomicWrite(path.join(this.dir(id), 'meta.json'), meta);
    return meta;
  }
  archive(id) {
    const meta = { ...this.get(id).meta, status: 'archived', updatedAt: new Date().toISOString() };
    atomicWrite(path.join(this.dir(id), 'meta.json'), meta);
    return meta;
  }
}
