import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CineflowError } from '../errors.js';
import { isContractName, validateContract } from './index.js';

const researchExample = {
  schemaVersion: '1.0.0',
  summary: 'Bioluminescence evolved independently many times in marine lineages',
  narrativeArc: ['light in darkness', 'arms race'],
  keyFacts: [
    {
      claim: 'Bioluminescence evolved independently in marine organisms',
      confidence: 'high',
      sourceRefs: [
        { source: 'Scripps study', url: 'https://example.org/study', accessedAt: '2026-08-03T00:00:00Z', type: 'peer-reviewed' },
      ],
    },
  ],
  controversies: [{ topic: 'count', positions: ['27', '40+'] }],
  topicOptions: [
    {
      title: 'The Arms Race in the Dark Ocean',
      hook: 'Light is a weapon down here',
      curiosity: 9,
      uniqueness: 8,
      visualPotential: 9,
      rationale: 'strong visuals',
    },
    { title: 'A', hook: 'B', curiosity: 5, uniqueness: 5, visualPotential: 5, rationale: 'r' },
    { title: 'C', hook: 'D', curiosity: 5, uniqueness: 5, visualPotential: 5, rationale: 'r' },
  ],
};

describe('contract registry', () => {
  it('registers every documented output contract', () => {
    const expected = [
      'channel-config.v1',
      'research-output.v1',
      'script-output.v1',
      'creative-direction-output.v1',
      'scene-planning-output.v1',
      'visual-direction-output.v1',
      'asset-selection-output.v1',
      'timeline-planning-output.v1',
      'edit-planning-output.v1',
      'render-output.v1',
      'audio-planning-output.v1',
      'motion-graphics-output.v1',
      'thumbnail-output.v1',
      'seo-output.v1',
      'quality-verdict.v1',
      'publish-output.v1',
      'render-manifest.v1',
    ];
    for (const name of expected) expect(isContractName(name)).toBe(true);
  });

  it('validates a research output example', () => {
    const parsed = validateContract('research-output.v1', researchExample);
    expect(parsed.keyFacts).toHaveLength(1);
  });

  it('throws SCHEMA_OUTPUT_INVALID for a claim without sources', () => {
    const bad = structuredClone(researchExample);
    const firstFact = bad.keyFacts[0];
    if (!firstFact) throw new Error('test fixture missing keyFacts');
    firstFact.sourceRefs = [];
    try {
      validateContract('research-output.v1', bad);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CineflowError);
      expect((err as CineflowError).code).toBe('SCHEMA_OUTPUT_INVALID');
    }
  });

  it('rejects a revise verdict without a revision directive', () => {
    const verdict = {
      schemaVersion: '1.0.0',
      verdict: 'revise',
      scores: { narrationMatch: 9, visualMatch: 5, audioMatch: 8, continuity: 9, pacing: 7, retentionRisk: 6, repetition: 8 },
      issues: [],
    };
    try {
      validateContract('quality-verdict.v1', verdict);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CineflowError);
      const details = (err as CineflowError).details as { issues: { path: string[] }[] };
      expect(details.issues.map((i) => i.path.join('.'))).toContain('revisionDirective');
    }
  });

  it('loads the committed example channel config', () => {
    const raw = readFileSync(new URL('../../../../configs/channels/documentary-deep-currents.json', import.meta.url), 'utf8');
    const parsed = validateContract('channel-config.v1', JSON.parse(raw));
    expect(parsed.niche).toBe('documentary');
    expect(parsed.brand.colors).toContain('#0b1026');
  });
});
