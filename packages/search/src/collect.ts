import type { ResearchPlan, WebSource } from '@cineflow/shared';

export interface CollectedSource {
  plan: ResearchPlan;
  passId: string;
  query: string;
  sources: WebSource[];
}

/**
 * Runs every pass of the plan through the available search providers.
 * Each pass has its own queries, so multi-pass research stays separated.
 */
export async function collectSources(
  plan: ResearchPlan,
  providers: readonly { id: string; search(request: { query: string; limit?: number }): Promise<WebSource[]> }[],
  options: { perQuery?: number } = {},
): Promise<CollectedSource[]> {
  const perQuery = options.perQuery ?? Math.max(2, Math.ceil(plan.requiredSources / (plan.passes.length * 2)));
  const collected: CollectedSource[] = [];
  for (const pass of plan.passes) {
    for (const query of pass.queries) {
      const results: WebSource[] = [];
      for (const provider of providers) {
        try {
          const found = await provider.search({ query, limit: perQuery });
          results.push(...found);
        } catch {
          // a failed provider must not fail the pass; the ranker will
          // downweight whatever it did return
        }
      }
      collected.push({ plan, passId: pass.id, query, sources: dedupeSources(results) });
    }
  }
  return collected;
}

/** Dedupe by url, keeping the first occurrence. */
export function dedupeSources(sources: readonly WebSource[]): WebSource[] {
  const seen = new Set<string>();
  const out: WebSource[] = [];
  for (const source of sources) {
    const key = source.url;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(source);
    }
  }
  return out;
}
