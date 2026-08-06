import type { Cache } from '@cineflow/cache';
import type { Citation, Claim, ExtractedSource, ResearchPlan, ResearchReport, TopicSpec, WebSource } from '@cineflow/shared';
import { extractSource } from '@cineflow/citations';
import { buildKnowledgeGraph } from '@cineflow/knowledge';
import { verifyClaims } from '@cineflow/fact-check';
import { qualityMetrics, rankSources, extractVisualHints } from '@cineflow/ranking';
import { planResearch } from '@cineflow/topics';
import { collectSources } from '@cineflow/search';
import { synthesize } from './synthesis.js';

export interface SearchAdapterLike {
  id: string;
  search(request: { query: string; limit?: number }): Promise<WebSource[]>;
}

export interface ResearchDependencies {
  cache: Cache;
  searchProviders: readonly SearchAdapterLike[];
}

export interface ResearchResult {
  plan: ResearchPlan;
  sources: ExtractedSource[];
  citations: Citation[];
  graph: ReturnType<typeof buildKnowledgeGraph>;
  claims: Claim[];
  verdicts: ReturnType<typeof verifyClaims>;
  report: ResearchReport;
}

/**
 * Research orchestrator. Runs the full pipeline:
 * topic spec -> plan -> multi-pass search -> extraction -> graph ->
 * fact checking -> citations -> ranking -> report.
 */
export async function runResearch(spec: TopicSpec, deps: ResearchDependencies): Promise<ResearchResult> {
  const cacheKey = `research:${spec.topic.toLowerCase()}`;
  const cached = await deps.cache.get<ResearchResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const plan = planResearch(spec);

  // Multi-pass source collection through the search layer.
  const collected = await collectSources(plan, deps.searchProviders, { perQuery: 2 });

  // Content extraction: normalize every source.
  const extracted = collected.flatMap((batch) => batch.sources.map((web) => extractSource(web)));

  // Knowledge graph from extracted sources.
  const graph = buildKnowledgeGraph(plan.topic, extracted, []);

  // Fact checking: claims are the top entities plus key statements.
  const claims = deriveClaims(graph);
  const citations = extracted.map((source) => ({
    sourceId: source.id,
    url: source.url,
    evidence: source.content.slice(0, 500),
    confidence: source.confidence,
    extractedAt: source.extractedAt,
  }));
  const verdicts = verifyClaims(claims, citations);

  // Ranking and quality.
  const rankings = rankSources(extracted, plan.topic);
  const visualHints = extracted.flatMap((s) => extractVisualHints(s.content));
  const quality = qualityMetrics(extracted, rankings, verdicts, visualHints);

  const body = synthesize({
    plan,
    sources: extracted,
    citations,
    graph,
    claims,
    verdicts,
  });

  const report: ResearchReport = {
    schemaVersion: '1.0.0',
    topic: plan.topic,
    executiveSummary: body.executiveSummary,
    knowledgeGraph: graph,
    timeline: graph.timeline,
    importantFacts: body.importantFacts,
    interestingFacts: body.interestingFacts,
    viewerHooks: body.viewerHooks,
    visualOpportunities: body.visualOpportunities,
    suggestedChapters: body.suggestedChapters,
    suggestedStoryArc: body.suggestedStoryArc,
    questionsRaised: body.questionsRaised,
    knowledgeGaps: body.knowledgeGaps,
    citations,
    verdicts,
    quality,
    confidence: overallConfidence(verdicts, quality),
  };

  const result: ResearchResult = { plan, sources: extracted, citations, graph, claims, verdicts, report };
  await deps.cache.set(cacheKey, result, 24 * 60 * 60 * 1000);
  return result;
}

/** Claims from graph entities and dated timeline events. */
function deriveClaims(graph: { entities: { id: string; name: string }[]; timeline: { label: string }[] }): Claim[] {
  const claims: Claim[] = [];
  for (const entity of graph.entities.slice(0, 15)) {
    claims.push({
      id: `claim-${entity.id}`,
      statement: `${entity.name} is central to this topic`,
      importance: 7,
      entityIds: [entity.id],
    });
  }
  for (const event of graph.timeline.slice(0, 10)) {
    claims.push({
      id: `claim-${slug(event.label)}`,
      statement: event.label.slice(0, 160),
      importance: 6,
      entityIds: [],
    });
  }
  return claims;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'event';
}

/** Overall research confidence: verdict confidence weighted by quality. */
export function overallConfidence(
  verdicts: readonly { status: string; confidence: number }[],
  quality: { coverage: number; accuracy: number; sourceDiversity: number },
): number {
  if (verdicts.length === 0) return 0.1;
  const verified = verdicts.filter((v) => v.status !== 'unverified');
  const avgConfidence = verified.length > 0 ? verified.reduce((a, v) => a + v.confidence, 0) / verified.length : 0.1;
  return Math.min(1, Math.max(0, avgConfidence * 0.6 + quality.coverage * 0.25 + quality.accuracy * 0.15));
}
