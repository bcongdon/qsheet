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

/** Whether Tailscale Funnel looks to be putting a port on the public internet. */
export function isFunneled(port) {
  try {
    const status = tailscaleStatus('funnel');
    const text = JSON.stringify(status);
    const isOn = Object.values(status.AllowFunnel || {}).some(Boolean) || text.includes('true');
    return isOn && text.includes(`:${port}`);
  } catch {
    return false;
  }
}
