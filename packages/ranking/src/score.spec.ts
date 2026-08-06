import { describe, expect, it } from 'vitest';
import type { ExtractedSource } from '@cineflow/shared';
import { authorityOf, extractVisualHints, qualityMetrics, rankSource, rankSources } from './score.js';

function source(id: string, overrides: Partial<ExtractedSource> = {}): ExtractedSource {
  return {
    id,
    url: `https://example.com/${id}`,
    title: 'Roman engineering overview',
    content: 'Rome built aqueducts with concrete. The maps show the ruins near the forum.',
    sections: [{ heading: 'Overview', paragraphs: ['Rome built aqueducts.'] }],
    images: ['https://example.com/a.png'],
    references: ['https://example.com/ref'],
    language: 'en',
    sourceType: 'web',
    provider: 'firecrawl',
    confidence: 0.7,
    extractedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('authorityOf', () => {
  it('scores government and academic domains highest', () => {
    expect(authorityOf(source('gov', { url: 'https://www.nasa.gov/page' }))).toBe(1);
    expect(authorityOf(source('edu', { url: 'https://harvard.edu/page' }))).toBe(0.95);
    expect(authorityOf(source('wiki', { url: 'https://en.wikipedia.org/x' }))).toBe(1);
    expect(authorityOf(source('blog', { url: 'https://randomblog.com/x' }))).toBe(0.5);
  });
});

describe('rankSource', () => {
  it('produces a full profile with overall score', () => {
    const ranking = rankSource(source('s1'), 'roman engineering');
    expect(ranking.sourceId).toBe('s1');
    for (const key of ['authority', 'freshness', 'completeness', 'originality', 'relevance', 'citationQuality', 'trustworthiness', 'overall'] as const) {
      expect(ranking[key]).toBeGreaterThanOrEqual(0);
      expect(ranking[key]).toBeLessThanOrEqual(1);
    }
  });

  it('sorts best first', () => {
    const good = source('good', { url: 'https://www.nasa.gov/rome', sections: [{ heading: 'A', paragraphs: ['x'] }, { heading: 'B', paragraphs: ['y'] }] });
    const bad = source('bad', { url: 'https://randomblog.com/rome', content: 'unrelated content about cooking pasta' });
    const rankings = rankSources([bad, good], 'roman engineering');
    expect(rankings[0]?.sourceId).toBe('good');
  });
});

describe('qualityMetrics', () => {
  it('reports zeros for no sources', () => {
    const metrics = qualityMetrics([], [], [], []);
    expect(metrics.coverage).toBe(0);
    expect(metrics.accuracy).toBe(0);
  });

  it('computes metrics from sources and verdicts', () => {
    const sources = [source('a'), source('b'), source('c')];
    const rankings = rankSources(sources, 'roman engineering');
    const verdicts = [
      { status: 'supported', confidence: 0.9 },
      { status: 'supported', confidence: 0.8 },
      { status: 'contradicted', confidence: 0.5 },
    ];
    const hints = extractVisualHints('the maps and ruins show the forum, with satellite imagery');
    const metrics = qualityMetrics(sources, rankings, verdicts, hints);
    expect(metrics.coverage).toBeGreaterThan(0);
    expect(metrics.sourceDiversity).toBeGreaterThan(0);
    expect(metrics.factConfidence).toBeGreaterThan(0);
    expect(metrics.visualRichness).toBeGreaterThan(0);
  });
});

describe('extractVisualHints', () => {
  it('finds visual keywords', () => {
    expect(extractVisualHints('a map with ruins and a reconstruction')).toEqual(['map', 'reconstruction', 'ruins']);
  });
});
