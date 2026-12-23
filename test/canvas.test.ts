import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { browserFixture, screenshot, root } from './browser-helper.ts';
import { answerAs } from './answer-as.ts';
import type { ValueAnswer } from '../core/block.ts';
import type { TriageAnswer } from '../blocks/triage/schema.ts';
import type { ChoiceAnswer } from '../blocks/choice/schema.ts';

test(
  'canvas visual rules, keyboard editing, annotations, provenance, submit and themes',
  { timeout: 60000 },
  async (t) => {
    const { page, c, store, dir, base, errors } = await browserFixture(t);
    await page.getByRole('radiogroup').first().waitFor();
    const active = page.locator('.rail-item.active');
    assert.equal(await active.locator('.rail-item-meta').innerText(), 'api-gateway · claude · v1');
    assert.match((await active.getAttribute('aria-label'))!, /api-gateway/);
    assert.equal(await page.locator('.rail .status-dot').count(), 0);
    await page.locator('.segmented-rail button').last().click();
    assert.equal(await page.locator('.rail .status-dot.pending').count(), 3);
    await page.locator('.segmented-rail button').first().click();
    assert.equal(await page.locator('.rail .status-dot').count(), 0);
    const forbidden = ['Accept AI defaults', 'tailscale ready', 'AI default', 'User override'];
    for (const text of forbidden) assert.ok(!(await page.locator('body').innerText()).includes(text));
    assert.equal(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('*')].filter(
            (el) => getComputedStyle(el).textTransform === 'uppercase',
          ).length,
      ),
      0,
    );
    const row = page.locator('[data-block-id="pr_triage"] .triage-row').nth(1);
    const pre = row.getByRole('radio', { name: 'Comment', exact: true });
    assert.equal(await pre.getAttribute('aria-checked'), 'true');
    const neutral = await pre.evaluate((el) => getComputedStyle(el).backgroundColor);
    await row.getByRole('radio', { name: 'Approve', exact: true }).click();
    const teal = await row
      .getByRole('radio', { name: 'Approve', exact: true })
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(teal, neutral);
    // A changed row carries a teal gutter dot (no left bar), and its note opens from a quiet link.
    assert.equal(await row.evaluate((el) => el.classList.contains('is-overridden')), true);
    assert.equal(await row.evaluate((el) => getComputedStyle(el, '::before').content), '""');
    assert.equal(await row.locator('.note-input').isVisible(), false);
    await row.locator('.note-add').click();
    assert.equal(await row.locator('.note-input').isVisible(), true);
    assert.equal(await page.evaluate(() => document.activeElement!.classList.contains('note-input')), true);
    await page.keyboard.press('Escape');
    assert.equal(await row.locator('.note-input').isVisible(), false);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement !== document.body), true);
    const draft = page.getByRole('textbox', { name: 'Slack release update', exact: true });
    await draft.fill('Shipping **tomorrow** after staging verification.');
    await page
      .locator('[data-block-id="slack_update"]')
      .getByRole('tab', { name: 'Diff', exact: true })
      .click();
    assert.match(await page.locator('[data-block-id="slack_update"]').innerText(), /tomorrow/);
    await page
      .locator('[data-block-id="slack_update"]')
      .getByRole('tab', { name: 'Write', exact: true })
      .click();
    // A selected prose quote must be attached to the precise prose anchor.
    await page.locator('[data-block-id="slack_update"] textarea').blur();
    const prose = page.locator('.prose-block').filter({ hasText: 'Requests pass' }).first();
    await prose.evaluate((el) => {
      const p = el.querySelector('p') || el;
      const range = document.createRange();
      range.selectNodeContents(p);
      const s = getSelection()!;
      s.removeAllRanges();
      s.addRange(range);
    });
    await page.keyboard.press('m');
    const comment = page
      .getByPlaceholder(/Write inline note|Add annotation|Comment for agent|Write.*comment|Add a comment/i)
      .first();
    await comment.fill('Check the middleware budget.');
    await comment.press('Enter');
    await page.locator('#topbarPayloadBtn').click();
    const payload = JSON.parse(await page.locator('#jsonPreview').innerText());
    assert.equal(payload.blocks.pr_triage.rows['pr-421'].action.value, 'approve');
    assert.equal(payload.blocks.pr_triage.rows['pr-421'].action.source, 'user_override');
    assert.equal(payload.blocks.slack_update.edited, true);
    assert.equal(payload.annotations.length, 1);
    await page.keyboard.press('Escape');
    await screenshot(page, 'canvas-light');
    await page.locator('#topbarThemeToggleBtn').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await screenshot(page, 'canvas-dark');
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.keyboard.press('Meta+Enter');
    await page.waitForFunction(() => document.body.innerText.includes('Submitted'));
    const submission = store.get(c.meta.id).submission!;
    assert.equal(submission.schema_version, '1.0');
    assert.equal(answerAs<TriageAnswer>(submission, 'pr_triage').rows['pr-421'].action.value, 'approve');
    assert.equal(submission.annotations.length, 1);
    const read = spawnSync(
      process.execPath,
      [path.join(root, 'bin/qsheet.mjs'), 'read', c.meta.id, '--store', dir, '--format', 'markdown'],
      { encoding: 'utf8' },
    );
    assert.equal(read.status, 0, read.stderr);
    assert.match(read.stdout, /Overrides & User Input/);
    await page.goto(base + '/');
    await page.locator('.inbox-list').waitFor();
    await screenshot(page, 'inbox-dark');
    const entries = page.locator('.inbox-entry');
    assert.equal(await entries.count(), 2);
    await page.getByRole('tab', { name: 'All (3)' }).click();
    assert.equal(await entries.count(), 3);
    const search = page.getByRole('searchbox', { name: 'Filter canvases' });
    await search.fill('api-gateway');
    assert.equal(await entries.count(), 1);
    assert.match(await entries.first().innerText(), /Submitted/);
    assert.equal(new URL((await entries.first().getAttribute('href'))!, base).pathname, '/c/' + c.meta.id);
    await search.fill('');
    await page.getByRole('tab', { name: 'Pending (2)' }).click();
    // The rail starts collapsed on the Inbox (its list shows every canvas), so use the top bar's toggle.
    assert.equal(
      await page.locator('.app-shell').evaluate((el) => el.classList.contains('rail-collapsed')),
      true,
    );
    await page.locator('#topbarThemeToggleBtn').click();
    await screenshot(page, 'inbox-light');
    assert.deepEqual(errors, []);
  },
);

test(
  'kitchen sink renders real engines, choice Other and sandbox JSON bridge',
  { timeout: 60000 },
  async (t) => {
    const { page, store, c, errors } = await browserFixture(t, { example: 'kitchen-sink.md' });
    await page.locator('.diagram svg').first().waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('.diagram svg').length >= 2 && document.querySelector('.katex'),
    );
    // Diagram labels take the page's text colour, and follow it when the theme is switched.
    const labels = () =>
      page.evaluate(() => {
        const probe = document.createElement('i');
        probe.style.color = 'var(--ink)';
        document.body.append(probe);
        const ink = getComputedStyle(probe).color;
        probe.remove();
        return {
          ink,
          graph: [...document.querySelectorAll('.graphviz .node text')].map((n) => getComputedStyle(n).fill),
          actors: [...document.querySelectorAll('.mermaid text.actor tspan')].map(
            (n) => getComputedStyle(n).fill,
          ),
        };
      });
    const readable = (l: Awaited<ReturnType<typeof labels>>) =>
      l.graph.length > 0 && l.actors.length > 0 && [...l.graph, ...l.actors].every((fill) => fill === l.ink);
    const settled = async () => {
      for (let i = 0; i < 40; i++) {
        if (readable(await labels())) return;
        await page.waitForTimeout(100);
      }
      assert.fail(`diagram labels do not match the page: ${JSON.stringify(await labels())}`);
    };
    const themeBefore = (await labels()).ink;
    await settled();
    await page.locator('#topbarThemeToggleBtn').click();
    await settled();
    assert.notEqual((await labels()).ink, themeBefore);
    await page.locator('#topbarThemeToggleBtn').click();
    await settled();
    assert.ok((await page.locator('.token').count()) > 0);
    await screenshot(page, 'kitchen-sink');
    const block = page.locator('[data-block-id="features"]');
    await block.getByRole('checkbox', { name: 'Dark mode', exact: true }).click();
    const other = page.locator('[data-block-id="transport"] input');
    await other.fill('Custom local transport');
    const iframe = page.locator('[data-block-id="budget"] iframe');
    assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts');
    const frame = (await iframe.contentFrame())!;
    await frame.getByRole('slider', { name: 'Target latency', exact: true }).fill('180');
    await frame.locator('body').evaluate(() => {
      // Only the widget's own frame has it, so it is not declared on the global Window.
      const bridge = (window as typeof window & { qsheet: { setValue(value: unknown): void } }).qsheet;
      bridge.setValue({ latency: 180, spend: 340 });
      for (const value of ['x'.repeat(66000), { value: undefined }, () => 1]) {
        let threw = false;
        try {
          bridge.setValue(value);
        } catch {
          threw = true;
        }
        if (!threw) throw Error('Expected bridge serialization rejection');
      }
    });
    await page.keyboard.press('Control+Enter');
    await page.waitForFunction(() => document.body.innerText.includes('Submitted'));
    const s = store.get(c.meta.id).submission!;
    const budget = answerAs<ValueAnswer<{ latency: number }>>(s, 'budget');
    const transport = answerAs<ChoiceAnswer>(s, 'transport');
    assert.equal(budget.value.latency, 180);
    assert.equal(budget.source, 'user_override');
    assert.equal(transport.value, 'other');
    assert.equal(transport.other_text, 'Custom local transport');
    assert.deepEqual(errors, []);
  },
);
