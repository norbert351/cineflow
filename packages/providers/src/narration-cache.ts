import type { NarrationCache } from './providers/voicebox.js';
import type { TtsResult } from './families.js';

interface Entry {
  value: TtsResult;
  expiresAt: number;
}

/**
 * In-memory narration cache. Keys are already tenant-scoped by the provider
 * (tenantId participates in the content hash), so entries never cross
 * tenants. Single-process deployments only; swap for a shared store when the
 * platform runs multiple workers.
 */
export class MemoryNarrationCache implements NarrationCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly ttlMs = 24 * 60 * 60 * 1000,
    private readonly maxEntries = 500,
  ) {}

  async get(key: string): Promise<TtsResult | undefined> {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  async set(key: string, value: TtsResult): Promise<void> {
    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      // Evict oldest (Map preserves insertion order).
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
