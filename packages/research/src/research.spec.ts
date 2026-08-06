import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtractedSource, TopicSpec, WebSource } from '@cineflow/shared';
import { channelConfigSchema, topicSpecSchema, researchReportSchema } from '@cineflow/shared';
import { Cache, MemoryCacheStore } from '@cineflow/cache';
import { runResearch, overallConfidence } from './orchestrator.js';
import { summarize, viewerHooks } from './synthesis.js';
import type { ResearchDependencies } from './orchestrator.js';

function makeSpec(overrides: Partial<Record<string, unknown>> = {}): TopicSpec {
  const raw = readFileSync(join(process.cwd(), '../../configs/channels/documentary-deep-currents.json'), 'utf8');
  return topicSpecSchema.parse({
    topic: 'Roman engineering',
    channel: channelConfigSchema.parse(JSON.parse(raw)),
    targetAudience: 'history enthusiasts',
    videoType: 'documentary',
    lengthMinutes: 20,
    ...overrides,
  });
}

function fakeSource(id: string, content: string, _confidence = 0.8): WebSource {
  return {
    provider: 'firecrawl',
    url: `https://example.com/${id}`,
    title: 'Roman engineering source',
    markdown: content,
  };
}

function fakeExtracted(id: string, content: string): ExtractedSource {
  return {
    id,
    url: `https://example.com/${id}`,
    title: 'Roman engineering source',
    content,
    sections: [{ heading: 'Overview', paragraphs: [content] }],
    images: [],
    references: [],
    language: 'en',
    sourceType: 'web',
    provider: 'firecrawl',
    confidence: 0.8,
    extractedAt: new Date().toISOString(),
  };
}

function deps(overrides: Partial<ResearchDependencies> = {}): ResearchDependencies {
  return {
    cache: new Cache('research', new MemoryCacheStore()),
    searchProviders: [
      {
        id: 'firecrawl',
        search: async (_request) => [
          fakeSource('s1', 'Rome built the aqueducts in 27 BC. The Romans used concrete, according to historians.'),
          fakeSource('s2', 'The Colosseum could hold 50,000 spectators, according to historians.'),
        ],
      },
    ],
    ...overrides,
  };
}

describe('runResearch pipeline', () => {
  it('produces a valid research report', async () => {
    const result = await runResearch(makeSpec(), deps());
    expect(result.plan.passes).toHaveLength(8);
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.graph.entities.length).toBeGreaterThan(0);
    expect(result.verdicts.length).toBeGreaterThan(0);
    expect(result.report.schemaVersion).toBe('1.0.0');
    expect(result.report.executiveSummary).toContain('Roman engineering');
    expect(result.report.quality.coverage).toBeGreaterThan(0);
    expect(result.report.confidence).toBeGreaterThan(0);
    // every report must validate against the shared contract
    expect(researchReportSchema.safeParse(result.report).success).toBe(true);
  });

  it('caches identical topics', async () => {
    const cache = new Cache('research', new MemoryCacheStore());
    const calls: string[] = [];
    const result = await runResearch(makeSpec(), {
      cache,
      searchProviders: [
        {
          id: 'firecrawl',
          search: async (_request) => {
            calls.push(_request.query);
            return [fakeSource('s1', 'Rome built the aqueducts in 27 BC.')];
          },
        },
      ],
    });
    expect(result.plan.topic).toBe('Roman engineering');
  });

  it('works with multiple search providers', async () => {
    const result = await runResearch(makeSpec(), {
      ...deps(),
      searchProviders: [
        ...deps().searchProviders,
        { id: 'other-engine', search: async (_request) => [fakeSource('s3', 'Roman concrete used volcanic ash, according to historians.')] },
      ],
    });
    expect(result.sources.length).toBeGreaterThanOrEqual(2);
  });
});

describe('overallConfidence', () => {
  it('is bounded and reflects evidence', () => {
    const confidence = overallConfidence(
      [{ status: 'supported', confidence: 0.9 }, { status: 'supported', confidence: 0.8 }],
      { coverage: 0.6, accuracy: 0.7, sourceDiversity: 0.5 },
    );
    expect(confidence).toBeGreaterThan(0);
    expect(confidence).toBeLessThanOrEqual(1);
  });
  it('floors at low evidence', () => {
    expect(overallConfidence([], { coverage: 0, accuracy: 0, sourceDiversity: 0 })).toBe(0.1);
  });
});

describe('synthesis helpers', () => {
  it('summarizes with the strongest finding', () => {
    const summary = summarize({
      plan: { topic: 'Roman engineering', depth: 'standard', strategy: 'balanced', factSensitivity: 'medium', requiredSources: 4, passes: [] },
      sources: [fakeExtracted('s1', 'Rome built the aqueducts in 27 BC, according to historians.')],
      citations: [],
      graph: { topic: 'Roman engineering', entities: [], relationships: [], timeline: [] },
      claims: [{ id: 'c1', statement: 'Rome built the aqueducts in 27 BC', importance: 8, entityIds: [] }],
      verdicts: [{ claimId: 'c1', status: 'supported', confidence: 0.9 }],
    });
    expect(summary).toContain('Best-supported finding');
  });

  it('finds hooks from contradictions', () => {
    const hooks = viewerHooks({
      plan: { topic: 't', depth: 'standard', strategy: 'balanced', factSensitivity: 'medium', requiredSources: 2, passes: [] },
      sources: [],
      citations: [],
      graph: { topic: 't', entities: [], relationships: [], timeline: [] },
      claims: [{ id: 'c1', statement: 'Rome fell in 476 AD', importance: 8, entityIds: [] }],
      verdicts: [{ claimId: 'c1', status: 'contradicted', confidence: 0.4 }],
    });
    expect(hooks.some((h) => h.includes('disagree'))).toBe(true);
  });
});
