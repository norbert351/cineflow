import { describe, expect, it } from 'vitest';
import type { Citation, Claim } from '@cineflow/shared';
import { confidenceFor, verifyClaim, verifyClaims } from './verify.js';

function citation(evidence: string): Citation {
  return { sourceId: 's1', url: 'https://example.com', evidence, confidence: 0.8, extractedAt: new Date().toISOString() };
}

const CLAIM: Claim = { id: 'c1', statement: 'The Colosseum could hold 50,000 spectators', importance: 8, entityIds: [] };

describe('verifyClaim', () => {
  it('marks supported claims with confidence', () => {
    const verdict = verifyClaim(CLAIM, [citation('The Colosseum held 50,000 spectators, according to historians')]);
    expect(verdict.status).toBe('supported');
    expect(verdict.supporting).toHaveLength(1);
    expect(verdict.confidence).toBeGreaterThan(0.4);
  });

  it('records conflicts without picking a side', () => {
    const verdict = verifyClaim(CLAIM, [
      citation('The Colosseum held 50,000 spectators, according to historians'),
      citation('New research disputes the 50,000 figure for the Colosseum'),
    ]);
    expect(verdict.status).toBe('contradicted');
    expect(verdict.supporting).toHaveLength(1);
    expect(verdict.contradicting).toHaveLength(1);
    expect(verdict.note).toContain('disagree');
  });

  it('marks unverified claims with low confidence', () => {
    const verdict = verifyClaim(CLAIM, [citation('The sky is blue')]);
    expect(verdict.status).toBe('unverified');
    expect(verdict.confidence).toBeLessThanOrEqual(0.1);
  });
});

describe('confidenceFor', () => {
  it('scales with support and drops with conflict', () => {
    expect(confidenceFor(3, 0)).toBeGreaterThan(confidenceFor(1, 0));
    expect(confidenceFor(3, 2)).toBeLessThan(confidenceFor(3, 0));
    expect(confidenceFor(0, 0)).toBe(0.1);
  });
});

describe('verifyClaims', () => {
  it('verifies a batch', () => {
    const verdicts = verifyClaims(
      [CLAIM, { id: 'c2', statement: 'Rome was founded in 753 BC', importance: 6, entityIds: [] }],
      [citation('Rome was founded in 753 BC, according to tradition')],
    );
    expect(verdicts).toHaveLength(2);
    expect(verdicts[0]?.status).toBe('unverified');
    expect(verdicts[1]?.status).toBe('supported');
  });
});
