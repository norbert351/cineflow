import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalStorageDriver } from './local.js';
import { assertSafeKey } from './types.js';

describe('LocalStorageDriver', () => {
  let dir: string;
  let storage: LocalStorageDriver;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'cineflow-storage-'));
    storage = new LocalStorageDriver(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('round-trips put and get', async () => {
    await storage.put('a/b.txt', new TextEncoder().encode('hello'));
    const body = await storage.get('a/b.txt');
    expect(body).not.toBeNull();
    expect(new TextDecoder().decode(body)).toBe('hello');
  });

  it('returns null for missing keys', async () => {
    expect(await storage.get('nope')).toBeNull();
    expect(await storage.exists('nope')).toBe(false);
  });

  it('lists objects under a prefix recursively', async () => {
    await storage.put('media/v1.mp4', new Uint8Array([1, 2, 3]));
    await storage.put('media/v2.mp4', new Uint8Array([4, 5]));
    await storage.put('other/x.txt', new Uint8Array([9]));
    const objects = await storage.list('media');
    expect(objects.map((o) => o.key)).toEqual(['media/v1.mp4', 'media/v2.mp4']);
    expect(objects[0]?.size).toBe(3);
  });

  it('stat reports size and mtime', async () => {
    await storage.put('x.bin', new Uint8Array([1, 1, 1, 1]));
    const info = await storage.stat('x.bin');
    expect(info?.size).toBe(4);
    expect(info?.lastModified).toBeInstanceOf(Date);
    expect(await storage.stat('missing')).toBeNull();
  });

  it('delete removes and reports false for missing', async () => {
    await storage.put('x.bin', new Uint8Array([1]));
    expect(await storage.delete('x.bin')).toBe(true);
    expect(await storage.delete('x.bin')).toBe(false);
  });

  it('rejects unsafe keys', () => {
    expect(() => assertSafeKey('/abs')).toThrow();
    expect(() => assertSafeKey('../escape')).toThrow();
    expect(() => assertSafeKey('a/../../b')).toThrow();
    expect(() => assertSafeKey('')).toThrow();
    expect(() => assertSafeKey('fine/nested/key.txt')).not.toThrow();
  });
});
