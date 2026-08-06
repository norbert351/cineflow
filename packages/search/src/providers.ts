import type { Cache } from '@cineflow/cache';
import type { WebResearchProvider } from '@cineflow/providers';
import type { WebSource } from '@cineflow/shared';

/**
 * Search layer. The research system never depends on one search engine.
 * A SearchProvider wraps any web-research capable provider (firecrawl
 * today, others later) behind one interface, and caches normalized
 * responses under the research namespace.
 */
export interface SearchRequest {
  query: string;
  limit?: number;
}

export interface SearchProvider {
  readonly id: string;
  search(request: SearchRequest): Promise<WebSource[]>;
  scrape(url: string): Promise<WebSource>;
}

export class ProviderSearchAdapter implements SearchProvider {
  readonly id: string;

  constructor(
    private readonly inner: WebResearchProvider & { id: string },
    private readonly cache: Cache,
  ) {
    this.id = inner.id;
  }

  async search(request: SearchRequest): Promise<WebSource[]> {
    const cacheKey = `search:${this.id}:${request.query.toLowerCase()}`;
    const cached = await this.cache.get<WebSource[]>(cacheKey);
    if (cached) {
      return cached;
    }
    const results = await this.inner.search({ query: request.query, limit: request.limit ?? 5 });
    await this.cache.set(cacheKey, results, 60 * 60 * 1000);
    return results;
  }

  async scrape(url: string): Promise<WebSource> {
    const cacheKey = `scrape:${this.id}:${url}`;
    const cached = await this.cache.get<WebSource>(cacheKey);
    if (cached) {
      return cached;
    }
    const source = await this.inner.scrape({ url });
    await this.cache.set(cacheKey, source, 60 * 60 * 1000);
    return source;
  }
}

/**
 * Build the search provider list from registered web-research providers.
 * Provider-agnostic: any capability-registered provider becomes searchable.
 */
export function buildSearchProviders(
  providers: readonly (WebResearchProvider & { id: string })[],
  cache: Cache,
): SearchProvider[] {
  return providers.map((provider) => new ProviderSearchAdapter(provider, cache));
}
