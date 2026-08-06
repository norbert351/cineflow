import type { ResearchDepth, ResearchPass, ResearchPlan, ResearchStrategy, TopicSpec } from '@cineflow/shared';

/**
 * The 8 research passes. Every topic gets the same passes; the planner only
 * adjusts depth, source counts, and query detail. Niche-independent.
 */
export const RESEARCH_PASSES: readonly Omit<ResearchPass, 'queries'>[] = [
  { id: 'understanding', name: 'General understanding', goal: 'grasp the topic and its boundaries' },
  { id: 'historical-context', name: 'Historical context', goal: 'how the topic evolved over time' },
  { id: 'technical-details', name: 'Technical details', goal: 'mechanisms, data, and specifics' },
  { id: 'contradictions', name: 'Contradictions', goal: 'where sources disagree' },
  { id: 'interesting-facts', name: 'Interesting facts', goal: 'surprising or counter-intuitive findings' },
  { id: 'viewer-curiosity', name: 'Viewer curiosity', goal: 'what a curious viewer would ask next' },
  { id: 'visual-opportunities', name: 'Visual opportunities', goal: 'scenes with strong visual potential' },
  { id: 'missing-information', name: 'Missing information', goal: 'gaps and open questions' },
] as const;

/** Depth scales with video type and length. */
export function depthFor(spec: TopicSpec): ResearchDepth {
  if (spec.videoType === 'short-form') return 'overview';
  if (spec.videoType === 'explainer' || spec.videoType === 'podcast-clip') return 'standard';
  if (spec.lengthMinutes >= 30) return 'exhaustive';
  if (spec.lengthMinutes >= 15) return 'deep';
  return 'standard';
}

export function strategyFor(spec: TopicSpec, depth: ResearchDepth): ResearchStrategy {
  if (depth === 'exhaustive') return 'breadth-first';
  if (spec.videoType === 'documentary') return 'depth-first';
  if (spec.videoType === 'explainer') return 'balanced';
  return 'novelty-focused';
}

export function factSensitivityFor(spec: TopicSpec): 'low' | 'medium' | 'high' | 'critical' {
  if (spec.videoType === 'documentary' && spec.lengthMinutes >= 15) return 'critical';
  if (spec.videoType === 'documentary') return 'high';
  if (spec.videoType === 'explainer') return 'medium';
  return 'low';
}

/** Source budget scales with depth and length. */
export function requiredSourcesFor(spec: TopicSpec, depth: ResearchDepth): number {
  const base = depth === 'overview' ? 4 : depth === 'standard' ? 8 : depth === 'deep' ? 14 : 24;
  return Math.max(base, Math.ceil(spec.lengthMinutes / 2));
}

/** Query detail grows with depth: deep passes get more queries. */
function queriesPerPass(depth: ResearchDepth): number {
  return depth === 'overview' ? 1 : depth === 'standard' ? 2 : depth === 'deep' ? 3 : 4;
}

export function buildQueries(pass: { id: string; name: string; goal: string }, topic: string, count: number): string[] {
  const goal = pass.goal.toLowerCase();
  const base = `${topic} ${goal}`;
  if (count <= 1) return [base];
  const variants = [
    base,
    `${topic} ${pass.name.toLowerCase()} facts`,
    `${topic} ${goal} sources evidence`,
  ];
  return variants.slice(0, count);
}

/**
 * ResearchPlanner: turns a TopicSpec into a concrete ResearchPlan.
 * Pure and deterministic; every downstream stage consumes the plan.
 */
export function planResearch(spec: TopicSpec): ResearchPlan {
  const depth = depthFor(spec);
  const strategy = strategyFor(spec, depth);
  const factSensitivity = factSensitivityFor(spec);
  const perPass = queriesPerPass(depth);

  const passes: ResearchPass[] = RESEARCH_PASSES.map((pass) => ({
    ...pass,
    queries: buildQueries(pass, spec.topic, perPass),
  }));

  return {
    topic: spec.topic,
    depth,
    strategy,
    factSensitivity,
    requiredSources: requiredSourcesFor(spec, depth),
    passes,
  };
}
