// Settings: command-line flags first, then environment variables, then `config.json` in the store.
import os from 'node:os';
import path from 'node:path';
import { atomicWrite, readJSON } from './files.mjs';
import { servedURL } from './tailscale.mjs';

export function defaultStore() {
  const state = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state');
  return process.env.QSHEET_DIR || path.join(state, 'qsheet');
}

const configFile = (store) => path.join(store, 'config.json');

export const readConfig = (store) => readJSON(configFile(store), {});

export const writeConfig = (store, config) => atomicWrite(configFile(store), JSON.stringify(config, null, 2));

export const localURL = (port) => `http://127.0.0.1:${port}`;

export const authHeaders = (token) => (token ? { Authorization: `Bearer ${token}` } : {});

/** The public URL a setting stands for, or undefined if it's unset or `auto` finds nothing. */
export function resolvePublicURL(configured, port) {
  const url = configured === 'auto' ? servedURL(port) : configured;
  if (!url) return undefined;
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('publicUrl must be an HTTP(S) URL');
  return url.replace(/\/$/, '');
}

export function settings(options = {}) {
  const { env } = process;
  const store = path.resolve(options.store || defaultStore());
  const config = readConfig(store);
  const port = Number(options.port || env.QSHEET_PORT || config.port || 4242);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Port must be between 1 and 65535');
  const givenUrl = options.publicUrl || options['public-url'] || env.QSHEET_PUBLIC_URL;
  const fixedPublicUrl = resolvePublicURL(givenUrl, port);
  return {
    store,
    port,
    publicUrl:
      fixedPublicUrl ?? resolvePublicURL(givenUrl ? undefined : config.publicUrl, port) ?? localURL(port),
    /** Only what a flag or the environment gave. A server follows `config.json` for the rest while it runs. */
    fixedPublicUrl,
    token: options['auth-token'] || env.QSHEET_TOKEN || config.token,
    safeHtml: Boolean(options['safe-html'] || env.QSHEET_SAFE_HTML === '1' || config.safeHtml),
  };
}
