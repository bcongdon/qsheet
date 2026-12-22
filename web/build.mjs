import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const web = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(web);
fs.mkdirSync(`${root}/dist/vendor`, { recursive: true });
const bundle = (options) =>
  build({ bundle: true, minify: true, logLevel: 'warning', absWorkingDir: web, metafile: true, ...options });
const builds = await Promise.all([
  bundle({
    entryPoints: ['node_modules/js-yaml/dist/js-yaml.mjs'],
    format: 'esm',
    platform: 'node',
    outfile: `${root}/cli/vendor/js-yaml.mjs`,
  }),
  bundle({ entryPoints: ['src/app.js'], format: 'iife', outfile: `${root}/dist/core.js` }),
  ...Object.entries({
    prism: 'prismjs',
    mermaid: 'mermaid',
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
const css = fs.readFileSync(`${web}/node_modules/katex/dist/katex.min.css`, 'utf8');
fs.writeFileSync(
  `${root}/dist/vendor/katex.css`,
  css.replace(
    /url\(fonts\/([^)]*)\)/g,
    (_, name) =>
      `url(data:font/${name.endsWith('woff2') ? 'woff2' : 'woff'};base64,${fs.readFileSync(`${web}/node_modules/katex/dist/fonts/${name}`).toString('base64')})`,
  ),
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
