import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// Extract only the reference's pure fixture data and SVG renderer. No DOM or
// mock application code executes; the app loads these ordinary local images.
const root = fileURLToPath(new URL('../', import.meta.url));
const reference = fs.readFileSync(path.join(root, 'spec-assets/reference-ui.html'), 'utf8');
const data = reference.slice(
  reference.indexOf('  var VARIANTS = ['),
  reference.indexOf('  /* =========================================================\n     APPLICATION STATE'),
);
const start = reference.indexOf('  function renderVariantScreenSVG(');
const render = reference.slice(
  start,
  reference.indexOf(
    '  /* =========================================================\n     RENDER: RAIL',
    start,
  ),
);
const context = vm.createContext({});
vm.runInContext(data + '\n' + render, context, { timeout: 1000 });
const directory = path.join(root, 'examples/assets/matrix');
fs.mkdirSync(directory, { recursive: true });
for (const variant of context.VARIANTS)
  for (const screen of context.SCREENS) {
    const svg = context
      .renderVariantScreenSVG(variant.id, screen.id, 'meet')
      .replace('<svg ', '<svg width="1280" height="800" ');
    fs.writeFileSync(path.join(directory, `${variant.id.toLowerCase()}-${screen.id}.svg`), svg + '\n');
  }
const rows = context.SCREENS.map((screen) => ({ id: screen.id, label: screen.label }));
const variants = context.VARIANTS.map((variant) => ({
  id: variant.id,
  label: variant.name,
  subtitle: variant.spec,
  images: Object.fromEntries(
    rows.map((row) => [row.id, `./assets/matrix/${variant.id.toLowerCase()}-${row.id}.svg`]),
  ),
}));
const document = [
  '---',
  'title: UI Redesign — 4 Variants × 8 Screens',
  'session: design-system',
  'harness: codex',
  'summary: 32 screenshots across four visual directions',
  '---',
  '',
  '```qsheet:gallery',
  'id: settings_redesign',
  'prompt: Compare the four visual directions across all eight screens',
  'mode: single',
  'blind: true',
  'allow_unblind: true',
  'density: medium',
  'allow_variant_notes: true',
  'allow_cell_notes: true',
  'rows:',
  ...rows.map((row) => '  - ' + JSON.stringify(row)),
  'variants:',
  ...variants.map((variant) => '  - ' + JSON.stringify(variant)),
  '```',
  '',
].join('\n');
fs.writeFileSync(path.join(root, 'examples/matrix-32.md'), document);
console.log('Generated 32 distinct SVG screenshots and matrix-32.md.');
