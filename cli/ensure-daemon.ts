// Makes sure a daemon of this version is running, starting one in the background if it isn't.
import fs from 'node:fs';
import http from 'node:http';
import type { OutgoingHttpHeaders } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { messageOf } from '../core/errors.ts';
import { authHeaders, type Settings } from './config.ts';
import type { DaemonHealth } from './daemon.ts';
import { releaseLock, removeStaleLock, tryLock } from './lock.ts';
import { PACKAGE_ROOT, VERSION, buildId } from './package-info.ts';

const DAEMON_SCRIPT = fileURLToPath(new URL('./daemon.ts', import.meta.url));
const LOCK_TIMEOUT_MS = 3000;
const START_TIMEOUT_MS = 2500;

/** Where the daemon listens, and the token it asks for. */
interface Address {
  port: number;
  token?: string;
}

const pause = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

/** One JSON request to the daemon. Rejects when it can't be reached, is slow or answers with an error. */
function request(
  { port, token }: Address,
  method: string,
  pathname: string,
  body?: unknown,
): Promise<unknown> {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const headers: OutgoingHttpHeaders = authHeaders(token);
  if (data) {
    headers['Content-Type'] = 'application/json';
    headers['X-Qsheet-Request'] = '1';
    headers['Content-Length'] = Buffer.byteLength(data);
  }
  return new Promise<unknown>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        text += chunk;
      });
      res.on('end', () => {
        if ((res.statusCode ?? 0) >= 400) return reject(new Error(`HTTP ${res.statusCode}: ${text}`));
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new Error('Daemon returned invalid JSON'));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(1200, () => req.destroy(new Error('Daemon request timed out')));
    req.end(data);
  });
}

// What the daemon says about itself comes over the wire, so it is taken as the daemon's own shape.
const health = async (address: Address) => (await request(address, 'GET', '/api/health')) as DaemonHealth;

async function tryHealth(address: Address): Promise<DaemonHealth | null> {
  try {
    return await health(address);
  } catch {
    return null;
  }
}

async function stopDaemon(address: Address): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await request(address, 'POST', '/api/admin/shutdown', {});
      break;
    } catch (error) {
      // 409: it is saving a submission.
      if (!messageOf(error).startsWith('HTTP 409') || attempt >= 50) throw error;
      await pause();
    }
  }
  for (let attempt = 0; attempt < 25; attempt++) {
    if (!(await tryHealth(address))) return;
    await pause();
  }
  throw new Error('Old qsheet daemon did not shut down');
}

/**
 * Another copy of qsheet at the same version is fine; two copies would otherwise keep replacing each other. A daemon
 * that doesn't say where it runs from is older than this check.
 */
const isCurrent = ({ version, root, build }: DaemonHealth): boolean =>
  version === VERSION && !!root && (root !== PACKAGE_ROOT || build === buildId());

/** The running daemon's health, or null if one has to be started. Stops one running older code, as after a pull. */
async function findCompatible(directory: string, address: Address): Promise<DaemonHealth | null> {
  const current = await tryHealth(address);
  if (!current) return null;
  if (current.store && path.resolve(current.store) !== directory)
    throw new Error(`Port ${address.port} belongs to a different qsheet store: ${current.store}`);
  if (isCurrent(current)) return current;
  await stopDaemon(address);
  return null;
}

/** What the daemon is started with. */
type StartOptions = Pick<Settings, 'port' | 'fixedPublicUrl' | 'token' | 'safeHtml'>;

function spawnDaemon(
  directory: string,
  logFile: string,
  { port, fixedPublicUrl, token, safeHtml }: StartOptions,
): void {
  const log = fs.openSync(logFile, 'a');
  try {
    const child = spawn(process.execPath, [DAEMON_SCRIPT], {
      detached: true,
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        QSHEET_DIR: directory,
        QSHEET_PORT: String(port),
        QSHEET_PUBLIC_URL: fixedPublicUrl || '',
        QSHEET_TOKEN: token || '',
        QSHEET_SAFE_HTML: safeHtml ? '1' : '0',
      },
    });
    child.unref();
  } finally {
    fs.closeSync(log);
  }
}

async function startAndWait(
  directory: string,
  address: Address,
  options: StartOptions,
): Promise<DaemonHealth> {
  const logFile = path.join(directory, 'daemon.log');
  spawnDaemon(directory, logFile, options);
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const current = await tryHealth(address);
    if (current) return current;
    await pause();
  }
  throw new Error(`qsheet daemon did not start; inspect ${logFile}`);
}

/** Returns the daemon's health. Another CLI can safely race this: an O_EXCL lock lets only one of them spawn. */
export async function ensureDaemon({
  store,
  port = 4242,
  fixedPublicUrl,
  token,
  safeHtml = false,
}: Pick<Settings, 'store'> & Partial<StartOptions>): Promise<DaemonHealth> {
  const directory = path.resolve(store);
  const address = { port, token };
  const running = await findCompatible(directory, address);
  if (running) return running;

  fs.mkdirSync(directory, { recursive: true });
  const lock = path.join(directory, 'daemon.lock');
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let handle = tryLock(lock);
  while (handle === null) {
    if (!removeStaleLock(lock)) {
      const started = await findCompatible(directory, address);
      if (started) return started;
      if (Date.now() >= deadline) throw new Error('Timed out waiting for qsheet daemon spawn lock');
      await pause();
    }
    handle = tryLock(lock);
  }
  try {
    // Whoever held the lock before may have started one.
    const started = await findCompatible(directory, address);
    return started || (await startAndWait(directory, address, { port, fixedPublicUrl, token, safeHtml }));
  } finally {
    releaseLock(lock, handle);
  }
}
