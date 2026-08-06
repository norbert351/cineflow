import type { Citation, Claim, ExtractedSource, KnowledgeGraph, ResearchPlan, VisualOpportunity } from '@cineflow/shared';

/**
 * Research synthesis. Turns the extracted sources, knowledge graph, and
 * verdicts into the structured report: summary, facts, hooks, chapters,
 * story arc, questions, gaps, and visual opportunities.
 *
 * Deterministic and heuristic-based. The research agent (LLM) later
 * refines the prose, but the structure and citations stay authoritative.
 */

export interface SynthesisInput {
  plan: ResearchPlan;
  sources: readonly ExtractedSource[];
  citations: readonly Citation[];
  graph: KnowledgeGraph;
  claims: readonly Claim[];
  verdicts: readonly { claimId: string; status: string; confidence: number }[];
}

export interface ResearchReportBody {
  schemaVersion: string;
  topic: string;
  executiveSummary: string;
  importantFacts: Claim[];
  interestingFacts: Claim[];
  viewerHooks: string[];
  visualOpportunities: VisualOpportunity[];
  suggestedChapters: string[];
  suggestedStoryArc: string[];
  questionsRaised: string[];
  knowledgeGaps: string[];
}

/** Claims with verdicts, best supported first. */
function supportedClaims(input: SynthesisInput): { claim: Claim; confidence: number }[] {
  const byId = new Map(input.verdicts.map((v) => [v.claimId, v]));
  return input.claims
    .map((claim) => ({ claim, confidence: byId.get(claim.id)?.confidence ?? 0.1 }))
    .sort((a, b) => b.confidence - a.confidence);
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
}

/**
 * Executive summary: one sentence per top source, then the strongest
 * supported claim. The LLM research agent can expand this later.
 */
export function summarize(input: SynthesisInput): string {
  const top = [...input.sources]
    .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
    .slice(0, 3);
  const lead = top.map((s) => sentences(s.content)[0] ?? s.title).filter(Boolean).slice(0, 3);
  const claims = supportedClaims(input);
  const strongest = claims.find((c) => c.confidence >= 0.6);
  const parts = [
    `This research covers ${input.plan.topic} across ${input.sources.length} sources.`,
    ...lead,
  ];
  if (strongest) {
    parts.push(`Best-supported finding: ${strongest.claim.statement}.`);
  }
  return parts.join(' ');
}

/** Important facts: supported claims above a confidence threshold. */
export function importantFacts(input: SynthesisInput, threshold = 0.6): Claim[] {
  return supportedClaims(input).filter((c) => c.confidence >= threshold).map((c) => c.claim).slice(0, 20);
}

/** Interesting facts: claims with low confidence but surprising phrasing. */
export function interestingFacts(input: SynthesisInput): Claim[] {
  const surpriseWords = ['unexpectedly', 'surprisingly', 'contrary', 'unusual', 'mystery', 'still unknown', 'counter-intuitive'];
  return input.claims
    .filter((claim) => surpriseWords.some((w) => claim.statement.toLowerCase().includes(w)))
    .slice(0, 10);
}

/** Viewer hooks from unexpected or high-conflict findings. */
export function viewerHooks(input: SynthesisInput): string[] {
  const hooks: string[] = [];
  const conflicts = input.verdicts.filter((v) => v.status === 'contradicted');
  for (const conflict of conflicts.slice(0, 3)) {
    const claim = input.claims.find((c) => c.id === conflict.claimId);
    if (claim) hooks.push(`Experts still disagree on: ${claim.statement}`);
  }
  for (const fact of interestingFacts(input).slice(0, 3)) {
    hooks.push(fact.statement);
  }
  return hooks;
}

/** Chapters from the knowledge graph timeline and entity types. */
export function suggestedChapters(input: SynthesisInput): string[] {
  const chapters: string[] = [];
  const timeline = input.graph.timeline;
  if (timeline.length >= 3) {
    chapters.push(`Origins: ${timeline[0]?.label.slice(0, 60) ?? 'the beginning'}`);
    chapters.push(`Turning points: ${timeline[Math.floor(timeline.length / 2)]?.label.slice(0, 60) ?? 'the middle'}`);
    chapters.push(`Consequences: ${timeline[timeline.length - 1]?.label.slice(0, 60) ?? 'the aftermath'}`);
  } else {
    chapters.push('Overview and key concepts');
  }
  const places = input.graph.entities.filter((e) => e.type === 'place').slice(0, 3);
  if (places.length > 0) {
    chapters.push(`Key places: ${places.map((p) => p.name).join(', ')}`);
  }
  return chapters;
}

/** Story arc: the classic five beats derived from timeline and conflicts. */
export function suggestedStoryArc(_input: SynthesisInput): string[] {
  const arc = [
    'Hook: open with the most surprising finding',
    'Context: establish the topic and its stakes',
    'Rising action: walk through the timeline and turning points',
    'Conflict: present the disagreements between sources',
    'Resolution: close with what is known and what remains open',
  ];
  return arc;
}

/** Questions raised by gaps and low-confidence claims. */
export function questionsRaised(input: SynthesisInput): string[] {
  const questions: string[] = [];
  for (const claim of input.claims.slice(0, 10)) {
    const verdict = input.verdicts.find((v) => v.claimId === claim.id);
    if (verdict?.status === 'unverified') {
      questions.push(`Is it true that ${claim.statement.toLowerCase()}?`);
    }
  }
  return questions.slice(0, 6);
}

/** Knowledge gaps from the missing-information pass and sparse areas. */
export function knowledgeGaps(input: SynthesisInput): string[] {
  const gaps: string[] = [];
  const missingPass = input.plan.passes.find((p) => p.id === 'missing-information');
  if (missingPass) {
    gaps.push(missingPass.goal);
  }
  if (input.graph.timeline.length < 2) {
    gaps.push('Few dated events found; chronology is thin');
  }
  if (input.sources.length < input.plan.requiredSources) {
    gaps.push(`Source coverage below target (${input.sources.length}/${input.plan.requiredSources})`);
  }
  return gaps.slice(0, 6);
}

/**
 * Visual opportunities from entity types and content hints. Ancient Rome
 * becomes forum, legion, marketplace, architecture, maps, artifacts.
 */
export function visualOpportunities(input: SynthesisInput): VisualOpportunity[] {
  const opportunities: VisualOpportunity[] = [];
  const places = input.graph.entities.filter((e) => e.type === 'place').slice(0, 4);
  for (const place of places) {
    opportunities.push({
      subject: place.name,
      description: `Reconstruction and maps of ${place.name}`,
      visualTypes: ['reconstruction', 'map'],
      citationIds: [],
    });
  }
  const events = input.graph.entities.filter((e) => e.type === 'event').slice(0, 4);
  for (const event of events) {
    opportunities.push({
      subject: event.name,
      description: `Animations and archive material for ${event.name}`,
      visualTypes: ['animation', 'archive'],
      citationIds: [],
    });
  }
  const technologies = input.graph.entities.filter((e) => e.type === 'technology').slice(0, 4);
  for (const tech of technologies) {
    opportunities.push({
      subject: tech.name,
      description: `Diagrams and reconstructions of ${tech.name}`,
      visualTypes: ['diagram', 'reconstruction'],
      citationIds: [],
    });
  }
  const citationIds = input.citations.slice(0, 5).map((c) => c.sourceId);
  return opportunities.map((opportunity) => ({ ...opportunity, citationIds }));
}

/** Assemble the full research report body. */
export function synthesize(input: SynthesisInput): ResearchReportBody {
  return {
    schemaVersion: '1.0.0',
    topic: input.plan.topic,
    executiveSummary: summarize(input),
    importantFacts: importantFacts(input),
    interestingFacts: interestingFacts(input),
    viewerHooks: viewerHooks(input),
    visualOpportunities: visualOpportunities(input),
    suggestedChapters: suggestedChapters(input),
    suggestedStoryArc: suggestedStoryArc(input),
    questionsRaised: questionsRaised(input),
    knowledgeGaps: knowledgeGaps(input),
  };
}
