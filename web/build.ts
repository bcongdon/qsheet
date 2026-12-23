import { build } from 'esbuild';
import type { BuildOptions } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const web = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(web);
fs.rmSync(`${root}/dist`, { recursive: true, force: true });
fs.mkdirSync(`${root}/dist/vendor/fonts`, { recursive: true });
const bundle = (options: Omit<BuildOptions, 'metafile'>) =>
  build<BuildOptions & { metafile: true }>({
    bundle: true,
    minify: true,
    logLevel: 'warning',
    absWorkingDir: web,
    metafile: true,
    ...options,
  });
const builds = await Promise.all([
  bundle({
    entryPoints: ['node_modules/js-yaml/dist/js-yaml.mjs'],
    format: 'esm',
    platform: 'node',
    outfile: `${root}/cli/vendor/js-yaml.mjs`,
  }),
  // Mermaid is by far the largest, and one page needs little of it. The chunks' names include a hash of their content.
  bundle({
    entryPoints: { mermaid: 'mermaid' },
    format: 'esm',
    splitting: true,
    outdir: `${root}/dist/vendor`,
    chunkNames: 'chunks/[name]-[hash]',
  }),
  bundle({ entryPoints: ['src/app.ts'], format: 'iife', outfile: `${root}/dist/core.js` }),
  ...Object.entries({
    prism: 'prismjs',
    viz: '@viz-js/viz',
    katex: 'katex',
    dompurify: 'dompurify',
  }).map(([name, pkg]) =>
    bundle({
      stdin: {
        contents: `import * as engine from '${pkg}';window.__QSHEET_ENGINES__ ||= {};window.__QSHEET_ENGINES__.${name}=engine;`,
        resolveDir: web,
      },
      format: 'iife',
      outfile: `${root}/dist/vendor/${name}.js`,
    }),
  ),
]);
fs.cpSync(`${web}/src/art`, `${root}/dist/art`, { recursive: true });
// Every browser that can run qsheet reads woff2, so KaTeX's older font formats are left out.
const katex = `${web}/node_modules/katex/dist`;
fs.writeFileSync(
  `${root}/dist/vendor/katex.css`,
  fs
    .readFileSync(`${katex}/katex.min.css`, 'utf8')
    .replace(/,url\(fonts\/[^)]*\.(?:woff|ttf)\) format\("[a-z]+"\)/g, '')
    .replace(/url\((fonts\/[^)]*)\)/g, (_, font) => {
      const bytes = fs.readFileSync(`${katex}/${font}`);
      fs.writeFileSync(`${root}/dist/vendor/${font}`, bytes);
      return `url(${font}?v=${createHash('sha256').update(bytes).digest('hex').slice(0, 12)})`;
    }),
);
// Everything bundled above is redistributed, so its licence text ships with it. The list comes from what esbuild actually read.
const packages = new Map();
for (const file of builds.flatMap((b) => Object.keys(b.metafile.inputs))) {
  const dir = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
  if (!dir) continue;
  const { name, version, license } = JSON.parse(fs.readFileSync(path.join(web, dir, 'package.json'), 'utf8'));
  if (!name || packages.has(`${name}@${version}`)) continue;
  const texts = fs
    .readdirSync(path.join(web, dir))
    .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f))
    .map((f) => fs.readFileSync(path.join(web, dir, f), 'utf8').trim());
  packages.set(
    `${name}@${version}`,
    `${name} ${version} (${typeof license === 'string' ? license : license?.type || 'see text'})\n\n${texts.join('\n\n') || 'No licence file in the package; see its package.json licence field above.'}`,
  );
}
// Compiled into viz's WebAssembly, so esbuild can't see them.
packages.set(
  'graphviz',
  'Graphviz (EPL-1.0), compiled to WebAssembly inside @viz-js/viz\n\nSource: https://gitlab.com/graphviz/graphviz\nLicence: https://www.eclipse.org/legal/epl-v10.html',
);
packages.set(
  'libexpat',
  'Expat (MIT), compiled to WebAssembly inside @viz-js/viz\n\nSource and licence: https://github.com/libexpat/libexpat/blob/master/COPYING',
);
fs.writeFileSync(
  `${root}/THIRD_PARTY_LICENSES.txt`,
  `Libraries bundled into dist/ and cli/vendor/, with their licences.\n\n${[...packages.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, text]) => text)
    .join(`\n\n${'-'.repeat(80)}\n\n`)}\n`,
);
console.log('Built qsheet core, YAML parser, and local engines.');
