// Regressions from hands-on review: shortcuts inside annotations, layout that must not move, links, accent colour, one Submit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Locator, Page } from 'playwright-core';
import { browserFixture, screenshot, root } from './browser-helper.ts';
import { initialBlocks, type Store } from '../cli/store.ts';
import { accentTokens, contrast } from '../web/src/accent.ts';

const open = async (page: Page, base: string, id: string) => {
  await page.goto(`${base}/c/${id}`);
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
};
const submitted = (page: Page) =>
  page
    .locator('.footer-status')
    .innerText()
    .then((t) => /^Submitted|Read-only/.test(t));

test('⌘↵ inside an annotation or note finishes it without submitting', { timeout: 60000 }, async (t) => {
  const { page, store, c, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
  const prose = page
      .locator('.prose-block')
      .filter({ has: page.locator('p') })
      .first(),
    cards = prose.locator('.annot-card');
  const compose = async () => {
    await prose.focus();
    await page.keyboard.press('m');
    await prose.locator('.annot-composer').waitFor();
  };
  // From the text field, and from the Question button (the case that used to submit the page).
  await compose();
  await prose.locator('.annot-composer input').fill('One');
  await page.keyboard.press('Meta+Enter');
  assert.equal(await cards.count(), 1);
  await compose();
  await prose.locator('.annot-composer input').fill('Two');
  await prose.getByRole('radio', { name: 'Question' }).click();
  await page.keyboard.press('Meta+Enter');
  assert.equal(await cards.count(), 2);
  assert.match(await cards.nth(1).innerText(), /Question/);
  await cards.first().getByRole('button', { name: 'Edit' }).click();
  await cards.first().locator('input').fill('One, edited');
  await page.keyboard.press('Control+Enter');
  assert.match(await cards.first().innerText(), /One, edited/);
  const row = page
    .locator('.triage-row')
    .filter({ has: page.locator('.note-add:visible:not(:disabled)') })
    .first();
  const rowId = await row.getAttribute('data-row-id'),
    same = page.locator(`[data-row-id="${rowId}"]`).first();
  await row.locator('.note-add').click();
  await page.keyboard.type('Later');
  await page.keyboard.press('Meta+Enter');
  assert.equal(await same.evaluate((n) => document.activeElement === n), true);
  assert.equal(await submitted(page), false);
  assert.equal(store.get(c.meta.id).submission ?? null, null);
  // A half-written annotation is kept when the page is submitted from elsewhere.
  await compose();
  await prose.locator('.annot-composer input').fill('Three');
  await page.locator('#footerSubmitBtn').click();
  const anyway = page.getByRole('button', { name: 'Submit anyway' });
  if (await anyway.isVisible()) await anyway.click();
  await page.waitForFunction(() =>
    /Submitted|Read-only/.test(document.querySelector('.footer-status')!.textContent!),
  );
  assert.deepEqual(
    store.get(c.meta.id).submission!.annotations.map((a) => a.comment),
    ['One, edited', 'Two', 'Three'],
  );
  assert.deepEqual(errors, []);
});

test(
  'opening a note or rationale leaves the row and columns where they were; links open in new tabs',
  { timeout: 60000 },
  async (t) => {
    const { page, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
    const box = (n: Locator) =>
      n.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return [
          r.left,
          r.top + document.querySelector('.workspace-scroll')!.scrollTop,
          r.width,
          r.height,
        ].map((v) => Math.round(v * 2) / 2);
      });
    const same = async (node: Locator, act: () => Promise<unknown>, what: string) => {
      const before = await box(node);
      await act();
      assert.deepEqual(await box(node), before, what);
    };
    let tables = 0;
    for (const table of await page.locator('.triage-table:has(.col-action)').all()) {
      const row = table
        .locator('.triage-row')
        .filter({ has: page.locator('.note-add:visible:not(:disabled)') })
        .first();
      if (!(await row.count())) continue;
      tables++;
      const id = await row.getAttribute('data-row-id'),
        stable = table.locator(`[data-row-id="${id}"]`),
        headers = table.locator('thead th');
      const widths = () =>
        headers.evaluateAll((all) => all.map((n) => Math.round(n.getBoundingClientRect().width * 2) / 2));
      const before = await widths();
      await same(stable, () => stable.locator('.note-add').click(), 'table row moved when its note opened');
      assert.deepEqual(await widths(), before);
      // The field and the action pills share a left edge.
      const edges = await stable.evaluate((n) =>
        [n.querySelector('.seg-btn'), n.querySelector('.note-input')].map(
          (e) => e!.getBoundingClientRect().left,
        ),
      );
      assert.ok(Math.abs(edges[0] - edges[1]) < 1, `edges ${edges}`);
      await page.keyboard.press('Escape');
    }
    assert.ok(tables > 0);
    const found = page
      .locator('.triage-list .triage-row')
      .filter({ has: page.locator('.rationale-toggle') })
      .filter({ has: page.locator('.note-add:visible:not(:disabled)') })
      .first();
    const row = page
      .locator(`.triage-list [data-row-id="${await found.getAttribute('data-row-id')}"]`)
      .first();
    const toggle = row.locator('.rationale-toggle'),
      add = row.locator('.note-add');
    const actions = row.locator('.seg-group'),
      actionsBefore = await box(actions);
    await same(add, () => toggle.click(), 'Add note moved when the rationale opened');
    assert.deepEqual(await box(actions), actionsBefore, 'actions moved when the rationale opened');
    assert.equal(await row.locator('.rationale-body').isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await same(toggle, () => add.click(), 'Rationale moved when the note opened');
    const links = await page
      .locator('.sheet a')
      .evaluateAll<[string, string, string][], HTMLAnchorElement>((all) =>
        all.map((a) => [a.getAttribute('href')!, a.target, a.rel]),
      );
    assert.ok(links.length > 0);
    for (const [href, target, rel] of links) {
      assert.equal(target, href.startsWith('#') ? '' : '_blank', href);
      assert.match(rel, /noopener/);
    }
    assert.deepEqual(errors, []);
  },
);

test('accent colour: picker, CLI and readable tokens', { timeout: 60000 }, async (t) => {
  for (const hex of [
    '#37706a',
    '#0f766e',
    '#ffff00',
    '#000000',
    '#ffffff',
    '#2563eb',
    '#ff6600',
    '#808080',
    '#1a0033',
  ]) {
    const { light, dark } = accentTokens(hex)!;
    for (const [set, sheet] of [
      [light, '#ffffff'],
      [dark, '#181b22'],
    ] as const) {
      assert.ok(contrast(set.accent, set['accent-ink-on']) >= 4.5, `${hex} button label`);
      assert.ok(contrast(set['accent-text'], sheet) >= 4.5, `${hex} link`);
      assert.ok(contrast(set.accent, sheet) >= 3, `${hex} mark`);
    }
  }
  const { page, dir, base, c, errors } = await browserFixture(t, { example: 'every-state.md', all: false }),
    file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ publicUrl: 'http://example.test', token: undefined }));
  const accent = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const original = await accent();
  await page.getByRole('button', { name: 'Accent color' }).click();
  await screenshot(page, 'accent-panel');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/settings/accent'));
  await page.getByRole('button', { name: 'Purple' }).click();
  assert.equal((await saved).status(), 200);
  assert.notEqual(await accent(), original);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    publicUrl: 'http://example.test',
    accent: '#8b3fc7',
  });
  await open(page, base, c.meta.id);
  assert.equal(await accent(), '#8b3fc7');
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(root, 'bin/qsheet.mjs'), 'config', ...args, '--store', dir], {
      encoding: 'utf8',
    });
  assert.equal(cli('set', 'accent', '#2563eb').status, 0);
  await open(page, base, c.meta.id);
  assert.equal(await accent(), '#2563eb');
  assert.notEqual(cli('set', 'accent', 'red;}').status, 0);
  assert.equal(cli('unset', 'accent').status, 0);
  await open(page, base, c.meta.id);
  assert.equal(await accent(), original);
  const put = (body: unknown) =>
    page.evaluate(
      (b) =>
        fetch('/api/settings/accent', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Qsheet-Request': '1' },
          body: JSON.stringify(b),
        }).then((r) => r.status),
      body,
    );
  assert.equal(await put({ accent: 'url(x)' }), 400);
  assert.equal(await put({ token: 'x' }), 400);
  assert.equal('token' in JSON.parse(fs.readFileSync(file, 'utf8')), false);
  assert.deepEqual(errors, []);
});

test('one Submit; the next pending canvas then takes its place', { timeout: 60000 }, async (t) => {
  const { page, store, c, errors } = await browserFixture(t);
  const submit = page.locator('#footerSubmitBtn'),
    next = page.locator('#footerNextBtn');
  assert.equal(await submit.isVisible(), true);
  assert.equal(await next.isVisible(), false);
  assert.doesNotMatch(await page.locator('.topbar').innerText(), /Inbox/);
  await page.keyboard.press('Meta+Enter');
  await next.waitFor();
  assert.equal(await submit.isVisible(), false);
  assert.ok(page.url().endsWith(c.meta.id));
  assert.equal(store.get(c.meta.id).submission!.status, 'submitted');
  await screenshot(page, 'submitted-next');
  await page.keyboard.press('Meta+Enter');
  await page.waitForURL((url) => !url.pathname.endsWith(c.meta.id));
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
  assert.equal(await submit.isVisible(), true);
  assert.deepEqual(errors, []);
});

test('copying the payload confirms on the button without resizing it', { timeout: 60000 }, async (t) => {
  const { page, context, c, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('#topbarPayloadBtn').click();
  const copy = page.getByRole('button', { name: 'Copy JSON for agent' }),
    width = async () => (await copy.boundingBox())!.width,
    before = await width();
  await screenshot(page, 'copy-idle');
  await copy.click();
  await page.locator('.copy-btn.is-copied').waitFor();
  assert.equal(await width(), before);
  assert.equal(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).canvas_id, c.meta.id);
  await page.waitForTimeout(350);
  await screenshot(page, 'copy-done');
  await page.locator('.copy-btn:not(.is-copied)').waitFor();
  assert.deepEqual(errors, []);
});

test(
  'the sidebar stays open or closed across pages; narrow screens start closed and leave the choice alone',
  { timeout: 60000 },
  async (t) => {
    const { page, base, c, errors } = await browserFixture(t);
    const collapsed = () =>
        page.locator('.app-shell').evaluate((n) => n.classList.contains('rail-collapsed')),
      inbox = async () => {
        await page.goto(base + '/');
        await page.waitForFunction(() => window.__QSHEET_READY__ === true);
      };
    assert.equal(await collapsed(), false);
    await inbox();
    assert.equal(await collapsed(), true);
    await open(page, base, c.meta.id);
    await page.locator('#railToggleBtn').click();
    assert.equal(await collapsed(), true);
    await open(page, base, c.meta.id);
    assert.equal(await collapsed(), true);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('[');
    assert.equal(await collapsed(), false);
    await open(page, base, c.meta.id);
    assert.equal(await collapsed(), false);
    await inbox();
    assert.equal(await collapsed(), false);
    await page.setViewportSize({ width: 500, height: 800 });
    await open(page, base, c.meta.id);
    assert.equal(await collapsed(), true);
    const start = page.url();
    await page.locator('#railToggleBtn').click();
    assert.equal(await collapsed(), false);
    await screenshot(page, 'sidebar-narrow');
    await page.mouse.click(450, 400);
    assert.equal(await collapsed(), true);
    assert.equal(page.url(), start);
    await page.locator('#railToggleBtn').click();
    await page.keyboard.press('Escape');
    assert.equal(await collapsed(), true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, base, c.meta.id);
    assert.equal(await collapsed(), false);
    assert.deepEqual(errors, []);
  },
);

test(
  'a read-only page has no annotation markers and nothing reacts to hover except what still works',
  { timeout: 60000 },
  async (t) => {
    const { page, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
    assert.ok((await page.locator('.annot-margin-btn').count()) > 0);
    await page.locator('#footerSubmitBtn').click();
    const anyway = page.getByRole('button', { name: 'Submit anyway' });
    if (await anyway.isVisible()) await anyway.click();
    await page.locator('.sheet.is-readonly').waitFor();
    assert.equal(await page.locator('.annot-margin-btn').count(), 0);
    const look = (n: Locator) =>
      n.evaluate((e) => {
        const s = getComputedStyle(e);
        return [s.backgroundColor, s.color, s.borderColor, s.boxShadow, s.textDecorationLine].join('|');
      });
    let checked = 0;
    for (const query of [
      '.triage-list .triage-row',
      '.triage-table tbody.triage-row',
      '.triage-table .triage-row td',
      '.seg-btn:disabled',
      '.matrix-opt:disabled',
      '.radio-row:disabled',
      '.choice-chip:disabled',
    ])
      for (const node of (await page.locator('.sheet ' + query).all()).slice(0, 4)) {
        await node.scrollIntoViewIfNeeded();
        await page.mouse.move(1, 1);
        const rest = await look(node),
          box = (await node.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(200);
        assert.equal(await look(node), rest, query);
        checked++;
      }
    assert.ok(checked > 12);
    // Filters and rationales still work on a read-only page.
    await page.locator('.rationale-toggle').first().click();
    assert.equal(await page.locator('.rationale-body').first().isVisible(), true);
    await screenshot(page, 'readonly');
    assert.deepEqual(errors, []);
  },
);

/** Opens a page whose every question was answered in v1 and changed in v2, so all of it is flagged. */
async function openFlagged(page: Page, base: string, store: Store) {
  const source = (word: string) => `---
title: Flagged
---
\`\`\`qsheet:draft
id: reply
label: ${word} reply
---
Suggested text
\`\`\`

\`\`\`qsheet:html
id: widget
label: ${word} widget
default: 1
---
<button onclick="qsheet.setValue(2)">Two</button>
\`\`\`

\`\`\`qsheet:triage
id: list
actions: [keep, drop]
rows:
  - { id: odd, cells: { task: ${word} odd }, default: keep }
  - { id: even, cells: { task: ${word} even }, default: keep }
  - { id: plain, cells: { task: Same }, default: keep }
\`\`\`

\`\`\`qsheet:triage
id: table
layout: table
columns: [{ key: task, label: Task }]
actions: [keep, drop]
rows:
  - { id: flagged, cells: { task: ${word} row }, default: keep }
  - { id: plain, cells: { task: Same }, default: keep }
\`\`\`
`;
  const { meta, document } = store.create(source('Old'));
  const blocks = initialBlocks(document);
  Object.assign(blocks.reply, { value: 'My text', untouched: false });
  Object.assign(blocks.widget, { value: 3, untouched: false });
  store.saveDraft(meta.id, { blocks });
  store.update(meta.id, source('New'));
  await open(page, base, meta.id);
}

test(
  'answering a draft or widget the agent changed clears its mark, and Reset brings it back',
  { timeout: 60000 },
  async (t) => {
    const { page, base, store, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
    await openFlagged(page, base, store);
    const block = (id: string) => page.locator(`[data-block-id="${id}"]`);
    const isFlagged = async (id: string) => {
      const marked = await block(id).evaluate((node) => node.classList.contains('needs-review'));
      assert.equal(await block(id).locator('.review-hint').isVisible(), marked, `${id} hint`);
      return marked;
    };
    const answer = async (id: string) =>
      JSON.parse((await page.locator('#jsonPreview').textContent())!).blocks[id];
    assert.deepEqual([await isFlagged('reply'), await isFlagged('widget')], [true, true]);

    await block('reply').locator('textarea').fill('Better text');
    assert.equal(await isFlagged('reply'), false);
    assert.equal((await answer('reply')).needs_review, false);
    // Not a mouse click: the frame may still be settling at its height, which would move the button from under it.
    const two = block('widget').locator('iframe').contentFrame().getByRole('button');
    await two.evaluate<void, HTMLElement>((node) => node.click());
    await page.waitForFunction(() => /"value": 2/.test(document.querySelector('#jsonPreview')!.textContent!));
    assert.equal(await isFlagged('widget'), false);

    // The draft's own Reset, which also makes the text the agent's again rather than a confirmed suggestion.
    await block('reply').getByRole('button', { name: 'Reset' }).click();
    assert.equal(await isFlagged('reply'), true);
    assert.deepEqual(
      [(await answer('reply')).value, (await answer('reply')).untouched],
      ['Suggested text', true],
    );
    await block('reply').locator('textarea').fill('Again');
    await page.locator('.sticky-footer').getByRole('button', { name: 'Reset', exact: true }).click();
    await page.locator('.confirm-dialog').getByRole('button', { name: 'Reset', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.section.needs-review').length === 2);
    assert.deepEqual([await isFlagged('reply'), await isFlagged('widget')], [true, true]);
    assert.deepEqual(errors, []);
  },
);

test('typing beside a suggested Other confirms it', { timeout: 60000 }, async (t) => {
  const { page, base, store } = await browserFixture(t, { example: 'every-state.md', all: false });
  const { meta } = store.create(
    '```qsheet:choice\nid: place\nprompt: Where?\nallow_other: true\noptions: [{value: a, label: A}]\ndefault: other\n```\n',
  );
  await open(page, base, meta.id);
  await page.locator('.other-input').fill('The roof');
  const { place } = JSON.parse((await page.locator('#jsonPreview').textContent())!).blocks;
  assert.deepEqual([place.value, place.untouched, place.other_text], ['other', false, 'The roof']);
});

test('flagged questions wear an amber "~" and stay amber on hover', { timeout: 60000 }, async (t) => {
  const { page, base, store } = await browserFixture(t, { example: 'every-state.md', all: false });
  await openFlagged(page, base, store);
  const widget = await page.locator('.html-block').evaluate((node) => {
    const mark = getComputedStyle(node, '::before');
    return [getComputedStyle(node).borderLeftWidth, mark.content, mark.position];
  });
  assert.deepEqual(widget, ['0px', '"~"', 'absolute']);

  const fill = (selector: string) =>
    page.locator(selector).evaluate((node) => {
      // Painting the color gives plain numbers, whatever notation the browser reports a mix in.
      const context = document.createElement('canvas').getContext('2d')!;
      for (const color of ['#fff', getComputedStyle(node).backgroundColor]) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    });
  const restAndHover = async (selector: string) => {
    await page.mouse.move(1, 1);
    const rest = await fill(selector);
    await page.locator(selector).hover();
    return [rest, await fill(selector)];
  };
  for (const id of ['odd', 'even']) {
    const [rest, hover] = await restAndHover(`.triage-list [data-row-id="${id}"]`);
    assert.deepEqual(hover, rest, id);
  }
  const [rest, hover] = await restAndHover(
    '.triage-table [data-row-id="flagged"] .triage-main td:first-child',
  );
  const step = Math.max(...rest.map((channel, index) => Math.abs(channel - hover[index])));
  assert.ok(step > 0 && step < 20, `${rest} to ${hover}`);
});

test('in a callout only the label takes the accent colour', { timeout: 60000 }, async (t) => {
  const { page, base, store } = await browserFixture(t, { example: 'every-state.md', all: false });
  const kinds = ['TIP', 'IMPORTANT', 'NOTE', 'WARNING'];
  const callout = (kind: string) => `> [!${kind}]\n> First.\n>\n> **Bold** opens this one.\n`;
  const { meta } = store.create(kinds.map(callout).join('\n'));
  await open(page, base, meta.id);
  const looks = await page.locator('.callout').evaluateAll((callouts) =>
    callouts.map((node) => {
      const look = (element: Element) => [
        getComputedStyle(element).color,
        getComputedStyle(element).marginRight,
      ];
      const [label, bold] = [...node.querySelectorAll('strong')].map(look);
      return { label, bold, text: getComputedStyle(node).color };
    }),
  );
  assert.equal(looks.length, kinds.length);
  for (const { label, bold, text } of looks) {
    assert.notEqual(label[0], text);
    assert.deepEqual(bold, [text, '0px']);
  }
});

test('dollar amounts stay text and math stays math', { timeout: 60000 }, async (t) => {
  const { page, base, store, errors } = await browserFixture(t, { example: 'every-state.md', all: false });
  const { meta } = store.create(
    String.raw`# Money

It costs $5 and $10, or $ 5 $ at most.

Escaped \$x\$ and \$5, then $x^2$.

![Cost \$5](data:,)

| A | B |
| --- | --- |
| $s_i$ | \$7 |

Alone: $$E = mc^2$$

` +
      '`$code$` stays.\n\n```mermaid\ngraph TD\n  a --> b\n```\n\nFrom $5 to $10.\n\n```mermaid wide\ngraph TD\n  c --> d\n```\n\nWhere $y$ is height.\n\n' +
      '```qsheet:choice\nid: pay\nprompt: Pay $5 or $10?\noptions: [{value: a, label: \\$5 or $z$}]\n```\n',
  );
  await open(page, base, meta.id);
  const texts = await page.locator('.prose-block, .choice-block').evaluateAll((nodes) =>
    nodes.map((node) => {
      for (const math of node.querySelectorAll('.math-inline, .math-display'))
        math.textContent = `[${math.querySelector('annotation')!.textContent}]`;
      return node.querySelector('.markdown, .choice-label')?.textContent!.trim().replace(/\s+/g, ' ');
    }),
  );
  const has = (text: string) => assert.ok(texts.includes(text), `${text} in ${JSON.stringify(texts)}`);
  has('It costs $5 and $10, or $ 5 $ at most.');
  has('Escaped $x$ and $5, then [x^2].');
  has('A B [s_i] $7');
  has('Alone: [E = mc^2]');
  has('$code$ stays.');
  has('$5 or [z]');
  assert.equal(await page.locator('.choice-block .section-title').innerText(), 'Pay $5 or $10?');
  assert.equal(await page.locator('.prose-block img').getAttribute('alt'), 'Cost $5');
  // Text with prices doesn't join the figures beside it; text with math does.
  assert.deepEqual(await page.locator('.ks-card-head').allInnerTexts(), [
    'Flowchart',
    'Flowchart',
    'Formula',
  ]);
  assert.deepEqual(errors, []);
});
