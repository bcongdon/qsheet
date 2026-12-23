// Retakes the pictures in docs/screenshots/ from the examples. Build first.
import fs from 'node:fs';
import path from 'node:path';
import { browserFixture, root } from '../test/browser-helper.ts';

const out = path.join(root, 'docs/screenshots');
const cleanup: (() => unknown)[] = [];
const { page, base, canvases } = await browserFixture({ after: (fn) => cleanup.push(fn) });
await page.setViewportSize({ width: 1360, height: 900 });

const canvasUrl = (example: string) => `/c/${canvases[example].meta.id}`;
async function open(where: string) {
  await page.goto(base + where);
  await page.waitForFunction(() => window.__QSHEET_READY__ === true);
  await page.waitForTimeout(800);
}
async function shoot(name: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, `qsheet-${name}.png`), animations: 'disabled' });
}
async function shootBothThemes(name: string) {
  await shoot(`${name}-light`);
  await page.locator('#topbarThemeToggleBtn').click();
  await shoot(`${name}-dark`);
  await page.locator('#topbarThemeToggleBtn').click();
}

fs.mkdirSync(out, { recursive: true });
const row = page.locator('[data-block-id="pr_triage"] .triage-row').nth(1);
await row.getByRole('radio', { name: 'Approve', exact: true }).click();
await row.locator('.note-add').click();
await page.keyboard.type('Safe with max_retries=2');
await shootBothThemes('canvas');
await open('/');
await shootBothThemes('inbox');
await open(canvasUrl('kitchen-sink.md'));
await shoot('kitchen-sink');
await open(canvasUrl('matrix-32.md'));
await shoot('matrix-light');
await page.locator('.shot-card').first().focus();
await page.keyboard.press('Space');
await page.waitForTimeout(400);
await page.keyboard.press('c');
await shoot('matrix-lightbox');
for (const fn of cleanup) await fn();
