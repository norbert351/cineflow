import { describe, expect, it } from 'vitest';
import { SearchWebTool } from './search-web.js';
import { ScrapeWebTool } from './scrape-web.js';
import type { WebResearchProvider } from '@cineflow/providers';

function fakeProvider(overrides: { id?: string; scrape?: WebResearchProvider['scrape'] } = {}): WebResearchProvider & { id: string } {
  return {
    id: overrides.id ?? 'firecrawl',
    search: async () => [{ provider: 'firecrawl', url: 'https://x.example', title: 'X', markdown: 'body' }],
    scrape: overrides.scrape ?? (async () => ({ provider: 'firecrawl', url: 'https://x.example', title: 'X', markdown: 'body' })),
  };
}

describe('SearchWebTool', () => {
  it('queries web research providers and returns sources', async () => {
    const tool = new SearchWebTool();
    const provider = fakeProvider({});
    const results = await tool.execute(
      { query: 'deep sea jellyfish', limit: 3 },
      { providers: { byCapability: () => [provider] } },
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.provider).toBe('firecrawl');
  });

  it('aggregates across providers and stops at the limit', async () => {
    const tool = new SearchWebTool();
    const a = fakeProvider({ id: 'a' });
    const b = fakeProvider({ id: 'b' });
    const results = await tool.execute(
      { query: 'q', limit: 1 },
      { providers: { byCapability: () => [a, b] } },
    );
    expect(results).toHaveLength(1);
  });

  it('throws when no provider is registered', async () => {
    const tool = new SearchWebTool();
    await expect(tool.execute({ query: 'q' }, { providers: { byCapability: () => [] } })).rejects.toThrow(
      /no web research providers/,
    );
  });
});

describe('ScrapeWebTool', () => {
  it('scrapes through the first working provider', async () => {
    const tool = new ScrapeWebTool();
    const provider = fakeProvider({});
    const source = await tool.execute(
      { url: 'https://x.example' },
      { providers: { byCapability: () => [provider] } },
    );
    expect(source.markdown).toBe('body');
  });

  it('fails over to the next provider on error', async () => {
    const tool = new ScrapeWebTool();
    const broken = fakeProvider({ scrape: async () => { throw new Error('boom'); } });
    const working = fakeProvider({});
    const source = await tool.execute(
      { url: 'https://x.example' },
      { providers: { byCapability: () => [broken, working] } },
    );
    expect(source.markdown).toBe('body');
  });
});
