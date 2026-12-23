import type { Options } from './args.ts';
import { authHeaders, localURL, settings, type Settings } from './config.ts';
import { isFunneled } from './tailscale.ts';

async function checkDaemon({ port, token }: Pick<Settings, 'port' | 'token'>): Promise<string> {
  try {
    const response = await fetch(`${localURL(port)}/api/health`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(1500),
    });
    return response.ok ? 'OK Daemon healthy' : `Warning: daemon returned ${response.status}`;
  } catch {
    return 'OK Daemon stopped; create starts it automatically.';
  }
}

async function checkPublicURL(publicUrl: string): Promise<string> {
  try {
    const response = await fetch(publicUrl, { signal: AbortSignal.timeout(2000) });
    return `Public URL: ${response.status}`;
  } catch {
    return 'Warning: publicUrl is unreachable.';
  }
}

/** Check the setup. `ok` is false only for what stops qsheet from working at all. */
export async function doctor(options: Options = {}): Promise<{ ok: boolean; lines: string[] }> {
  const config = settings(options);
  const isLocalOnly = config.publicUrl === localURL(config.port);
  const ok = Number(process.versions.node.split('.')[0]) >= 22;
  const lines = [`${ok ? 'OK' : 'FAIL'} Node ${process.versions.node} (requires 22+)`];
  lines.push(await checkDaemon(config));
  if (!isLocalOnly) lines.push(await checkPublicURL(config.publicUrl));
  if (isLocalOnly && process.env.SSH_CONNECTION)
    lines.push('SSH session: configure publicUrl or forward the qsheet port.');
  if (isFunneled(config.port)) lines.push('Warning: Tailscale Funnel exposes the qsheet port publicly.');
  return { ok, lines };
}
