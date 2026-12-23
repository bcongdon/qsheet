// Reading and writing the store's files.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { errorField, httpError } from '../core/errors.ts';

/**
 * Write a whole file or nothing: readers never see a partial one. Anything but a string or Buffer becomes JSON.
 * `durable` also waits for the disk, so the file survives a power cut; that takes milliseconds rather than microseconds.
 */
export function atomicWrite(
  target: string,
  value: unknown,
  { durable = false }: { durable?: boolean } = {},
): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const isRaw = typeof value === 'string' || Buffer.isBuffer(value);
  const temporary = `${target}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(temporary, isRaw ? value : JSON.stringify(value, null, 2) + '\n', { flush: durable });
    fs.renameSync(temporary, target);
  } finally {
    try {
      fs.unlinkSync(temporary);
    } catch {} // already renamed
  }
}

/** The file's contents as `T`, which is on the caller to know: nothing checks it. */
export function readJSON<T>(file: string, fallback: T): T;
export function readJSON<T>(file: string): T | null;
export function readJSON<T>(file: string, fallback: T | null = null): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch (error) {
    if (errorField(error, 'code') === 'ENOENT') return fallback;
    throw error;
  }
}

/** Resolve a path from a URL or a document to a real file inside `root`, or throw a 403. */
export function jailedPath(root: string, relative: string): string {
  let name;
  try {
    name = decodeURIComponent(relative);
  } catch {
    throw httpError(403, 'Invalid asset path');
  }
  if (name.includes('\0') || name.split(/[\\/]/).includes('..') || path.isAbsolute(name))
    throw httpError(403, 'Asset path is outside assetRoot');
  // Compare real paths, so a symlink inside the root can't lead out of it.
  const jail = fs.realpathSync(root);
  const candidate = fs.realpathSync(path.resolve(jail, name));
  if (candidate !== jail && !candidate.startsWith(jail + path.sep))
    throw httpError(403, 'Asset symlink escapes assetRoot');
  return candidate;
}
