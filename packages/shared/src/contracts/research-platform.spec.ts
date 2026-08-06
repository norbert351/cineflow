import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  claimSchema,
  extractedSourceSchema,
  knowledgeGraphSchema,
  researchPlanSchema,
  researchReportSchema,
  topicSpecSchema,
} from './research-platform.js';
import { channelConfigSchema } from './channel-config.js';

function makeChannel() {
  const raw = readFileSync(join(process.cwd(), '../../configs/channels/documentary-deep-currents.json'), 'utf8');
  return channelConfigSchema.parse(JSON.parse(raw));
}

describe('research platform contracts', () => {
  it('parses a topic spec', () => {
    const spec = topicSpecSchema.parse({
      topic: 'Roman engineering',
      channel: makeChannel(),
      targetAudience: 'history enthusiasts',
      videoType: 'documentary',
      lengthMinutes: 12,
    });
    expect(spec.language).toBe('en');
  });

  it('parses a research plan with passes', () => {
    const plan = researchPlanSchema.parse({
      topic: 'Roman engineering',
      depth: 'deep',
      strategy: 'balanced',
      factSensitivity: 'high',
      requiredSources: 12,
      passes: [
        { id: 'overview', name: 'General understanding', goal: 'grasp the topic', queries: ['roman engineering overview'] },
      ],
    });
    expect(plan.passes[0]?.id).toBe('overview');
  });

  it('parses an extracted source', () => {
    const source = extractedSourceSchema.parse({
      id: 'src-1',
      url: 'https://example.com/roman',
      title: 'Roman Engineering',
      content: 'The Romans built aqueducts.',
      provider: 'firecrawl',
      extractedAt: new Date().toISOString(),
    });
    expect(source.sections).toEqual([]);
    expect(source.confidence).toBe(0.5);
  });

  it('parses a knowledge graph', () => {
    const graph = knowledgeGraphSchema.parse({
      topic: 'Roman engineering',
      entities: [{ id: 'e1', name: 'Vitruvius', type: 'person' }],
    });
    expect(graph.entities[0]?.type).toBe('person');
    expect(graph.relationships).toEqual([]);
  });

  it('parses claims with verdicts', () => {
    const claim = claimSchema.parse({ id: 'c1', statement: 'Rome had running water', importance: 8 });
    expect(claim.entityIds).toEqual([]);
  });

  it('rejects incomplete reports', () => {
    const result = researchReportSchema.safeParse({ topic: 'x' });
    expect(result.success).toBe(false);
  });
});
