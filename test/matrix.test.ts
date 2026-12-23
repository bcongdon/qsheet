import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright-core';
import { browserFixture, screenshot, root, type BrowserFixture } from './browser-helper.ts';
import { answerAs } from './answer-as.ts';
import type { GalleryAnswer } from '../blocks/gallery/schema.ts';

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
      await img.evaluate<unknown, HTMLImageElement>((i) =>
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
        .evaluateAll<number, HTMLImageElement>(
          (images) => images.filter((i) => i.complete && i.naturalWidth > 0).length,
        ),
      32,
    );
    const first = cards.first();
    await first.focus();
    await page.keyboard.press('ArrowRight');
    const across = await page.evaluate(() => ({
      row: (document.activeElement as HTMLElement).dataset.cellRow,
      col: (document.activeElement as HTMLElement).dataset.cellCol,
      key: (document.activeElement as HTMLElement).dataset.cellKey!,
    }));
    assert.equal(across.row, '0');
    assert.equal(across.col, '1');
    await page.keyboard.press('ArrowDown');
    const down = await page.evaluate(() => ({
      row: (document.activeElement as HTMLElement).dataset.cellRow,
      col: (document.activeElement as HTMLElement).dataset.cellCol,
      key: (document.activeElement as HTMLElement).dataset.cellKey!,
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
    const order = await cards.evaluateAll<(string | undefined)[], HTMLElement>((nodes) =>
      nodes.slice(0, 4).map((n) => n.dataset.cellKey),
    );
    // Save then reload: blind identity/order remain stable and real names never leak.
    await page.waitForTimeout(250);
    await page.reload();
    await page.waitForFunction(() => window.__QSHEET_READY__);
    assert.deepEqual(
      await page
        .locator('.shot-card')
        .evaluateAll<(string | undefined)[], HTMLElement>((nodes) =>
          nodes.slice(0, 4).map((n) => n.dataset.cellKey),
        ),
      order,
    );
    assert.ok(!(await page.locator('.matrix-table').innerText()).includes('Crisp Neutral'));
    await page.locator('.shot-card').first().focus();
    await page.keyboard.press('b');
    await screenshot(page, 'matrix-light');
    await page.keyboard.press('Meta+Enter');
    await page.waitForFunction(() => document.body.innerText.includes('Submitted'));
    const result = answerAs<GalleryAnswer>(store.get(c.meta.id).submission!, 'settings_redesign');
    assert.equal(result.value, down.key.split(':')[0]);
    assert.equal(result.cell_notes![down.key], 'The lightbox note stays synced.');
    assert.equal(result.blind_order!.length, 4);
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
    const make = async (text: string) => {
      const c = store.create(text, { assetRoot: dir });
      await page.goto(`${base}/c/${c.meta.id}`);
      await page.waitForFunction(() => window.__QSHEET_READY__ === true);
    };
    const measure = () =>
      page.evaluate(() => {
        const box = (n: Element) => {
          const r = n.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        };
        const scroller = document.querySelector('.workspace-scroll')!;
        return {
          grid: box(document.querySelector('.matrix-viewport')!),
          blocks: [...document.querySelectorAll('.sheet>*')].map(box),
          pageScrolls: scroller.scrollHeight > scroller.clientHeight,
          fills: document.querySelector('.sheet')!.classList.contains('matrix-sheet'),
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

/** Opens a page with one card gallery per ID, each of three variants called A, B and C. */
async function openGalleries(
  { page, store, base }: Pick<BrowserFixture, 'page' | 'store' | 'base'>,
  ids: string[],
  extra = '',
) {
  const image = (color: string) =>
    `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='500'><rect width='300' height='500' fill='${color}'/></svg>`;
  const variants = ['tan', 'pink', 'gold'].map(
    (color, index) => `  - { id: ${'ABC'[index]}, label: ${color}, src: "${image(color)}" }`,
  );
  const gallery = (id: string) =>
    `\`\`\`qsheet:gallery\nid: ${id}\nallow_unblind: true\nallow_cell_notes: true\n${extra}variants:\n${variants.join('\n')}\n\`\`\`\n`;
  const { meta } = store.create(`# Galleries\n\n${ids.map(gallery).join('\n')}`);
  await page.goto(`${base}/c/${meta.id}`);
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
}

test('with nothing focused, a shortcut reaches one gallery only', { timeout: 60000 }, async (t) => {
  const fixture = await browserFixture(t, { example: 'matrix-32.md', all: false });
  const { page } = fixture;
  await openGalleries(fixture, ['one', 'two', 'three']);
  const gallery = (id: string) => page.locator(`[data-block-id="${id}"]`);
  const pressB = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('b');
    return page
      .locator('.gallery-block')
      .evaluateAll<(string | undefined)[], HTMLElement>((all) =>
        all
          .filter(
            (node) => node.querySelector('[data-focus-key="blind"]')!.getAttribute('aria-pressed') === 'true',
          )
          .map((node) => node.dataset.blockId),
      );
  };
  assert.deepEqual(await pressB(), ['one']);
  assert.deepEqual(await pressB(), []);
  // Nothing has had focus yet, so it goes by what is in view.
  await gallery('three').evaluate((node) => node.scrollIntoView({ block: 'start' }));
  assert.deepEqual(await pressB(), ['three']);
  assert.deepEqual(await pressB(), []);
  // The last one focused keeps the shortcuts, even scrolled out of view.
  await gallery('two').locator('.shot-card').first().focus();
  await gallery('one').evaluate((node) => node.scrollIntoView({ block: 'start' }));
  assert.deepEqual(await pressB(), ['two']);
  assert.deepEqual(await pressB(), []);
  // An open lightbox has them until it closes.
  await gallery('three').locator('.shot-card').first().click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('c');
  assert.equal(await page.locator('.lightbox-backdrop').count(), 1);
  assert.equal(await page.locator('.lb-pane').count(), 2);
});

test('the pinned variant stays pinned when blind labels are switched', { timeout: 60000 }, async (t) => {
  const fixture = await browserFixture(t, { example: 'matrix-32.md', all: false });
  const { page } = fixture;
  await openGalleries(fixture, ['one']);
  const shown = () =>
    page
      .locator('.lb-pane img')
      .evaluateAll<(string | undefined)[], HTMLImageElement>((images) =>
        images.map((image) => image.dataset.variantId),
      );
  // The shuffle depends on the canvas ID, so try every pin: at least one moves unless the order is unchanged.
  for (const index of [0, 1, 2]) {
    await page.locator('.shot-card').nth(index).focus();
    await page.keyboard.press('c');
    const before = await shown();
    for (let press = 0; press < 2; press++) {
      await page.keyboard.press('b');
      assert.deepEqual(await shown(), before);
    }
    await page.keyboard.press('Escape');
  }
});

test('Save on a screenshot note returns focus to the screenshot', { timeout: 60000 }, async (t) => {
  const fixture = await browserFixture(t, { example: 'matrix-32.md', all: false });
  const { page } = fixture;
  await openGalleries(fixture, ['one']);
  const card = page.locator('.shot-card').nth(1);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const isFocused = (locator: Locator) => locator.evaluate((node) => node === document.activeElement);
  const write = async (text: string) => {
    await card.focus();
    await page.keyboard.press('n');
    await page.keyboard.type(text);
  };
  await write('By mouse');
  await save.click();
  assert.equal(await isFocused(card), true);
  assert.equal(await page.locator('.cell-note-editor').count(), 0);
  await write(', by keyboard');
  await page.keyboard.press('Tab');
  assert.equal(await isFocused(save), true);
  await page.keyboard.press('Enter');
  assert.equal(await isFocused(card), true);
  assert.equal(await page.locator('.cell-note-strip:visible').innerText(), 'By mouse, by keyboard');
  // Leaving the editor altogether still closes it.
  await write('!');
  await page.locator('.variant-note-input').first().focus();
  assert.equal(await page.locator('.cell-note-editor').count(), 0);
});

test('gallery cards go to one column on a phone', { timeout: 60000 }, async (t) => {
  const fixture = await browserFixture(t, { example: 'matrix-32.md', all: false });
  const { page } = fixture;
  await openGalleries(fixture, ['one'], 'columns: 2\n');
  const columns = () =>
    page
      .locator('.gallery-1d-card')
      .evaluateAll<number, HTMLElement>(
        (cards) => new Set(cards.map((card) => card.getBoundingClientRect().left)).size,
      );
  assert.equal(await columns(), 2);
  await page.setViewportSize({ width: 480, height: 800 });
  assert.equal(await columns(), 1);
});

test('a blind gallery reveals its labels only when allow_unblind says so', { timeout: 60000 }, async (t) => {
  const fixture = await browserFixture(t, { example: 'matrix-32.md', all: false });
  const { page, store, c } = fixture;
  const toggle = page.locator('[data-focus-key="blind"]');
  const reveal = async () => {
    await page.locator('.shot-card').first().focus();
    await page.keyboard.press('b');
    return (await page.locator('.matrix-table').innerText()).includes('Crisp Neutral');
  };
  assert.equal(await toggle.count(), 1);
  assert.equal(await reveal(), true);
  for (const line of ['allow_unblind: false', '']) {
    store.update(c.meta.id, c.markdown.replace('allow_unblind: true', line));
    await page.reload();
    await page.locator('.shot-card').first().waitFor();
    assert.equal(await toggle.count(), 0);
    assert.equal(await reveal(), false);
  }
  await openGalleries(fixture, ['one']);
  assert.equal(await toggle.count(), 1);
});
