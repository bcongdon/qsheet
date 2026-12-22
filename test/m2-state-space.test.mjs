// State-space test for the canvas UI, using tear's property engine (@anomaly/tear/pbt) under node:test.
// Each case is a generated sequence of user actions (pick an option, type a note, switch a filter, reset,
// reload) run in real Chrome against a fresh revised canvas. After every step the page is checked against
// invariants that must hold in any state. Failures shrink to the shortest action sequence and print a
// replay token: PBT_REPLAY=tpbt2_… node --test test/m2-state-space.test.mjs
// More cases: PBT_PROFILE=browser-nightly (400) or PBT_MAX_RUNS=N.
import { after } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import { gen, property, registerProfile } from '../web/node_modules/@anomaly/tear/dist/pbt/index.js';
import { propTest } from '../web/node_modules/@anomaly/tear/dist/pbt/adapters/node/index.js';
import { Store, initialBlocks } from '../cli/store.mjs';
import { startDaemon } from '../cli/daemon.mjs';

// v1 is answered, then v2 changes some prompts and rows, so the page opens with a mix of
// carried answers, untouched suggestions and answers flagged for review.
const V1 = `---
title: State space fixture
---
\`\`\`qsheet:triage
id: list
title: Errands
columns:
  - { key: what, label: What }
  - { key: who, label: Who, type: badge }
actions:
  - { value: go, label: Go }
  - { value: skip, label: Skip }
rows:
  - { id: a, group: Today, cells: { what: "Library books", who: me }, default: go, rationale: "Overdue." }
  - { id: b, group: Today, cells: { what: "Dry cleaning", who: you }, default: skip }
  - { id: c, group: Later, cells: { what: "Parking permit", who: me } }
\`\`\`

\`\`\`qsheet:triage
id: matrix
title: Slots
layout: matrix
columns:
  - { key: task, label: Task }
actions:
  - { value: early, label: Early }
  - { value: late, label: Late }
rows:
  - { id: m1, group: Work, cells: { task: "Quarterly update" }, options: { early: "Tue 8am", late: "Thu 3pm" }, default: late }
  - { id: m2, group: Work, cells: { task: "Vendor thread" }, options: { early: "Mon 9am", late: "Fri 4pm" } }
  - { id: m3, group: Home, cells: { task: "Fix the sink" }, options: { early: "Sat", late: "Sun" }, default: early }
\`\`\`

\`\`\`qsheet:triage
id: deps
title: Upgrades
layout: table
columns:
  - { key: n, label: "#", type: number }
  - { key: pkg, label: Package, type: code }
  - { key: change, label: Change }
actions:
  - { value: merge, label: Merge }
  - { value: hold, label: Hold }
rows:
  - { id: d1, group: Runtime, cells: { n: 1, pkg: marked, change: "15 → 16" }, default: merge, detail: "Bug fixes only." }
  - { id: d2, group: Build, cells: { n: 2, pkg: esbuild, change: "0.25 → 0.27" } }
\`\`\`

\`\`\`qsheet:triage
id: channels
title: Channels
layout: matrix
selection: multi
columns:
  - { key: item, label: Announcement }
actions:
  - { value: email, label: Email }
  - { value: chat, label: Chat }
rows:
  - { id: c1, cells: { item: "Release notes" }, options: { email: "Weekly digest with the full list", chat: "Short post" }, default: [chat] }
  - { id: c2, cells: { item: "Outage review" }, options: { email: "To all staff", chat: "Incidents channel" } }
\`\`\`

\`\`\`qsheet:choice
id: timeout
prompt: "Request timeout"
default: t60
allow_other: true
options:
  - { value: t30, label: "30 seconds" }
  - { value: t60, label: "60 seconds" }
\`\`\`

\`\`\`qsheet:choice
id: extras
prompt: "Which checks should run?"
layout: chips
mode: multi
options:
  - { value: lint, label: Lint }
  - { value: smoke, label: Smoke tests }
  - { value: none, label: None }
\`\`\`
`;
const V2 = V1.replace('"Library books"', '"Library books (two overdue)"')
  .replace('"Vendor thread"', '"Vendor thread, reply today"')
  .replace('"Which checks should run?"', '"Which checks should run? (Staging only)"');

const isModified = (a) => !!a && !a.untouched && a.source !== 'ai_default';
const pickOn = (field, value) => ({ value, source: 'user_input', untouched: false });

// Everything the invariants need, read from the page in one pass. The payload drawer's JSON is the app's own model.
function snapshot() {
  const sheet = document.querySelector('.sheet'),
    payload = JSON.parse(document.querySelector('.json-pre')?.textContent || '{}');
  const shown = (node) =>
    !!node &&
    node.checkVisibility({ visibilityProperty: true }) &&
    node.getClientRects().length > 0 &&
    !node.closest('[hidden]');
  const bars = [...sheet.querySelectorAll('.is-overridden,.needs-review')];
  return {
    payload,
    footer: document.querySelector('.footer-status')?.textContent || '',
    transparentSticky: [...sheet.querySelectorAll('*')]
      .filter(
        (n) =>
          getComputedStyle(n).position === 'sticky' &&
          shown(n) &&
          /rgba\(.*,\s*0\)|transparent/.test(getComputedStyle(n).backgroundColor),
      )
      .map((n) => n.tagName + '.' + n.className + ':' + n.textContent.trim().slice(0, 20)),
    monoNotes: [...sheet.querySelectorAll('.note-add,.row-note .note-input')]
      .filter(shown)
      .filter((n) => /mono|menlo|courier|consolas/i.test(getComputedStyle(n).fontFamily)).length,
    nestedBars: bars
      .filter((node) => node.parentElement.closest('.is-overridden,.needs-review'))
      .map((node) => node.className),
    triage: [...sheet.querySelectorAll('.triage-block')].map((block) => ({
      id: block.dataset.blockId,
      rows: [...block.querySelectorAll('.triage-row')].map((row) => ({
        id: row.dataset.rowId,
        shown: shown(row),
        overridden: row.classList.contains('is-overridden'),
        review: row.classList.contains('needs-review'),
        hints: [...row.querySelectorAll('.review-hint')].filter(shown).length,
        noteOpen: shown(row.querySelector('.row-note .note-input')),
        noteFocused: document.activeElement === row.querySelector('.row-note .note-input'),
        checked: Object.fromEntries(
          [...row.querySelectorAll('[data-action]')].map((b) => [
            b.dataset.action,
            b.getAttribute('aria-checked') === 'true',
          ]),
        ),
      })),
      groupsShown: [...block.querySelectorAll('.triage-group-head,.triage-group')].filter(shown).length,
      // Horizontal geometry a pick must not disturb: column edges and each row's action group.
      // Keyed by column index or row id, so a row a filter hides after the pick is not counted as movement.
      geometry: Object.fromEntries(
        [
          ...[...block.querySelectorAll('thead th')].map((n, i) => ['col' + i, n]),
          ...[...block.querySelectorAll('.triage-list .seg-group')].map((n) => [
            'row:' + n.closest('.triage-row').dataset.rowId,
            n,
          ]),
        ]
          .filter(([, n]) => shown(n))
          .map(([k, n]) => {
            const r = n.getBoundingClientRect();
            return [k, [Math.round(r.left * 2) / 2, Math.round(r.width * 2) / 2]];
          }),
      ),
      filters: [...block.querySelectorAll('[data-filter]')].map((b) => ({
        name: b.dataset.filter,
        active: b.getAttribute('aria-pressed') === 'true',
        disabled: b.disabled,
        count: b.querySelector('.filter-count')?.textContent ?? '',
      })),
      tableShown: shown(block.querySelector('.triage-list,.triage-table')),
      emptyShown: shown(block.querySelector('.triage-empty')),
    })),
    choices: [...sheet.querySelectorAll('.choice-block')].map((section) => ({
      id: section.dataset.blockId,
      overridden: section.classList.contains('is-overridden'),
      review: section.classList.contains('needs-review'),
      hints: [...section.querySelectorAll('.review-hint')].filter(shown).length,
      checked: Object.fromEntries(
        [...section.querySelectorAll('[data-value]')].map((b) => [
          b.dataset.value,
          b.getAttribute('aria-checked') === 'true',
        ]),
      ),
    })),
  };
}

// Invariants that hold in every reachable state. Each returns a list of named violations.
function violations(s, arrived) {
  const out = [],
    blocks = s.payload.blocks || {};
  if (s.transparentSticky.length) out.push(`sticky-is-opaque: ${s.transparentSticky.join(' | ')}`);
  if (s.monoNotes) out.push(`notes-use-body-font: ${s.monoNotes} note controls are monospace`);
  if (s.nestedBars.length)
    out.push(`single-bar: a status bar is nested inside another (${s.nestedBars.join(' | ')})`);
  let modified = 0;
  for (const t of s.triage)
    for (const r of t.rows) {
      const a = blocks[t.id]?.rows?.[r.id];
      if (!a) {
        out.push(`payload-row: ${t.id}/${r.id} missing`);
        continue;
      }
      const mod = isModified(a.action) || !!a.note.value;
      modified += isModified(a.action) + (a.note.value ? 1 : 0);
      if (r.overridden !== mod)
        out.push(`row-bar-matches-answer: ${t.id}/${r.id} bar=${r.overridden} modified=${mod}`);
      if (r.review !== !!a.action.needs_review)
        out.push(
          `row-review-matches-answer: ${t.id}/${r.id} bar=${r.review} needs_review=${!!a.action.needs_review}`,
        );
      if (r.shown && r.noteOpen !== (!!a.note.value || r.noteFocused))
        out.push(
          `note-open-iff-text-or-focus: ${t.id}/${r.id} open=${r.noteOpen} note=${JSON.stringify(a.note.value)}`,
        );
      if (r.shown && r.hints !== (a.action.needs_review ? 1 : 0))
        out.push(
          `row-hint-matches-answer: ${t.id}/${r.id} hints=${r.hints} needs_review=${!!a.action.needs_review}`,
        );
      for (const [value, on] of Object.entries(r.checked)) {
        const want = Array.isArray(a.action.value)
          ? a.action.value.includes(value)
          : a.action.value === value;
        if (on !== want)
          out.push(`row-checked-matches-answer: ${t.id}/${r.id}/${value} aria=${on} answer=${want}`);
      }
    }
  for (const t of s.triage) {
    const active = t.filters.find((f) => f.active),
      visible = t.rows.filter((r) => r.shown).length;
    if (!active) {
      out.push(`filter-active: ${t.id} has no active filter`);
      continue;
    }
    if (active.name !== 'All' && String(visible) !== active.count)
      out.push(`filter-count-matches-rows: ${t.id} ${active.name} says ${active.count}, shows ${visible}`);
    for (const f of t.filters)
      if (f.disabled && (f.active || f.count !== '0'))
        out.push(`filter-disabled-only-when-empty: ${t.id} ${f.name} disabled with count ${f.count}`);
    if (visible === 0 && t.tableShown)
      out.push(`no-empty-table: ${t.id} shows a table with no rows under ${active.name}`);
    if (visible === 0 && !t.emptyShown)
      out.push(`empty-state-explains: ${t.id} shows nothing under ${active.name}`);
    if (t.groupsShown > 0 && visible === 0) out.push(`no-orphan-group-heads: ${t.id}`);
  }
  for (const c of s.choices) {
    const a = blocks[c.id];
    if (!a) {
      out.push(`payload-block: ${c.id} missing`);
      continue;
    }
    modified += isModified(a);
    if (c.overridden !== isModified(a))
      out.push(`choice-bar-matches-answer: ${c.id} bar=${c.overridden} modified=${isModified(a)}`);
    if (c.review !== !!a.needs_review)
      out.push(`choice-review-matches-answer: ${c.id} bar=${c.review} needs_review=${!!a.needs_review}`);
    if (c.hints !== (a.needs_review ? 1 : 0))
      out.push(`choice-hint-matches-answer: ${c.id} hints=${c.hints} needs_review=${!!a.needs_review}`);
    for (const [value, on] of Object.entries(c.checked)) {
      const want = Array.isArray(a.value) ? a.value.includes(value) : a.value === value;
      if (on !== want) out.push(`choice-checked-matches-answer: ${c.id}/${value} aria=${on} answer=${want}`);
    }
  }
  const footer = Number(s.footer.match(/(\d+) modified/)?.[1] || 0);
  if (footer !== modified)
    out.push(`footer-count-matches-bars: footer says ${footer}, answers show ${modified}`);
  if (arrived) {
    const now = flagged(blocks);
    if (now.join() !== arrived.join())
      out.push(
        `reset-keeps-review-flags: arrived ${arrived.join(',') || 'none'}, after reset ${now.join(',') || 'none'}`,
      );
    if (modified) out.push(`reset-clears-changes: ${modified} still modified after reset`);
  }
  return out;
}
const flagged = (blocks) =>
  Object.entries(blocks)
    .flatMap(([id, b]) =>
      b.type === 'triage'
        ? Object.entries(b.rows)
            .filter(([, r]) => r.action.needs_review)
            .map(([r]) => `${id}/${r}`)
        : b.needs_review
          ? [id]
          : [],
    )
    .sort();

// Actions. Indexes are taken modulo what is on the page, so every generated value is valid in every state.
const action = gen.frequency([
  [6, gen.record({ op: gen.constantFrom('pick'), i: gen.int({ min: 0, max: 40 }) })],
  [
    2,
    gen.record({
      op: gen.constantFrom('note'),
      i: gen.int({ min: 0, max: 9 }),
      text: gen.constantFrom('', 'later', 'x'),
    }),
  ],
  [
    3,
    gen.record({
      op: gen.constantFrom('filter'),
      block: gen.int({ min: 0, max: 3 }),
      name: gen.constantFrom('All', 'Needs input', 'Modified'),
    }),
  ],
  [1, gen.record({ op: gen.constantFrom('blockReset'), block: gen.int({ min: 0, max: 3 }) })],
  [1, gen.record({ op: gen.constantFrom('resetAll') })],
  [1, gen.record({ op: gen.constantFrom('reload') })],
]);

// Each case drives a real browser (about a second), so the stock time budgets are far too small.
registerProfile('browser', {
  maxRuns: 40,
  maxShrinkTrials: 300,
  slowCaseMs: null,
  totalGenerationTimeoutMs: 8 * 60_000,
});
registerProfile('browser-nightly', {
  maxRuns: 400,
  maxShrinkTrials: 600,
  slowCaseMs: null,
  totalGenerationTimeoutMs: 60 * 60_000,
});
let env;
async function setup() {
  if (env) return env;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qsheet-state-')),
    store = new Store(dir);
  const server = await startDaemon({ store, port: 0 });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run'],
  });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  env = { dir, store, server, browser, page, errors, base: 'http://127.0.0.1:' + server.address().port };
  return env;
}
async function freshCanvas({ store }) {
  const c = store.create(V1),
    blocks = initialBlocks(c.document);
  blocks.list.rows.a.action = pickOn(null, 'skip');
  blocks.matrix.rows.m2.action = pickOn(null, 'late');
  blocks.extras = { ...blocks.extras, ...pickOn(null, ['none']), confirmed: ['none'] };
  store.saveDraft(c.meta.id, { rev: 1, blocks, annotations: [], general_note: '' });
  store.update(c.meta.id, V2);
  return c.meta.id;
}
const settled = (page) =>
  page.waitForFunction(
    () =>
      window.__QSHEET_READY__ === true &&
      !/Saving/.test(document.querySelector('.footer-status')?.textContent || ''),
  );
async function perform(page, a) {
  const sheet = page.locator('.sheet');
  if (a.op === 'pick') {
    const opts = sheet.locator('[data-action]:not([disabled]),.choice-block [data-value]:not([disabled])'),
      n = await opts.count();
    const target = opts.nth(a.i % n);
    if (await target.isVisible()) await target.click();
  } else if (a.op === 'note') {
    const slots = sheet.locator('.triage-row .row-note'),
      n = await slots.count();
    const slot = slots.nth(a.i % n);
    if (await slot.isVisible()) {
      const add = slot.locator('.note-add');
      if (await add.isVisible()) await add.click();
      await slot.locator('.note-input').fill(a.text);
      await slot.locator('.note-input').blur();
    }
  } else if (a.op === 'filter') {
    const b = sheet.locator('.triage-block').nth(a.block).locator(`[data-filter="${a.name}"]`);
    if (await b.isEnabled()) await b.click();
  } else if (a.op === 'blockReset')
    await sheet.locator('.triage-block').nth(a.block).locator('.triage-reset').click();
  else if (a.op === 'resetAll') {
    await page.locator('.sticky-footer').getByRole('button', { name: 'Reset', exact: true }).click();
    await page.locator('.confirm-dialog').getByRole('button', { name: 'Reset', exact: true }).click();
  } else if (a.op === 'reload') {
    await settled(page);
    await page.reload();
  }
  await settled(page);
}

propTest(
  'canvas UI invariants hold across generated action sequences',
  { timeout: 900000, profile: process.env.PBT_PROFILE || 'browser' },
  property(gen.array(action, { minLength: 1, maxLength: 10 }), async (actions) => {
    const { store, page, errors, base } = await setup();
    const id = await freshCanvas({ store });
    errors.length = 0;
    if (process.env.STATE_TRACE) console.error('case', JSON.stringify(actions));
    await page.goto(`${base}/c/${id}`);
    await settled(page);
    const first = await page.evaluate(snapshot),
      arrivedFlags = flagged(first.payload.blocks);
    const check = (s, label, arrived) => {
      const v = violations(s, arrived);
      if (errors.length) v.push(`no-page-errors: ${errors.join('; ')}`);
      if (v.length) throw new Error(`${label}\n  ${v.join('\n  ')}`);
    };
    check(first, 'on open');
    let prior = first;
    for (const [step, a] of actions.entries()) {
      const before = a.op === 'reload' ? (await page.evaluate(snapshot)).payload.blocks : null;
      await perform(page, a);
      const s = await page.evaluate(snapshot);
      check(s, `after step ${step + 1} ${JSON.stringify(a)}`, a.op === 'resetAll' ? arrivedFlags : null);
      if (before && JSON.stringify(before) !== JSON.stringify(s.payload.blocks))
        throw new Error(
          `after step ${step + 1} reload\n  reload-keeps-answers: answers changed across a reload`,
        );
      if (prior && a.op === 'pick')
        for (const [k, t] of s.triage.entries()) {
          const was = prior.triage[k],
            moved = was
              ? Object.keys(t.geometry).filter(
                  (key) =>
                    key in was.geometry &&
                    JSON.stringify(was.geometry[key]) !== JSON.stringify(t.geometry[key]),
                )
              : [];
          if (moved.length)
            throw new Error(
              `after step ${step + 1} ${JSON.stringify(a)}\n  pick-keeps-layout: ${t.id} ${moved.join(', ')} moved ${JSON.stringify(moved.map((key) => [was.geometry[key], t.geometry[key]]))}`,
            );
        }
      prior = s;
    }
  }),
);

after(async () => {
  if (!env) return;
  const e = env;
  env = null;
  await e.browser.close();
  await new Promise((r) => e.server.close(r));
  fs.rmSync(e.dir, { recursive: true, force: true });
});
