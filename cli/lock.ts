// Lock files, so that the daemon and CLI processes working on the same store take turns.
import fs from 'node:fs';
import { errorField, httpError } from '../core/errors.ts';

const STALE_LOCK_MS = 3000;
const WAIT_MS = 5;
const GIVE_UP_MS = 3000;

/** Whether the process that took a lock is gone. */
function isStale(lock: string): boolean {
  let pid: unknown;
  try {
    pid = (JSON.parse(fs.readFileSync(lock, 'utf8')) as { pid?: unknown }).pid;
  } catch {}
  // Its owner may not have written its process ID yet, so give it a moment.
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid < 1)
    return Date.now() - fs.statSync(lock).mtimeMs > STALE_LOCK_MS;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return errorField(error, 'code') === 'ESRCH';
  }
}

export function removeStaleLock(lock: string): boolean {
  try {
    if (!isStale(lock)) return false;
    fs.unlinkSync(lock);
    return true;
  } catch {
    return false; // released in the meantime
  }
}

/** Returns the lock's file handle, or null if another process holds it. */
export function tryLock(lock: string): number | null {
  let handle: number;
  try {
    handle = fs.openSync(lock, 'wx');
  } catch (error) {
    if (errorField(error, 'code') === 'EEXIST') return null;
    throw error;
  }
  fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, at: Date.now() }));
  return handle;
}

export function releaseLock(lock: string, handle: number): void {
  fs.closeSync(handle);
  fs.rmSync(lock, { force: true });
}

/** Run `action` while holding `lock`. It has to be synchronous and quick: others block until it is done. */
export function withLock<T>(lock: string, action: () => T): T {
  const deadline = Date.now() + GIVE_UP_MS;
  let handle = tryLock(lock);
  while (handle === null) {
    if (!removeStaleLock(lock)) {
      if (Date.now() >= deadline) throw httpError(503, 'Something else is changing this canvas; try again');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, WAIT_MS);
    }
    handle = tryLock(lock);
  }
  try {
    return action();
  } finally {
    releaseLock(lock, handle);
  }
}
