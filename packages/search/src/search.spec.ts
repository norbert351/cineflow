import { describe, expect, it, vi } from 'vitest';
import type { WebSource } from '@cineflow/shared';
import { Cache, MemoryCacheStore } from '@cineflow/cache';
import { buildSearchProviders, ProviderSearchAdapter } from './providers.js';
import { collectSources, dedupeSources } from './collect.js';

function fakeWebProvider(id: string, results: WebSource[]) {
  return {
    id,
    search: vi.fn(async () => results),
    scrape: vi.fn(async () => results[0] ?? { provider: 'firecrawl', url: 'https://x', title: 'x', markdown: 'm' }),
  };
}

describe('ProviderSearchAdapter', () => {
  it('caches search results under the research namespace', async () => {
    const cache = new Cache('research', new MemoryCacheStore());
    const inner = fakeWebProvider('firecrawl', [
      { provider: 'firecrawl', url: 'https://a.example', title: 'A', markdown: 'aaa' },
    ]);
    const adapter = new ProviderSearchAdapter(inner as never, cache);
    const first = await adapter.search({ query: 'roman engineering' });
    const second = await adapter.search({ query: 'roman engineering' });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(inner.search).toHaveBeenCalledTimes(1);
  });

  it('builds adapters from any web-research providers', () => {
    const cache = new Cache('research', new MemoryCacheStore());
    const adapters = buildSearchProviders([fakeWebProvider('firecrawl', []) as never], cache);
    expect(adapters).toHaveLength(1);
    expect(adapters[0]?.id).toBe('firecrawl');
  });
});

describe('collectSources', () => {
  const plan = {
    topic: 'roman engineering',
    depth: 'standard' as const,
    strategy: 'balanced' as const,
    factSensitivity: 'medium' as const,
    requiredSources: 4,
    passes: [
      { id: 'understanding', name: 'General understanding', goal: 'grasp the topic', queries: ['roman engineering overview'] },
      { id: 'contradictions', name: 'Contradictions', goal: 'where sources disagree', queries: ['roman engineering controversy'] },
    ],
  };

  it('collects sources across passes and queries', async () => {
    const providers = [
      { id: 'firecrawl', search: async () => [{ provider: 'firecrawl' as const, url: 'https://a.example', title: 'A', markdown: 'a' }] },
      { id: 'other', search: async () => [{ provider: 'firecrawl' as const, url: 'https://b.example', title: 'B', markdown: 'b' }] },
    ];
    const collected = await collectSources(plan, providers, { perQuery: 1 });
    expect(collected).toHaveLength(2);
    expect(collected[0]?.passId).toBe('understanding');
    expect(collected[1]?.passId).toBe('contradictions');
  });

  it('survives provider failures', async () => {
    const providers = [
      { id: 'broken', search: async () => { throw new Error('down'); } },
      { id: 'working', search: async () => [{ provider: 'firecrawl' as const, url: 'https://c.example', title: 'C', markdown: 'c' }] },
    ];
    const collected = await collectSources(plan, providers, { perQuery: 1 });
    expect(collected[0]?.sources).toHaveLength(1);
  });
});

describe('dedupeSources', () => {
  it('drops duplicate urls keeping the first', () => {
    const a = { provider: 'firecrawl' as const, url: 'https://same.example', title: 'First', markdown: '1' };
    const b = { provider: 'firecrawl' as const, url: 'https://same.example', title: 'Second', markdown: '2' };
    const out = dedupeSources([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0]?.title).toBe('First');
  });
});
