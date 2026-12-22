// Flags that stand alone. Any other `--flag` takes a value: `--flag value` or `--flag=value`.
const SWITCHES = new Set([
  'json',
  'open',
  'no-serve',
  'no-copy-assets',
  'static',
  'safe-html',
  'inline-images',
  'no-inline-images',
  'once',
  'quiet-start',
  'all',
  'pending',
  'submitted',
  'archived',
  'include-source',
  'daemon',
  'foreground',
  'status',
  'stop',
  'help',
]);

export function parseArgs(args) {
  const options = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-o') {
      options.o = args[++i];
      continue;
    }
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const name = arg.slice(2, equals < 0 ? undefined : equals);
    if (equals >= 0) options[name] = arg.slice(equals + 1);
    else options[name] = SWITCHES.has(name) ? true : args[++i];
    if (options[name] === undefined) throw new Error(`Missing value for --${name}`);
  }
  return { options, positional };
}
