import type { CanvasMode } from '../core/types.ts';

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

/** A switch is `true`; `--json=no` makes it text, which counts as set too. */
type Switch = string | true;

/** The parsed flags. The ones qsheet knows are named; any other `--flag` is kept as text. */
export interface Options {
  // Switches, as listed above.
  json?: Switch;
  open?: Switch;
  'no-serve'?: Switch;
  'no-copy-assets'?: Switch;
  static?: Switch;
  'safe-html'?: Switch;
  'inline-images'?: Switch;
  'no-inline-images'?: Switch;
  once?: Switch;
  'quiet-start'?: Switch;
  all?: Switch;
  pending?: Switch;
  submitted?: Switch;
  archived?: Switch;
  'include-source'?: Switch;
  daemon?: Switch;
  foreground?: Switch;
  status?: Switch;
  stop?: Switch;
  help?: Switch;
  // Flags with a value.
  store?: string;
  port?: string;
  publicUrl?: string;
  'public-url'?: string;
  'auth-token'?: string;
  'asset-root'?: string;
  'since-rev'?: string;
  after?: string;
  events?: string;
  timeout?: string;
  session?: string;
  rev?: string;
  format?: string;
  submission?: string;
  title?: string;
  /** Not checked: `--mode` stores whatever text it is given. */
  mode?: CanvasMode;
  tags?: string;
  harness?: string;
  note?: string;
  summary?: string;
  o?: string;
  [flag: string]: string | true | undefined;
}

export function parseArgs(args: string[]): { options: Options; positional: string[] } {
  const options: Options = {};
  const positional: string[] = [];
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
