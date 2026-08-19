import { describe, expect, it } from 'vitest';
import type { QualityIssue } from '@cineflow/shared';
import { writeCritique } from './film-critic.js';

function makeIssue(severity: QualityIssue['severity'], category: QualityIssue['category'] = 'visual'): QualityIssue {
  return {
    issueId: 'i-1', category, severity, startMs: 0, endMs: 1000, description: severity + ' problem',
    evidence: { method: 'x', detail: 'd' }, expectedBehavior: 'e', actualBehavior: 'a',
    source: 'test', confidence: 0.9, recommendedAction: 'fix',
  };
}

const baseScores = { technical: 9, visual: 8, narrationAlignment: 8, audio: 9, caption: 8, creative: 8, editorial: 8, pacing: 8, retentionPotential: 8, overall: 8.2 };

describe('film-critic', () => {
  it('rejects with critical issues', () => {
    const critique = writeCritique({ issues: [makeIssue('critical')], scores: baseScores, expectedDurationMs: 10000, sceneCount: 3, detectedSceneCount: 2, repeatedFootageCount: 0, silenceRatio: 0.1 });
    expect(critique.overallAssessment).toContain('REJECTED');
    expect(critique.perspectives.length).toBe(6);
  });

  it('requires revision with high issues', () => {
    const critique = writeCritique({ issues: [makeIssue('high')], scores: baseScores, expectedDurationMs: 10000, sceneCount: 3, detectedSceneCount: 2, repeatedFootageCount: 1, silenceRatio: 0.1 });
    expect(critique.overallAssessment).toContain('REVISION_REQUIRED');
  });

  it('passes a clean production', () => {
    const critique = writeCritique({ issues: [], scores: baseScores, expectedDurationMs: 10000, sceneCount: 3, detectedSceneCount: 3, repeatedFootageCount: 0, silenceRatio: 0.05 });
    expect(critique.overallAssessment).toContain('PASS');
    expect(critique.keyStrengths.length).toBeGreaterThan(0);
  });

  it('never produces empty weaknesses when issues exist', () => {
    const critique = writeCritique({ issues: [makeIssue('high', 'audio'), makeIssue('medium', 'caption')], scores: baseScores, expectedDurationMs: 10000, sceneCount: 3, detectedSceneCount: 2, repeatedFootageCount: 0, silenceRatio: 0.2 });
    expect(critique.keyWeaknesses.length).toBeGreaterThan(0);
  });
});
