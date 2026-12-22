// Asks the Tailscale CLI, if there is one, how this machine's ports are exposed. Only ever reads.
import { execFileSync } from 'node:child_process';

function tailscaleStatus(command) {
  const output = execFileSync('tailscale', [command, 'status', '--json'], {
    encoding: 'utf8',
    timeout: 1500,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(output);
}

/** The HTTPS address `tailscale serve` gives a local port, or undefined. */
export function servedURL(port) {
  const targets = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  let url;
  try {
    for (const [host, web] of Object.entries(tailscaleStatus('serve').Web || {})) {
      for (const [prefix, handler] of Object.entries(web.Handlers || {})) {
        if (targets.includes(handler.Proxy)) url = `https://${host}${prefix === '/' ? '' : prefix}`;
      }
    }
  } catch {} // not installed, or not running
  return url;
}

/**
 * Whether a serve config puts a local port on the public internet. The config lists every address `tailscale serve`
 * answers; `AllowFunnel` says which of them are public.
 */
export function isFunneledBy(config, port) {
  const ours = new RegExp(`//(127\\.0\\.0\\.1|localhost):${port}(/|$)`);
  const leadsHere = (host) =>
    Object.values(config.Web?.[host]?.Handlers || {}).some((handler) => ours.test(handler.Proxy));
  const publicHosts = Object.entries(config.AllowFunnel || {}).filter(([, isPublic]) => isPublic === true);
  if (publicHosts.some(([host]) => leadsHere(host))) return true;
  // A funnel started without --bg is listed under its own session.
  return Object.values(config.Foreground || {}).some((session) => isFunneledBy(session, port));
}

export function isFunneled(port) {
  try {
    return isFunneledBy(tailscaleStatus('funnel'), port);
  } catch {
    return false; // not installed, or not running
  }
}
