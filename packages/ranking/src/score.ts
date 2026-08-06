import type { ExtractedSource, QualityMetrics, SourceRanking } from '@cineflow/shared';

/**
 * Source ranking. Ranks sources by authority, freshness, completeness,
 * originality, topic relevance, citation quality, and trustworthiness.
 * The quality metrics measure the research as a whole: coverage,
 * accuracy, novelty, source diversity, fact confidence, visual richness,
 * narrative potential, and SEO potential.
 */

const AUTHORITY_DOMAINS = new Set([
  'en.wikipedia.org',
  'britannica.com',
  'who.int',
  'un.org',
  'nasa.gov',
  'nature.com',
  'science.org',
  'pubmed.ncbi.nlm.nih.gov',
  'nih.gov',
  'gov',
  'edu',
]);

const POPULAR_DOMAINS = new Set(['wikipedia.org', 'britannica.com', 'nationalgeographic.com', 'smithsonianmag.com']);

const VISUAL_HINTS = [
  'map', 'animation', 'reconstruction', 'satellite', 'diagram', 'artifact', 'museum',
  'photograph', 'aerial', 'ruins', 'illustration', 'blueprint', 'model', 'timeline',
];

/** Authority from domain reputation. */
export function authorityOf(source: ExtractedSource): number {
  try {
    const host = new URL(source.url).hostname.replace(/^www\./, '');
    if (AUTHORITY_DOMAINS.has(host)) return 1;
    if (host.endsWith('.gov') || host.endsWith('.edu')) return 0.95;
    if (host.endsWith('.org') || host.endsWith('.ac.uk')) return 0.8;
    if (POPULAR_DOMAINS.has(host)) return 0.75;
    if (host.endsWith('.com')) return 0.5;
    return 0.4;
  } catch {
    return 0.4;
  }
}

/** Freshness: newer sources score higher; unknown dates get a middle value. */
export function freshnessOf(source: ExtractedSource, now = Date.now()): number {
  if (!source.publishedAt) return 0.5;
  const parsed = Date.parse(source.publishedAt);
  if (Number.isNaN(parsed)) return 0.5;
  const ageDays = (now - parsed) / 86_400_000;
  if (ageDays <= 30) return 1;
  if (ageDays <= 365) return 0.85;
  if (ageDays <= 3650) return 0.6;
  return 0.35;
}

/** Completeness: sections, images, and references show depth. */
export function completenessOf(source: ExtractedSource): number {
  const hasSections = source.sections.length > 0 ? 0.4 : 0;
  const sectionDepth = Math.min(source.sections.length / 5, 1) * 0.2;
  const images = Math.min(source.images.length / 3, 1) * 0.2;
  const references = Math.min(source.references.length / 5, 1) * 0.2;
  return clamp01(hasSections + sectionDepth + images + references);
}

/** Originality: primary sources and non-aggregator domains rank higher. */
export function originalityOf(source: ExtractedSource): number {
  if (source.sourceType === 'book' || source.sourceType === 'paper') return 0.9;
  try {
    const host = new URL(source.url).hostname;
    if (host.includes('wikipedia')) return 0.3;
    if (host.includes('britannica')) return 0.45;
  } catch {
    /* keep default */
  }
  return 0.6;
}

/** Topic relevance: title and content keyword density. */
export function relevanceOf(source: ExtractedSource, topic: string): number {
  const tokens = topic.toLowerCase().split(/\s+/).filter((t) => t.length > 3);
  if (tokens.length === 0) return 0.5;
  const haystack = `${source.title} ${source.content}`.toLowerCase();
  let hits = 0;
  for (const token of tokens) {
    if (haystack.includes(token)) hits += 1;
  }
  return hits / tokens.length;
}

/** Citation quality: confidence of the underlying source. */
export function citationQualityOf(source: ExtractedSource): number {
  return clamp01(source.confidence ?? 0.5);
}

/** Trustworthiness: authority weighted by freshness penalty for age. */
export function trustworthinessOf(source: ExtractedSource): number {
  return clamp01(authorityOf(source) * (0.6 + 0.4 * freshnessOf(source)));
}

/** Full ranking profile for one source. */
export function rankSource(source: ExtractedSource, topic: string): SourceRanking {
  const authority = authorityOf(source);
  const freshness = freshnessOf(source);
  const completeness = completenessOf(source);
  const originality = originalityOf(source);
  const relevance = relevanceOf(source, topic);
  const citationQuality = citationQualityOf(source);
  const trustworthiness = trustworthinessOf(source);
  const overall = clamp01(
    authority * 0.2 +
      freshness * 0.1 +
      completeness * 0.15 +
      originality * 0.15 +
      relevance * 0.2 +
      citationQuality * 0.1 +
      trustworthiness * 0.1,
  );
  return { sourceId: source.id, authority, freshness, completeness, originality, relevance, citationQuality, trustworthiness, overall };
}

/** Rank a collection of sources, best first. */
export function rankSources(sources: readonly ExtractedSource[], topic: string): SourceRanking[] {
  return sources.map((source) => rankSource(source, topic)).sort((a, b) => b.overall - a.overall);
}

/**
 * Research-level quality metrics. Each is 0..1 and combined into the
 * report's quality profile.
 */
export function qualityMetrics(
  sources: readonly ExtractedSource[],
  rankings: readonly SourceRanking[],
  verdicts: readonly { status: string; confidence: number }[],
  visualHints: readonly string[],
): QualityMetrics {
  const n = sources.length;
  if (n === 0) {
    return { coverage: 0, accuracy: 0, novelty: 0, sourceDiversity: 0, factConfidence: 0, visualRichness: 0, narrativePotential: 0, seoPotential: 0 };
  }

  const top = rankings.slice(0, Math.max(1, Math.ceil(n / 2)));
  const coverage = clamp01(Math.min(n / 10, 1) * 0.6 + avg(top.map((r) => r.completeness)) * 0.4);
  const accuracy = avg(verdicts.filter((v) => v.status !== 'unverified').map((v) => v.confidence));
  const novelty = avg(top.map((r) => r.originality));
  const domains = new Set(sources.map((s) => domainOf(s.url)));
  const sourceDiversity = clamp01(domains.size / Math.min(n, 6));
  const factConfidence = avg(verdicts.map((v) => v.confidence));
  const visualRichness = clamp01(visualHints.length / 5);
  const narrativePotential = clamp01(0.4 + 0.3 * visualRichness + 0.3 * factConfidence);
  const seoPotential = clamp01(0.3 + 0.4 * coverage + 0.3 * relevanceOfAll(sources));

  return { coverage, accuracy, novelty, sourceDiversity, factConfidence, visualRichness, narrativePotential, seoPotential };
}

/** Visual hints are sentences that mention map, animation, ruins, etc. */
export function extractVisualHints(content: string): string[] {
  const lower = content.toLowerCase();
  return VISUAL_HINTS.filter((hint) => lower.includes(hint));
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function relevanceOfAll(sources: readonly ExtractedSource[]): number {
  return avg(sources.map((s) => s.confidence ?? 0.5));
}

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
