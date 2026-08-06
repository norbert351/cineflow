import type { WebSource } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failure, failureFromHttpStatus } from '../errors.js';
import type { WebResearchProvider, WebScrapeRequest, WebSearchRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface SearxngConfig {
  /** Base URL of a self-hosted SearXNG instance, e.g. http://localhost:8080. */
  baseUrl: string;
}

interface SearxngSearchItem {
  url?: string;
  title?: string;
  content?: string;
  publishedDate?: string;
}

interface SearxngSearchResponse {
  results?: SearxngSearchItem[];
}

/**
 * SearXNG web research provider. Searches the web through a self-hosted
 * metasearch instance, no API key required. Search only: page scraping is
 * not supported, scrape() throws a normalized not_supported failure so the
 * scrape-web tool fails over to a scraping provider (firecrawl).
 */
export class SearxngProvider extends ProviderBase implements WebResearchProvider {
  readonly id = 'searxng' as const;
  readonly capabilities = ['web-research'] as const;

  private readonly baseUrl: string;

  constructor(config: SearxngConfig, options: ProviderOptions = {}) {
    super(options);
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  async search(request: WebSearchRequest): Promise<WebSource[]> {
    return this.run(async (signal) => {
      const params = new URLSearchParams({ q: request.query, format: 'json', language: 'auto' });
      if (request.engine) {
        params.set('engines', request.engine);
      }
      const response = await this.fetchImpl(`${this.baseUrl}/search?${params.toString()}`, { signal });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as SearxngSearchResponse;
      const items = body.results ?? [];
      return items
        .filter((item) => item.url && item.title && item.content)
        .slice(0, request.limit ?? 5)
        .map((item) => ({
          provider: 'searxng' as const,
          url: item.url as string,
          title: item.title as string,
          // SearXNG returns a snippet per result, not full page markdown
          markdown: item.content as string,
          publishedAt: item.publishedDate,
        }));
    });
  }

  async scrape(_request: WebScrapeRequest): Promise<WebSource> {
    throw failure(
      this.id,
      'not_supported',
      'searxng is search-only, page scraping is not supported',
      false,
      'use a scraping provider such as firecrawl',
    );
  }
}
