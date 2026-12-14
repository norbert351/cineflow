import { describe, expect, it } from 'vitest';
import {
  approveNicheSelection,
  completeChannelResearch,
  hasMinimumNicheEvidence,
  rankNicheCandidates,
  scoreNiche,
  startChannelResearch,
  type NicheCandidate,
  type ChannelStrategy,
} from './youtube-channel-intelligence.js';

const candidate: NicheCandidate = {
  id: 'candidate-1',
  niche: 'Personal finance',
  subNiche: 'Practical money skills for young professionals',
  audience: 'English-speaking young professionals',
  rationale: 'There is a clear recurring need for practical explanations of money decisions.',
  signals: {
    audienceDemand: 80,
    competitorGap: 70,
    momentum: 60,
    engagement: 75,
    monetizationFit: 85,
    productionFeasibility: 90,
  },
  evidence: [
    { id: 'e1', sourceType: 'youtube_video', sourceUrl: 'https://youtube.com/watch?v=abc123', observedAt: '2026-12-01T10:00:00Z', claim: 'Several videos show strong view demand.' },
    { id: 'e2', sourceType: 'youtube_channel', sourceUrl: 'https://youtube.com/@example', observedAt: '2026-12-02T10:00:00Z', claim: 'Multiple channels publish consistently.' },
    { id: 'e3', sourceType: 'community', sourceUrl: 'https://reddit.com/r/personalfinance', observedAt: '2026-12-03T10:00:00Z', claim: 'Viewers repeatedly ask beginner questions.' },
  ],
  risks: ['Financial claims require careful sourcing.'],
  contentAngles: ['Budgeting mistakes', 'Credit basics', 'Salary planning'],
};

const activeStrategy: ChannelStrategy = {
  organizationId: 'org-1',
  channelId: 'channel-1',
  version: 1,
  niche: 'Technology',
  subNiche: 'Consumer technology explainers',
  audience: 'General technology audience',
  approvedAt: '2026-11-01T10:00:00Z',
  sourceResearchRunId: 'run-old',
  status: 'active',
};

describe('YouTube channel intelligence', () => {
  it('calculates a weighted niche score from 0 to 100', () => {
    expect(scoreNiche(candidate.signals)).toBe(76);
    expect(scoreNiche({ ...candidate.signals, audienceDemand: 100 })).toBeGreaterThan(76);
  });

  it('requires at least three evidence items from two source classes', () => {
    expect(hasMinimumNicheEvidence(candidate)).toBe(true);
    expect(hasMinimumNicheEvidence({ ...candidate, evidence: candidate.evidence.slice(0, 2) })).toBe(false);
  });

  it('rejects evidence records that reuse one source domain across source classes', () => {
    const repeatedDomain = {
      ...candidate,
      evidence: candidate.evidence.map((item) => ({ ...item, sourceUrl: 'https://youtube.com/' + item.id })),
    };
    expect(hasMinimumNicheEvidence(repeatedDomain)).toBe(false);
  });

  it('recalculates candidate scores and readiness instead of trusting submitted values', () => {
    const ranked = rankNicheCandidates([{ ...candidate, score: 0, evidenceReady: false }]);
    expect(ranked[0]?.score).toBe(76);
    expect(ranked[0]?.evidenceReady).toBe(true);
  });
  it('ranks candidates by score and marks evidence readiness separately', () => {
    const ranked = rankNicheCandidates([
      { ...candidate, id: 'weak', signals: { ...candidate.signals, audienceDemand: 10 } },
      candidate,
    ]);
    expect(ranked[0]?.id).toBe('candidate-1');
    expect(ranked[0]?.evidenceReady).toBe(true);
  });

  it('requires an explicit niche-review run for an existing channel', () => {
    expect(() => startChannelResearch({
      id: 'run-1', organizationId: 'org-1', channelId: 'channel-1',
      mode: 'new_channel', activeStrategy,
    })).toThrow(/niche_review/);
    expect(startChannelResearch({
      id: 'run-2', organizationId: 'org-1', channelId: 'channel-1',
      mode: 'niche_review', activeStrategy,
    }).replacesStrategyVersion).toBe(1);
  });

  it('keeps a niche unchanged until a candidate is explicitly approved', () => {
    const run = startChannelResearch({
      id: 'run-2', organizationId: 'org-1', channelId: 'channel-1',
      mode: 'niche_review', activeStrategy,
    });
    const completed = completeChannelResearch(run, [candidate]);
    expect(completed.status).toBe('awaiting_approval');
    expect(activeStrategy.niche).toBe('Technology');

    const result = approveNicheSelection({
      run: completed, candidateId: candidate.id, currentStrategy: activeStrategy,
      approvedAt: '2026-12-10T10:00:00Z',
    });
    expect(result.strategy.version).toBe(2);
    expect(result.strategy.niche).toBe('Personal finance');
    expect(result.previousStrategy?.status).toBe('superseded');
    expect(result.run.status).toBe('approved');
  });

  it('blocks approval when independent evidence is insufficient', () => {
    const thin = { ...candidate, evidence: candidate.evidence.slice(0, 2) };
    const run = completeChannelResearch(
      startChannelResearch({ id: 'run-3', organizationId: 'org-1', channelId: 'channel-1', mode: 'niche_review', activeStrategy }),
      [thin],
    );
    expect(() => approveNicheSelection({ run, candidateId: thin.id, currentStrategy: activeStrategy })).toThrow(/independent evidence/);
  });

  it('prevents approval against a strategy that changed during research', () => {
    const run = completeChannelResearch(
      startChannelResearch({ id: 'run-4', organizationId: 'org-1', channelId: 'channel-1', mode: 'niche_review', activeStrategy }),
      [candidate],
    );
    expect(() => approveNicheSelection({
      run, candidateId: candidate.id,
      currentStrategy: { ...activeStrategy, version: 2 },
    })).toThrow(/changed during research/);
  });
});
