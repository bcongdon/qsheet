// The command line. Each command gets { args, options, config, store }: `args` is what follows its name, and
// `config` the settings from config.mjs. A thrown error is printed as is, with exit code 1.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { normalizeAccent } from '../core/accent.mjs';
import { parseArgs } from './args.mjs';
import { authHeaders, localURL, readConfig, settings, writeConfig } from './config.mjs';
import { startDaemon } from './daemon.mjs';
import { doctor } from './doctor.mjs';
import { ensureDaemon } from './ensure-daemon.mjs';
import { VERSION } from './package-info.mjs';
import { Store } from './store.mjs';
import { markdownSummary } from './summary.mjs';
import { watchSubmissions } from './watch.mjs';

const commands = {
  create,
  update,
  read,
  list,
  watch,
  archive,
  render,
  serve,
  config: configure,
  doctor: runDoctor,
};

const HELP = `qsheet ${VERSION}: a decision canvas for agents

Usage: qsheet <${Object.keys(commands).join('|')}> [arguments]

Create: qsheet create review.md --json
Static: qsheet render review.md --static -o review.html
Watch: qsheet watch <id> --once --quiet-start --since-rev 1
Accent: qsheet config set accent "#2563eb"   (qsheet config unset accent restores the default)`;

export async function main(argv) {
  const { options, positional } = parseArgs(argv);
  const [name, ...args] = positional;
  if (!name || options.help) {
    console.log(HELP);
    return;
  }
  const config = settings(options);
  const store = new Store(config.store);
  if (!Object.hasOwn(commands, name)) throw new Error(`Unknown command: ${name}`);
  await commands[name]({ args, options, config, store });
}

const printJSON = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n');

/** A file's text, or standard input for `-`. */
const readSource = (file) => fs.readFileSync(file === '-' ? 0 : file, 'utf8');

/** Where a source file's relative image paths start from. */
const assetRootFor = (file, options) =>
  path.resolve(options['asset-root'] || (file === '-' ? process.cwd() : path.dirname(file)));

const publishOptions = (file, options, config) => ({
  ...options,
  sourcePath: file === '-' ? undefined : path.resolve(file),
  assetRoot: assetRootFor(file, options),
  copyAssets: !options['no-copy-assets'],
  safeHtml: config.safeHtml,
});

async function create({ args: [file], options, config, store }) {
  if (!file) throw new Error('Usage: qsheet create <file|->');
  const canvas = store.create(readSource(file), publishOptions(file, options, config));
  await announce(canvas.meta, options, config);
}

async function update({ args: [id, file], options, config, store }) {
  if (!file) throw new Error('Usage: qsheet update <id> <file|->');
  const canvas = store.update(id, readSource(file), publishOptions(file, options, config));
  await announce(canvas.meta, options, config);
}

/** Make sure a published canvas can be opened, then say where it is. */
async function announce({ id, currentRev }, options, config) {
  if (!options['no-serve']) await ensureDaemon(config);
  const query = config.token ? `?t=${encodeURIComponent(config.token)}` : '';
  const url = `${config.publicUrl}/c/${id}${query}`;
  if (options.json)
    printJSON({
      id,
      rev: currentRev,
      url,
      localUrl: `${localURL(config.port)}/c/${id}`,
      inbox: `${config.publicUrl}/`,
      store: config.store,
    });
  else console.log(url);
  if (options.open) openInBrowser(url);
}

function openInBrowser(url) {
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
}

function list({ options, store }) {
  const status = ['all', 'submitted', 'archived', 'pending'].find((name) => options[name]);
  const canvases = store.list({ status, session: options.session });
  if (options.json) {
    printJSON(canvases);
    return;
  }
  for (const { id, currentRev, status: state, title } of canvases)
    console.log(`${id}\tv${currentRev}\t${state}\t${title}`);
}

function read({ args: [id], options, store }) {
  if (!id) throw new Error('Usage: qsheet read <id>');
  const revision = options.rev === 'latest' ? undefined : options.rev;
  const canvas = store.get(id, { rev: revision });
  const responses = store
    .submissions(id)
    .filter(({ submissionId }) => !revision || submissionId.startsWith(`v${revision}-`));
  const latest = responses.at(-1);
  const format = options.format || 'json';
  if (format === 'markdown' || format === 'both')
    process.stdout.write(markdownSummary(latest?.submission, canvas.meta, latest?.path));
  if (format === 'json' || format === 'both') {
    if (options.submission === 'all') printJSON(responses.map(({ submission }) => submission));
    else printJSON(latest?.submission || unansweredCanvas(canvas, options));
  }
}

/** What `read` prints before there is a response: the canvas with any draft, without its source unless asked. */
function unansweredCanvas(canvas, options) {
  return options['include-source'] ? canvas : { ...canvas, markdown: undefined, document: undefined };
}

async function watch({ args: [id], options, config }) {
  if (!id && !options.all) throw new Error('Usage: qsheet watch <id> or --all');
  await watchSubmissions(id, options, config);
}

function archive({ args: [id], store }) {
  store.archive(id);
  console.log(`Archived ${id}`);
}

async function render({ args: [file], options }) {
  if (!file || !options.o) throw new Error('Usage: qsheet render <file|-> --static -o <out.html>');
  // Not written yet; README.md says so.
  const { compileStatic } = await import('./static-compiler.mjs');
  const output = path.resolve(options.o);
  await compileStatic(readSource(file), { ...options, output, assetRoot: assetRootFor(file, options) });
  console.log(output);
}

async function serve({ options, config }) {
  if (options.status) return printDaemonStatus(config);
  if (options.stop) return stopDaemon(config);
  if (options.foreground) {
    await startDaemon(config);
    return;
  }
  await ensureDaemon(config);
  console.log(`qsheet listening on ${config.publicUrl}`);
}

async function printDaemonStatus({ port, token }) {
  try {
    const response = await fetch(`${localURL(port)}/api/health`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    printJSON(await response.json());
  } catch {
    console.log('Daemon stopped');
  }
}

async function stopDaemon({ port, token }) {
  const response = await fetch(`${localURL(port)}/api/admin/shutdown`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Qsheet-Request': '1', ...authHeaders(token) },
    body: '{}',
  });
  if (!response.ok) throw new Error(`Shutdown failed: ${response.status}`);
  console.log('Daemon stopped');
}

function configure({ args: [action, key, value], config: { store } }) {
  const saved = readConfig(store);
  if (action === 'set') {
    if (!key || value === undefined) throw new Error('Usage: qsheet config set <key> <value>');
    writeConfig(store, { ...saved, [key]: parseSetting(key, value) });
  } else if (action === 'unset') {
    delete saved[key];
    writeConfig(store, saved);
  } else if (action === 'get') printJSON(saved[key] ?? null);
  else printJSON(saved);
}

/** Settings are JSON, so `4300` and `true` keep their type. Anything that isn't JSON is taken as text. */
function parseSetting(key, text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    value = text;
  }
  if (key !== 'accent') return value;
  const color = normalizeAccent(value);
  if (!color)
    throw new Error(
      'accent must be a hex color such as "#2563eb". To go back to the default: qsheet config unset accent',
    );
  return color;
}

async function runDoctor({ options }) {
  const { ok, lines } = await doctor(options);
  console.log(lines.join('\n'));
  if (!ok) process.exitCode = 1;
}
