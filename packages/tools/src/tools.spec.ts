import { describe, expect, it } from 'vitest';
import { ToolRegistry } from './registry.js';
import { buildToolRegistry } from './builder.js';
import { SearchImagesTool } from './tools/search-images.js';
import { RankAssetsTool } from './tools/rank-assets.js';
import { Cache, MemoryCacheStore } from '@cineflow/cache';
import { LocalStorageDriver } from '@cineflow/storage';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaItem } from '@cineflow/shared';
import type { ToolContext } from './types.js';

function fakeProbe() {
  return { probe: async () => ({ kind: 'video' as const, width: 1920, height: 1080 }) };
}

describe('ToolRegistry', () => {
  it('registers, resolves, and rejects duplicates', () => {
    const registry = new ToolRegistry();
    const tool = new RankAssetsTool();
    registry.register(tool);
    expect(registry.get('rank-assets')).toBe(tool);
    expect(registry.tryGet('rank-assets')).toBe(tool);
    expect(() => registry.register(tool)).toThrow(/already registered/);
    expect(() => registry.get('search-images')).toThrow(/not registered/);
  });

  it('buildToolRegistry wires all 15 tools', () => {
    const registry = buildToolRegistry({
      storage: new LocalStorageDriver('/tmp/unused'),
      cache: new Cache('media', new MemoryCacheStore()),
      probe: fakeProbe(),
      resolveLocalPath: (key) => key,
    });
    expect(registry.ids()).toHaveLength(15);
    for (const id of registry.ids()) {
      expect(registry.get(id).description.length).toBeGreaterThan(0);
    }
  });
});

describe('SearchImagesTool', () => {
  it('requires a registered provider', async () => {
    const tool = new SearchImagesTool();
    await expect(tool.execute({ query: 'ocean' }, { providers: { byCapability: () => [] } })).rejects.toThrow(
      /no stock image providers/,
    );
  });
});

describe('RankAssetsTool', () => {
  it('ranks with query relevance boost', async () => {
    const tool = new RankAssetsTool();
    const items: MediaItem[] = [
      { provider: 'pexels', providerItemId: '1', kind: 'image', url: 'https://x/1', license: 'free', tags: ['jellyfish'], score: 7 },
      { provider: 'pexels', providerItemId: '2', kind: 'image', url: 'https://x/2', license: 'free', tags: ['whale'], score: 7 },
    ];
    const context: ToolContext = { providers: { byCapability: () => [] } };
    const ranked = await tool.execute({ items, query: 'jellyfish' }, context);
    expect(ranked[0]?.item.providerItemId).toBe('1');
    expect(ranked[0]?.profile.overallScore).toBeGreaterThan(ranked[1]?.profile.overallScore ?? 0);
  });
});

describe('DownloadAssetTool end to end', () => {
  it('downloads into local storage', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cineflow-tools-'));
    try {
      const storage = new LocalStorageDriver(dir);
      const cache = new Cache('media', new MemoryCacheStore());
      const { DownloadAssetTool } = await import('./tools/download-asset.js');
      const body = new TextEncoder().encode('clip');
      const tool = new DownloadAssetTool(storage, cache, async () =>
        new Response(body, { headers: { 'content-type': 'video/mp4' } }),
      );
      const result = await tool.execute(
        {
          item: {
            provider: 'pexels',
            providerItemId: '9',
            kind: 'video',
            url: 'https://cdn.example.com/clip.mp4',
            license: 'free',
            tags: [],
            score: 6,
          },
        },
        { providers: { byCapability: () => [] } },
      );
      expect(result.deduplicated).toBe(false);
      expect(result.bytes).toBe(4);
      const stored = await storage.get(result.key);
      expect(new TextDecoder().decode(stored)).toBe('clip');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
