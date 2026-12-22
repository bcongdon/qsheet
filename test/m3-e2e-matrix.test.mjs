import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browserFixture, screenshot, root } from './browser-helper.mjs';

test(
  'real 4×8 matrix navigation, cell notes, lockstep comparison, transpose and blind response',
  { timeout: 60000 },
  async (t) => {
    const { page, c, store, errors } = await browserFixture(t, { example: 'matrix-32.md' });
    const legend = page.locator('.matrix-kbd-bar kbd');
    assert.deepEqual(await legend.allTextContents(), ['←', '→', '↑', '↓', 'Space', 'N', 'Enter']);
    assert.equal(await page.locator('.matrix-controls kbd').filter({ hasText: /^C$/ }).count(), 1);
    const cards = page.locator('.shot-card');
    assert.equal(await cards.count(), 32);
    for (const img of await page.locator('.shot-frame img').all()) {
      await img.scrollIntoViewIfNeeded();
      await img.evaluate((i) =>
        i.complete && i.naturalWidth > 0
          ? Promise.resolve()
          : new Promise((resolve, reject) => {
              i.onload = resolve;
              i.onerror = () => reject(Error('Broken matrix image'));
            }),
      );
    }
    assert.equal(
      await page
        .locator('.shot-frame img')
        .evaluateAll((images) => images.filter((i) => i.complete && i.naturalWidth > 0).length),
      32,
    );
    const first = cards.first();
    await first.focus();
    const initial = await first.getAttribute('data-cell-key');
    await page.keyboard.press('ArrowRight');
    const across = await page.evaluate(() => ({
      row: document.activeElement.dataset.cellRow,
      col: document.activeElement.dataset.cellCol,
      key: document.activeElement.dataset.cellKey,
    }));
    assert.equal(across.row, '0');
    assert.equal(across.col, '1');
    await page.keyboard.press('ArrowDown');
    const down = await page.evaluate(() => ({
      row: document.activeElement.dataset.cellRow,
      col: document.activeElement.dataset.cellCol,
      key: document.activeElement.dataset.cellKey,
    }));
    assert.equal(down.row, '1');
    assert.equal(down.col, '1');
    await page.keyboard.press('n');
    const editor = page.locator('.cell-note-input');
    await editor.fill('Tighten the note input width.');
    await editor.press('Enter');
    assert.equal(
      await page.locator('.cell-note-strip:visible').first().innerText(),
      'Tighten the note input width.',
    );
    await page.keyboard.press('p');
    let payload = JSON.parse(await page.locator('#jsonPreview').innerText());
    assert.equal(payload.blocks.settings_redesign.cell_notes[down.key], 'Tighten the note input width.');
    await page.keyboard.press('Escape');
    await page.locator(`.shot-card[data-cell-key="${down.key}"]`).focus();
    await page.keyboard.press('Space');
    const dialog = page.getByRole('dialog', {
      name: /Screenshot comparison lightbox|Screenshot comparison|Lightbox/i,
    });
    await dialog.waitFor();
    const image = dialog.locator('.lb-pane img').last();
    assert.equal(await image.getAttribute('data-row-id'), down.key.split(':')[1]);
    assert.equal(await image.getAttribute('data-variant-id'), down.key.split(':')[0]);
    await page.keyboard.press('n');
    const note = dialog.locator('.lb-note-input').last();
    await note.fill('The lightbox note stays synced.');
    await note.press('Enter');
    await page.keyboard.press('Escape');
    assert.match(await page.locator('.cell-note-strip:visible').first().innerText(), /lightbox note/);
    await page.locator(`.shot-card[data-cell-key="${down.key}"]`).focus();
    await page.keyboard.press('c');
    await dialog.waitFor();
    assert.equal(await dialog.locator('.lb-pane').count(), 2);
    const panes = dialog.locator('.lb-pane img');
    assert.equal(await panes.nth(0).getAttribute('data-variant-id'), down.key.split(':')[0]);
    const beforeScreen = await panes.nth(0).getAttribute('data-row-id');
    const beforeRight = await panes.nth(1).getAttribute('data-variant-id');
    await page.keyboard.press('ArrowDown');
    const nextScreen = await panes.nth(0).getAttribute('data-row-id');
    assert.notEqual(nextScreen, beforeScreen);
    assert.equal(await panes.nth(1).getAttribute('data-row-id'), nextScreen);
    await page.keyboard.press('ArrowRight');
    assert.notEqual(await panes.nth(1).getAttribute('data-variant-id'), beforeRight);
    assert.equal(await panes.nth(0).getAttribute('data-variant-id'), down.key.split(':')[0]);
    await screenshot(page, 'matrix-lightbox');
    await page.keyboard.press('Escape');
    await page.locator(`.shot-card[data-cell-key="${down.key}"]`).focus();
    await page.keyboard.press('Enter');
    const header = page.locator('.variant-col-head').nth(1);
    const variantNote = header.locator('input');
    await variantNote.fill('Cleanest table scanability');
    await variantNote.press('Escape');
    await page.locator('.shot-card').first().focus();
    await page.keyboard.press('t');
    assert.equal(await page.locator('.matrix-table.transposed').count(), 1);
    assert.equal(
      await page.locator('.cell-note-strip:visible').first().innerText(),
      'The lightbox note stays synced.',
    );
    await page.keyboard.press('p');
    payload = JSON.parse(await page.locator('#jsonPreview').innerText());
    assert.equal(payload.blocks.settings_redesign.value, down.key.split(':')[0]);
    assert.equal(
      payload.blocks.settings_redesign.variant_notes[down.key.split(':')[0]],
      'Cleanest table scanability',
    );
    await page.keyboard.press('Escape');
    await page.locator('.shot-card').first().focus();
    await page.keyboard.press('t');
    const order = await cards.evaluateAll((nodes) => nodes.slice(0, 4).map((n) => n.dataset.cellKey));
    // Save then reload: blind identity/order remain stable and real names never leak.
    await page.waitForTimeout(250);
    await page.reload();
    await page.waitForFunction(() => window.__QSHEET_READY__);
    assert.deepEqual(
      await page
        .locator('.shot-card')
        .evaluateAll((nodes) => nodes.slice(0, 4).map((n) => n.dataset.cellKey)),
      order,
    );
    assert.ok(!(await page.locator('.matrix-table').innerText()).includes('Crisp Neutral'));
    await page.locator('.shot-card').first().focus();
    await page.keyboard.press('b');
    await screenshot(page, 'matrix-light');
    await page.keyboard.press('Meta+Enter');
    await page.waitForFunction(() => document.body.innerText.includes('Submitted'));
    const result = store.get(c.meta.id).submission.blocks.settings_redesign;
    assert.equal(result.value, down.key.split(':')[0]);
    assert.equal(result.cell_notes[down.key], 'The lightbox note stays synced.');
    assert.equal(result.blind_order.length, 4);
    assert.deepEqual(new Set(result.blind_order), new Set(['A', 'B', 'C', 'D']));
    assert.deepEqual(await legend.allTextContents(), ['←', '→', '↑', '↓', 'Space']);
    assert.deepEqual(errors, []);
  },
);

test('matrix omits the note hint when screenshot notes are disabled', async (t) => {
  const { page, c, store } = await browserFixture(t, { example: 'matrix-32.md', all: false });
  store.update(c.meta.id, c.markdown.replace('allow_cell_notes: true', 'allow_cell_notes: false'));
  await page.reload();
  await page.locator('.matrix-kbd-bar').waitFor();
  assert.deepEqual(await page.locator('.matrix-kbd-bar kbd').allTextContents(), [
    '←',
    '→',
    '↑',
    '↓',
    'Space',
    'Enter',
  ]);
});

test(
  'a matrix beside prose and other blocks scrolls with the page at laptop height',
  { timeout: 60000 },
  async (t) => {
    const { page, store, base, errors } = await browserFixture(t, { example: 'matrix-32.md', all: false });
    const source = fs.readFileSync(path.join(root, 'examples/matrix-32.md'), 'utf8'),
      dir = path.join(root, 'examples');
    const more =
      '\n```qsheet:choice\nid: next\nprompt: What next?\noptions:\n  - { value: build, label: Build it }\n  - { value: wait, label: Wait }\n```\n';
    const make = async (text) => {
      const c = store.create(text, { assetRoot: dir });
      await page.goto(`${base}/c/${c.meta.id}`);
      await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    };
    const measure = () =>
      page.evaluate(() => {
        const box = (n) => {
          const r = n.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        };
        const scroller = document.querySelector('.workspace-scroll');
        return {
          grid: box(document.querySelector('.matrix-viewport')),
          blocks: [...document.querySelectorAll('.sheet>*')].map(box),
          pageScrolls: scroller.scrollHeight > scroller.clientHeight,
          fills: document.querySelector('.sheet').classList.contains('matrix-sheet'),
        };
      });
    for (const size of [
      { width: 1360, height: 660 },
      { width: 1360, height: 900 },
      { width: 480, height: 800 },
    ])
      for (const text of [
        source.replace('```qsheet:gallery', 'Some context first.\n\n```qsheet:gallery') + more,
        source + more,
        source + '\nA closing remark.\n',
      ]) {
        await page.setViewportSize(size);
        await make(text);
        const m = await measure(),
          where = JSON.stringify(size);
        assert.equal(m.fills, false, where);
        assert.ok(
          m.grid.height >= 300 && m.grid.height < size.height * 0.8,
          `${where} grid is ${m.grid.height}px`,
        );
        assert.equal(m.pageScrolls, true, where);
        for (const [i, b] of m.blocks.entries())
          if (i)
            assert.ok(b.top >= m.blocks[i - 1].bottom - 0.5, `${where} block ${i} overlaps the one above`);
      }
    await page.setViewportSize({ width: 1360, height: 660 });
    await make(source + more);
    const last = page.getByRole('radio', { name: 'Build it' });
    await last.click();
    assert.equal(await last.getAttribute('aria-checked'), 'true');
    await page.locator('.matrix-block').scrollIntoViewIfNeeded();
    await screenshot(page, 'matrix-mixed');
    await make(source);
    const alone = await measure();
    assert.equal(alone.fills, true);
    assert.equal(alone.pageScrolls, false);
    assert.ok(alone.grid.height > 250);
    assert.deepEqual(errors, []);
  },
);
