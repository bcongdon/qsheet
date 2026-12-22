import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
export const defaultStore = () =>
  process.env.QSHEET_DIR ||
  path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state'), 'qsheet');
export function readConfig(store = defaultStore()) {
  try {
    return JSON.parse(fs.readFileSync(path.join(store, 'config.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}
export function settings(options = {}) {
  const store = path.resolve(options.store || defaultStore());
  const config = readConfig(store);
  const port = Number(options.port || process.env.QSHEET_PORT || config.port || 4242);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Port must be between 1 and 65535');
  let publicUrl =
    options.publicUrl || options['public-url'] || process.env.QSHEET_PUBLIC_URL || config.publicUrl;
  if (publicUrl === 'auto') {
    publicUrl = undefined;
    try {
      const status = JSON.parse(
        execFileSync('tailscale', ['serve', 'status', '--json'], {
          encoding: 'utf8',
          timeout: 1500,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
      for (const [host, web] of Object.entries(status.Web || {}))
        for (const [prefix, handler] of Object.entries(web.Handlers || {}))
          if (handler.Proxy === `http://127.0.0.1:${port}` || handler.Proxy === `http://localhost:${port}`)
            publicUrl = `https://${host}${prefix === '/' ? '' : prefix}`;
    } catch {}
  }
  if (publicUrl && !/^https?:$/.test(new URL(publicUrl).protocol))
    throw Error('publicUrl must be an HTTP(S) URL');
  return {
    store,
    port,
    publicUrl: (publicUrl || `http://127.0.0.1:${port}`).replace(/\/$/, ''),
    token: options['auth-token'] || process.env.QSHEET_TOKEN || config.token,
    safeHtml: Boolean(options['safe-html'] || process.env.QSHEET_SAFE_HTML === '1' || config.safeHtml),
  };
}
export async function doctor(options = {}) {
  const s = settings(options),
    lines = [];
  const ok = Number(process.versions.node.split('.')[0]) >= 22;
  lines.push(`${ok ? 'OK' : 'FAIL'} Node ${process.versions.node} (requires 22+)`);
  try {
    const response = await fetch(`http://127.0.0.1:${s.port}/api/health`, {
      headers: s.token ? { Authorization: `Bearer ${s.token}` } : {},
      signal: AbortSignal.timeout(1500),
    });
    lines.push(response.ok ? 'OK Daemon healthy' : 'Warning: daemon returned ' + response.status);
  } catch {
    lines.push('OK Daemon stopped; create starts it automatically.');
  }
  if (s.publicUrl !== `http://127.0.0.1:${s.port}`)
    try {
      const r = await fetch(s.publicUrl, { signal: AbortSignal.timeout(2000) });
      lines.push(`Public URL: ${r.status}`);
    } catch {
      lines.push('Warning: publicUrl is unreachable.');
    }
  if (process.env.SSH_CONNECTION && s.publicUrl === `http://127.0.0.1:${s.port}`)
    lines.push('SSH session: configure publicUrl or forward the qsheet port.');
  try {
    const status = execFileSync('tailscale', ['funnel', 'status', '--json'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const j = JSON.parse(status);
    if (
      JSON.stringify(j).includes(':' + s.port) &&
      (Object.values(j.AllowFunnel || {}).some(Boolean) || JSON.stringify(j).includes('true'))
    )
      lines.push('Warning: Tailscale Funnel exposes the qsheet port publicly.');
  } catch {}
  return { ok, lines };
}
