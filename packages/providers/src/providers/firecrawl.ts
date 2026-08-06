import type { WebSource } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { WebResearchProvider, WebScrapeRequest, WebSearchRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface FirecrawlConfig {
  /** Optional for self-hosted instances; required for api.firecrawl.dev. */
  apiKey?: string;
  baseUrl?: string;
}

interface FirecrawlSearchItem {
  url?: string;
  title?: string;
  description?: string;
  markdown?: string;
}

interface FirecrawlSearchResponse {
  /** v2 search returns { success, data: { web: [...] } }. */
  data?: {
    web?: FirecrawlSearchItem[];
  };
  success?: boolean;
}

interface FirecrawlScrapeResponse {
  data?: {
    url?: string;
    title?: string;
    markdown?: string;
    metadata?: { author?: string; publishedAt?: string; title?: string; sourceURL?: string };
  };
  success?: boolean;
}

/**
 * Firecrawl web research provider. Searches the web and scrapes pages into
 * clean markdown for the research agent. Thin wrapper only.
 */
export class FirecrawlProvider extends ProviderBase implements WebResearchProvider {
  readonly id = 'firecrawl' as const;
  readonly capabilities = ['web-research'] as const;

  private readonly apiKey?: string;
  private readonly baseUrl: string;

  constructor(config: FirecrawlConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl ?? 'https://api.firecrawl.dev/v2';
  }

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    // self-hosted instances run without auth; only send the key when set
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  async search(request: WebSearchRequest): Promise<WebSource[]> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/search`, {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ query: request.query, limit: request.limit ?? 5, ...(request.engine ? { engine: request.engine } : {}) }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as FirecrawlSearchResponse;
      const items = body.data?.web ?? [];
      return items
        .filter((item) => item.url && item.title)
        .map((item) => ({
          provider: 'firecrawl' as const,
          url: item.url as string,
          title: item.title as string,
          // search results carry a description, not full markdown; scrape
          // returns the full body and maps into the same field
          markdown: item.markdown ?? item.description ?? '',
        }));
    });
  }

  async scrape(request: WebScrapeRequest): Promise<WebSource> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/scrape`, {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ url: request.url, formats: ['markdown'] }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as FirecrawlScrapeResponse;
      const data = body.data;
      if (!data?.markdown) {
        throw failureFromHttpStatus(this.id, 502, 'firecrawl scrape missing data.markdown');
      }
      const metadata = data.metadata;
      let markdown = data.markdown;
      if (request.maxLength !== undefined && markdown.length > request.maxLength) {
        markdown = `${markdown.slice(0, request.maxLength)}\n\n[truncated]`;
      }
      return {
        provider: 'firecrawl',
        url: metadata?.sourceURL ?? data.url ?? request.url,
        title: metadata?.title ?? data.title ?? request.url,
        markdown,
        author: metadata?.author,
        publishedAt: metadata?.publishedAt,
      };
    });
  }
}
