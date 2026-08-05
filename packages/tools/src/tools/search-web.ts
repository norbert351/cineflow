import type { WebSource } from '@cineflow/shared';
import type { WebResearchProvider } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface SearchWebInput {
  query: string;
  limit?: number;
  engine?: string;
}

/**
 * SearchWeb: web search with full page content. Routes through web-research
 * providers (firecrawl today). The research agent never calls a search API
 * directly.
 */
export class SearchWebTool implements Tool<SearchWebInput, WebSource[]> {
  readonly id = 'search-web' as const;
  readonly description = 'search the web and return page content as markdown';

  async execute(input: SearchWebInput, context: ToolContext): Promise<WebSource[]> {
    const providers = context.providers.byCapability('web-research') as unknown as WebResearchProvider[];
    if (providers.length === 0) {
      throw new Error('no web research providers registered');
    }
    const results: WebSource[] = [];
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        const found = await provider.search({
          query: input.query,
          limit: input.limit ?? 5,
          engine: input.engine,
        });
        results.push(...found);
        if (results.length >= (input.limit ?? 5)) break;
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    if (results.length === 0 && failures.length > 0) {
      throw new Error(`all web research providers failed: ${failures.join('; ')}`);
    }
    return results.slice(0, input.limit ?? 5);
  }
}
