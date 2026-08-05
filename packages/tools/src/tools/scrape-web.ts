import type { WebSource } from '@cineflow/shared';
import type { WebResearchProvider } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface ScrapeWebInput {
  url: string;
  maxLength?: number;
}

/**
 * ScrapeWeb: convert a URL to clean markdown for the research agent.
 * Providers normalize to WebSource; the agent never sees raw HTML.
 */
export class ScrapeWebTool implements Tool<ScrapeWebInput, WebSource> {
  readonly id = 'scrape-web' as const;
  readonly description = 'scrape a web page into clean markdown';

  async execute(input: ScrapeWebInput, context: ToolContext): Promise<WebSource> {
    const providers = context.providers.byCapability('web-research') as unknown as WebResearchProvider[];
    if (providers.length === 0) {
      throw new Error('no web research providers registered');
    }
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.scrape({ url: input.url, maxLength: input.maxLength });
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all web research providers failed: ${failures.join('; ')}`);
  }
}
