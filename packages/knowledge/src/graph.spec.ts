import { describe, expect, it } from 'vitest';
import type { ExtractedSource } from '@cineflow/shared';
import { buildKnowledgeGraph, buildTimeline, extractEntities, linkEntities, slugEntity } from './graph.js';

function source(id: string, content: string): ExtractedSource {
  return {
    id,
    url: `https://example.com/${id}`,
    title: 'Source',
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

describe('extractEntities', () => {
  it('extracts known places, events, and technologies', () => {
    const src = source('s1', 'Rome was the center of the Roman Empire. The Punic Wars were fought against Carthage. Roman concrete changed architecture.');
    const entities = extractEntities(src);
    const names = entities.map((e) => e.name);
    expect(names).toContain('Rome');
    expect(names).toContain('Punic Wars');
    expect(names).toContain('concrete');
    expect(entities.find((e) => e.name === 'Rome')?.type).toBe('place');
  });

  it('adds the topic as a concept entity', () => {
    const src = source('s2', 'plain text with no known entities');
    const entities = extractEntities(src, { topic: 'Roman engineering' });
    expect(entities.some((e) => e.name === 'Roman engineering' && e.type === 'concept')).toBe(true);
  });
});

describe('linkEntities', () => {
  it('links co-occurring entities with a citation trail', () => {
    const src = source('s3', 'Rome was located in Italy. The Roman Empire studied aqueducts.');
    const entities = extractEntities(src);
    const relationships = linkEntities(entities, [src]);
    expect(relationships.length).toBeGreaterThan(0);
    expect(relationships.every((r) => r.citationIds.includes('s3'))).toBe(true);
  });
});

describe('buildTimeline', () => {
  it('extracts dated events from source text', () => {
    const src = source('s4', 'The Colosseum was completed in 80 AD. The Fall of Rome happened in 476 AD.');
    const events = buildTimeline([src], []);
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events[0]?.date).toBe('80 AD');
    expect(events[1]?.date).toBe('476 AD');
  });
});

describe('buildKnowledgeGraph', () => {
  it('assembles entities, relationships, and timeline', () => {
    const src = source('s5', 'Rome founded the Roman Empire. The aqueducts were built in 27 BC. Julius Caesar influenced Roman engineering.');
    const graph = buildKnowledgeGraph('Roman engineering', [src], []);
    expect(graph.topic).toBe('Roman engineering');
    expect(graph.entities.length).toBeGreaterThan(0);
    expect(graph.timeline.some((t) => t.date === '27 BC')).toBe(true);
  });
});

describe('slugEntity', () => {
  it('produces stable ids', () => {
    expect(slugEntity('Roman Empire')).toBe('roman-empire');
    expect(slugEntity('Punic Wars')).toBe('punic-wars');
  });
});
