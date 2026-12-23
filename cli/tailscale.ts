// Asks the Tailscale CLI, if there is one, how this machine's ports are exposed. Only ever reads.
import { execFileSync } from 'node:child_process';

/** The part of `tailscale serve status --json` and `funnel status --json` that is read here. */
export interface ServeConfig {
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string; Path?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  /** A funnel started without --bg, by session. */
  Foreground?: Record<string, ServeConfig>;
}

function tailscaleStatus(command: 'serve' | 'funnel'): ServeConfig {
  const output = execFileSync('tailscale', [command, 'status', '--json'], {
    encoding: 'utf8',
    timeout: 1500,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(output) as ServeConfig;
}

/** The HTTPS address `tailscale serve` gives a local port, or undefined. */
export function servedURL(port: number): string | undefined {
  const targets = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  let url: string | undefined;
  try {
    for (const [host, web] of Object.entries(tailscaleStatus('serve').Web || {})) {
      for (const [prefix, handler] of Object.entries(web.Handlers || {})) {
        if (handler.Proxy && targets.includes(handler.Proxy))
          url = `https://${host}${prefix === '/' ? '' : prefix}`;
      }
    }
  } catch {} // not installed, or not running
  return url;
}

/**
 * Whether a serve config puts a local port on the public internet. The config lists every address `tailscale serve`
 * answers; `AllowFunnel` says which of them are public.
 */
export function isFunneledBy(config: ServeConfig, port: number): boolean {
  const ours = new RegExp(`//(127\\.0\\.0\\.1|localhost):${port}(/|$)`);
  const leadsHere = (host: string) =>
    Object.values(config.Web?.[host]?.Handlers || {}).some((handler) => ours.test(String(handler.Proxy)));
  const publicHosts = Object.entries(config.AllowFunnel || {}).filter(([, isPublic]) => isPublic === true);
  if (publicHosts.some(([host]) => leadsHere(host))) return true;
  // A funnel started without --bg is listed under its own session.
  return Object.values(config.Foreground || {}).some((session) => isFunneledBy(session, port));
}

export function isFunneled(port: number): boolean {
  try {
    return isFunneledBy(tailscaleStatus('funnel'), port);
  } catch {
    return false; // not installed, or not running
  }
}
