/**
 * Unified storage abstraction. Storage is interchangeable: local disk, S3, or
 * R2 all implement the same driver interface. Tools and media never know which
 * backend holds a blob. See docs/02-technical-architecture.md section 5.
 */

export interface StoredObject {
  key: string;
  size: number;
  contentType?: string;
  lastModified: Date;
}

export interface PutOptions {
  contentType?: string;
}

export interface StorageDriver {
  readonly name: 'local' | 's3' | 'r2';
  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
  list(prefix: string): Promise<StoredObject[]>;
  stat(key: string): Promise<StoredObject | null>;
}

/** Keys must be relative paths. Reject absolute paths and parent traversal. */
export function assertSafeKey(key: string): void {
  if (key.startsWith('/') || key.startsWith('\\')) {
    throw new Error(`storage key must be relative, got "${key}"`);
  }
  if (key.split(/[\\/]/).includes('..')) {
    throw new Error(`storage key must not traverse parents, got "${key}"`);
  }
  if (key.length === 0) {
    throw new Error('storage key must not be empty');
  }
}

/**
 * Empty-prefix variant for list operations. Listing with an empty prefix
 * means "everything under the root", which is valid.
 */
export function assertSafePrefix(prefix: string): void {
  if (prefix.startsWith('/') || prefix.startsWith('\\')) {
    throw new Error(`storage prefix must be relative, got "${prefix}"`);
  }
  if (prefix.split(/[\\/]/).includes('..')) {
    throw new Error(`storage prefix must not traverse parents, got "${prefix}"`);
  }
}
