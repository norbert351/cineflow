import { describe, expect, it, vi } from 'vitest';
import { SearxngProvider } from './searxng.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('SearxngProvider', () => {
  it('normalizes search results into WebSource', async () => {
    const fetchImpl = makeFetch({
      results: [
        { url: 'https://example.com/a', title: 'Alpha', content: 'snippet a', publishedDate: '2026-01-01' },
        { url: 'https://example.com/b', title: 'Beta', content: 'snippet b' },
        { url: 'https://example.com/c', title: 'No content' },
      ],
    });
    const provider = new SearxngProvider({ baseUrl: 'http://localhost:8080' }, { fetchImpl });
    const results = await provider.search({ query: 'deep sea', limit: 5 });
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      provider: 'searxng',
      url: 'https://example.com/a',
      title: 'Alpha',
      markdown: 'snippet a',
      publishedAt: '2026-01-01',
    });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toContain('/search?');
    expect(String(url)).toContain('q=deep+sea');
    expect(String(url)).toContain('format=json');
    expect(init?.headers).toBeUndefined();
  });

  it('respects limit and passes engines through', async () => {
    const fetchImpl = makeFetch({
      results: [
        { url: 'https://example.com/1', title: 'One', content: 'c1' },
        { url: 'https://example.com/2', title: 'Two', content: 'c2' },
        { url: 'https://example.com/3', title: 'Three', content: 'c3' },
      ],
    });
    const provider = new SearxngProvider({ baseUrl: 'http://localhost:8080/' }, { fetchImpl });
    const results = await provider.search({ query: 'q', limit: 2, engine: 'google' });
    expect(results).toHaveLength(2);
    const [url] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toContain('engines=google');
  });

  it('throws not_supported failure from scrape', async () => {
    const provider = new SearxngProvider({ baseUrl: 'http://localhost:8080' }, { fetchImpl: makeFetch({}) });
    await expect(provider.scrape({ url: 'https://example.com' })).rejects.toMatchObject({
      provider: 'searxng',
      code: 'not_supported',
      retryable: false,
    });
  });

  it('normalizes 500 to retryable server failure', async () => {
    const fetchImpl = makeFetch({ error: 'boom' }, 500);
    const provider = new SearxngProvider({ baseUrl: 'http://localhost:8080' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x' })).rejects.toMatchObject({
      code: 'server',
      retryable: true,
    });
  });
});
