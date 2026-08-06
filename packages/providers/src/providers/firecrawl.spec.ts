import { describe, expect, it, vi } from 'vitest';
import { FirecrawlProvider } from './firecrawl.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('FirecrawlProvider', () => {
  it('normalizes search results into WebSource from data.web', async () => {
    const fetchImpl = makeFetch({
      success: true,
      data: {
        web: [
          { url: 'https://firecrawl.dev', title: 'Firecrawl', description: 'Turn websites into markdown' },
          { url: 'https://docs.firecrawl.dev', title: 'Docs', description: 'Getting started' },
        ],
      },
    });
    const provider = new FirecrawlProvider({ apiKey: 'fc-key' }, { fetchImpl });
    const results = await provider.search({ query: 'firecrawl', limit: 5 });
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      provider: 'firecrawl',
      url: 'https://firecrawl.dev',
      title: 'Firecrawl',
      markdown: 'Turn websites into markdown',
    });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toContain('/v2/search');
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer fc-key');
    const body = JSON.parse((init?.body as string) ?? '{}');
    expect(body).toEqual({ query: 'firecrawl', limit: 5 });
  });

  it('omits the auth header for keyless self-hosted instances', async () => {
    const fetchImpl = makeFetch({ success: true, data: { web: [{ url: 'https://x.dev', title: 'X' }] } });
    const provider = new FirecrawlProvider({ baseUrl: 'http://localhost:3002/v2' }, { fetchImpl });
    await provider.search({ query: 'x', limit: 3 });
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBeUndefined();
  });

  it('normalizes scrape results with metadata and truncation', async () => {
    const fetchImpl = makeFetch({
      success: true,
      data: {
        url: 'https://example.com/article',
        title: 'Article',
        markdown: 'x'.repeat(1000),
        metadata: { author: 'Jane', publishedAt: '2026-01-01', sourceURL: 'https://example.com/article' },
      },
    });
    const provider = new FirecrawlProvider({ apiKey: 'fc-key' }, { fetchImpl });
    const source = await provider.scrape({ url: 'https://example.com/article', maxLength: 100 });
    expect(source.author).toBe('Jane');
    expect(source.publishedAt).toBe('2026-01-01');
    expect(source.markdown).toHaveLength(100 + '\n\n[truncated]'.length);
    expect(source.markdown).toContain('[truncated]');
  });

  it('throws invalid response when scrape returns no markdown', async () => {
    const fetchImpl = makeFetch({ success: true, data: { url: 'https://x', title: 'x' } });
    const provider = new FirecrawlProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.scrape({ url: 'https://x' })).rejects.toMatchObject({
      code: 'server',
      retryable: true,
    });
  });

  it('normalizes 401 to permanent auth failure', async () => {
    const fetchImpl = makeFetch({ error: 'bad key' }, 401);
    const provider = new FirecrawlProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x' })).rejects.toMatchObject({
      code: 'auth',
      retryable: false,
    });
  });
});
