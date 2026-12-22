// Makes sure a daemon of this version is running, starting one in the background if it isn't.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { authHeaders } from './config.mjs';
import { releaseLock, removeStaleLock, tryLock } from './lock.mjs';
import { PACKAGE_ROOT, VERSION, buildId } from './package-info.mjs';

const DAEMON_SCRIPT = fileURLToPath(new URL('./daemon.mjs', import.meta.url));
const LOCK_TIMEOUT_MS = 3000;
const START_TIMEOUT_MS = 2500;

const pause = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

/** One JSON request to the daemon. Rejects when it can't be reached, is slow or answers with an error. */
function request({ port, token }, method, pathname, body) {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const headers = authHeaders(token);
  if (data) {
    headers['Content-Type'] = 'application/json';
    headers['X-Qsheet-Request'] = '1';
    headers['Content-Length'] = Buffer.byteLength(data);
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        text += chunk;
      });
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}: ${text}`));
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

const health = (address) => request(address, 'GET', '/api/health');

async function tryHealth(address) {
  try {
    return await health(address);
  } catch {
    return null;
  }
}

async function stopDaemon(address) {
  for (let attempt = 0; ; attempt++) {
    try {
      await request(address, 'POST', '/api/admin/shutdown', {});
      break;
    } catch (error) {
      // 409: it is saving a submission.
      if (!error.message.startsWith('HTTP 409') || attempt >= 50) throw error;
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
const isCurrent = ({ version, root, build }) =>
  version === VERSION && !!root && (root !== PACKAGE_ROOT || build === buildId());

/** The running daemon's health, or null if one has to be started. Stops one running older code, as after a pull. */
async function findCompatible(directory, address) {
  const current = await tryHealth(address);
  if (!current) return null;
  if (current.store && path.resolve(current.store) !== directory)
    throw new Error(`Port ${address.port} belongs to a different qsheet store: ${current.store}`);
  if (isCurrent(current)) return current;
  await stopDaemon(address);
  return null;
}

function spawnDaemon(directory, logFile, { port, fixedPublicUrl, token, safeHtml }) {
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

async function startAndWait(directory, address, options) {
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
export async function ensureDaemon({ store, port = 4242, fixedPublicUrl, token, safeHtml = false }) {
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
