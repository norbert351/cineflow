import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { assertSafeKey, assertSafePrefix, type PutOptions, type StorageDriver, type StoredObject } from './types.js';

/**
 * Filesystem-backed storage. Primary driver for development and single-node
 * deployments; the reference behavior every other driver must match.
 */
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;

  constructor(private readonly rootDir: string) {}

  private resolve(key: string): string {
    assertSafeKey(key);
    return join(this.rootDir, key);
  }

  async put(key: string, body: Uint8Array, options?: PutOptions): Promise<void> {
    const target = this.resolve(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
    if (options?.contentType) {
      // Content type is not persisted on the local driver; callers that need
      // it store it in their own metadata layer.
      void options.contentType;
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return await readFile(this.resolve(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<boolean> {
    try {
      await rm(this.resolve(key), { force: false });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolve(key));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  async list(prefix: string): Promise<StoredObject[]> {
    assertSafePrefix(prefix);
    const base = join(this.rootDir, prefix);
    const results: StoredObject[] = [];
    await this.walk(base, async (filePath) => {
      const info = await stat(filePath);
      results.push({
        key: relative(this.rootDir, filePath).split('\\').join('/'),
        size: info.size,
        lastModified: info.mtime,
      });
    });
    return results.sort((a, b) => a.key.localeCompare(b.key));
  }

  async stat(key: string): Promise<StoredObject | null> {
    try {
      const info = await stat(this.resolve(key));
      return { key, size: info.size, lastModified: info.mtime };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Remove the whole root. Used by tests and asset lifecycle cleanup. */
  async clear(): Promise<void> {
    await rm(this.rootDir, { recursive: true, force: true });
  }

  private async walk(dir: string, onFile: (path: string) => Promise<void>): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.walk(full, onFile);
      } else {
        await onFile(full);
      }
    }
  }
}
