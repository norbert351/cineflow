import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { channelConfigSchema, topicSpecSchema } from '@cineflow/shared';
import { RESEARCH_PASSES, depthFor, planResearch, requiredSourcesFor, strategyFor } from './planner.js';

function makeSpec(overrides: Partial<Record<string, unknown>> = {}) {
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

describe('ResearchPlanner', () => {
  it('always produces all 8 passes', () => {
    const plan = planResearch(makeSpec());
    expect(plan.passes).toHaveLength(8);
    expect(plan.passes.map((p) => p.id)).toEqual(RESEARCH_PASSES.map((p) => p.id));
  });

  it('scales depth with video type and length', () => {
    expect(depthFor(makeSpec())).toBe('deep');
    expect(depthFor(makeSpec({ videoType: 'short-form' }))).toBe('overview');
    expect(depthFor(makeSpec({ lengthMinutes: 40 }))).toBe('exhaustive');
    expect(depthFor(makeSpec({ videoType: 'explainer' }))).toBe('standard');
  });

  it('chooses strategy and sensitivity by niche', () => {
    expect(strategyFor(makeSpec(), 'deep')).toBe('depth-first');
    expect(strategyFor(makeSpec({ videoType: 'explainer' }), 'standard')).toBe('balanced');
    expect(factSensitivityForPublic(makeSpec())).toBe('critical');
  });

  it('requires more sources for deeper research', () => {
    const overview = requiredSourcesFor(makeSpec({ videoType: 'short-form', lengthMinutes: 1 }), 'overview');
    const exhaustive = requiredSourcesFor(makeSpec({ lengthMinutes: 40 }), 'exhaustive');
    expect(exhaustive).toBeGreaterThan(overview);
  });

  it('builds per-pass queries with depth-appropriate detail', () => {
    const plan = planResearch(makeSpec());
    const understanding = plan.passes.find((p) => p.id === 'understanding');
    expect(understanding?.queries.length).toBeGreaterThanOrEqual(1);
    expect(understanding?.queries[0]).toContain('Roman engineering');
  });
});

function factSensitivityForPublic(spec: ReturnType<typeof makeSpec>) {
  return planResearch(spec).factSensitivity;
}
