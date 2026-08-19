import { describe, expect, it } from 'vitest';
import {
  editDecisionSchema,
  editPlanSchema,
  editReviewSchema,
  attentionRiskSchema,
  motionDecisionSchema,
  audioInteractionSchema,
  revisionEntrySchema,
  rhythmMapSchema,
  transitionDecisionSchema,
} from './edit-planning.js';

function decision(overrides: Record<string, unknown> = {}) {
  return {
    decisionId: 'd1',
    type: 'cut' as const,
    regionId: 'region-sc1',
    sceneId: 'sc1',
    reason: 'keep the cut on the narration beat',
    source: 'timeline-planning',
    priority: 0.7,
    confidence: 0.9,
    expectedEffect: 'clean boundary on the beat',
    dependencies: [],
    params: {},
    ...overrides,
  };
}

function rhythm() {
  return {
    metrics: {
      averageShotDurationMs: 5000,
      shotDurationVarianceMs: 1200,
      cutFrequencyPerMin: 12,
      sceneCount: 6,
      sceneDensityPerMin: 10,
      narrationDensityWpm: 140,
      informationDensity: 0.6,
      visualChangeFrequencyPerMin: 14,
      emotionalIntensity: 0.6,
    },
    issues: [],
  };
}

function review() {
  return {
    schemaVersion: '1.0.0',
    editVersion: 1,
    scores: {
      narrationAlignment: 0.9,
      pacing: 0.9,
      rhythm: 0.85,
      visualDiversity: 0.9,
      continuity: 0.95,
      emotionalAlignment: 0.8,
      transitionQuality: 0.9,
      motionQuality: 0.85,
      attentionRisk: 0.9,
      effectDiscipline: 0.95,
      audioInteraction: 0.8,
      blueprintCompliance: 0.9,
      timelineIntegrity: 1,
    },
    overall: 0.89,
    issues: [],
    passed: true,
    revision: 0,
  };
}

function plan() {
  return {
    schemaVersion: '1.0.0',
    editPlanId: 'edit-timeline-prod-1-v1',
    timelineId: 'timeline-prod-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { timelinePlan: '1.0.0', visualPlan: '1.0.0', scenePlan: '1.0.0' },
    decisions: [decision()],
    rhythmMap: rhythm(),
    transitionMap: {
      entries: [
        { transitionId: 'tr-1', regionId: 'region-boundary-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'hard-cut' as const, durationMs: 0, reason: 'continuous narration', confidence: 0.95, patternVariant: 0 },
      ],
    },
    motionMap: {
      entries: [
        { motionId: 'm-1', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns' as const, startMs: 800, endMs: 10800, intensity: 0.3, reason: 'image hold needs life', confidence: 0.85, params: {} },
      ],
    },
    attentionMap: {
      risks: [],
      predictedRetention: 0.92,
    },
    audioInteractionMap: {
      entries: [
        { interactionId: 'a-1', kind: 'voiceover-ducking' as const, regionId: 'region-sc1', sceneId: 'sc1', startMs: 800, endMs: 5000, reason: 'music under narration', confidence: 0.9, params: { reductionDb: 6 } },
      ],
    },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0.89,
    confidence: 0.87,
    approvalStatus: 'approved' as const,
    review: review(),
  };
}

describe('edit decision contract', () => {
  it('accepts every supported decision type', () => {
    const types = [
      'cut', 'trim', 'hold', 'extend', 'replace', 'reorder', 'transition', 'speed-change',
      'zoom', 'pan', 'crop', 'reframe', 'motion', 'overlay', 'graphic', 'caption-emphasis',
      'audio-ducking', 'sfx-cue', 'music-change', 'silence', 'freeze-frame', 'punch-in', 'punch-out',
    ];
    for (const type of types) {
      const parsed = editDecisionSchema.safeParse(decision({ type, decisionId: `d-${type}` }));
      expect(parsed.success).toBe(true);
    }
  });

  it('rejects an unsupported decision type', () => {
    const parsed = editDecisionSchema.safeParse(decision({ type: 'color-grade' }));
    expect(parsed.success).toBe(false);
  });

  it('requires a reason and an expected effect', () => {
    expect(editDecisionSchema.safeParse(decision({ reason: '' })).success).toBe(false);
    expect(editDecisionSchema.safeParse(decision({ expectedEffect: '' })).success).toBe(false);
  });

  it('clamps priority and confidence', () => {
    expect(editDecisionSchema.safeParse(decision({ priority: 1.5 })).success).toBe(false);
    expect(editDecisionSchema.safeParse(decision({ confidence: -1 })).success).toBe(false);
  });

  it('defaults priority, confidence, dependencies, and params', () => {
    const minimal = {
      decisionId: 'd1',
      type: 'cut' as const,
      regionId: 'region-sc1',
      reason: 'r',
      source: 's',
      expectedEffect: 'e',
    };
    const parsed = editDecisionSchema.parse(minimal);
    expect(parsed.priority).toBe(0.5);
    expect(parsed.confidence).toBe(0.8);
    expect(parsed.dependencies).toEqual([]);
    expect(parsed.params).toEqual({});
  });
});

describe('edit plan contract', () => {
  it('validates a complete plan', () => {
    expect(editPlanSchema.safeParse(plan()).success).toBe(true);
  });

  it('rejects a plan without a timeline id', () => {
    const bad = { ...plan(), timelineId: '' };
    expect(editPlanSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects unknown top-level fields', () => {
    const bad = { ...plan(), renderer: 'ffmpeg' };
    expect(editPlanSchema.safeParse(bad).success).toBe(false);
  });

  it('round-trips through JSON', () => {
    const restored = editPlanSchema.parse(JSON.parse(JSON.stringify(plan())));
    expect(restored).toEqual(plan());
  });

  it('enforces review severity values', () => {
    const good = review();
    const bad = { ...good, issues: [{ id: 'i1', severity: 'fatal' as never, metric: 'pacing' as const, detail: 'x' }] };
    expect(editReviewSchema.safeParse(good).success).toBe(true);
    expect(editReviewSchema.safeParse(bad).success).toBe(false);
  });
});

describe('auxiliary edit contracts', () => {
  it('validates attention risks', () => {
    const risk = {
      riskId: 'risk-1',
      kind: 'long-static-visual' as const,
      level: 'high' as const,
      regionId: 'region-sc1',
      sceneId: 'sc1',
      startMs: 800,
      endMs: 10800,
      dropOffLikelihood: 0.6,
      detail: 'static image held too long',
      recommendation: 'add motion',
    };
    expect(attentionRiskSchema.safeParse(risk).success).toBe(true);
    expect(attentionRiskSchema.safeParse({ ...risk, level: 'severe' }).success).toBe(false);
  });

  it('validates motion and audio interactions with ordered ranges', () => {
    const motion = { motionId: 'm1', regionId: 'r1', sceneId: 's1', kind: 'zoom' as const, startMs: 100, endMs: 5000, intensity: 0.5, reason: 'r', confidence: 0.9, params: {} };
    expect(motionDecisionSchema.safeParse(motion).success).toBe(true);
    expect(motionDecisionSchema.safeParse({ ...motion, endMs: 50 }).success).toBe(false);

    const audio = { interactionId: 'a1', kind: 'sfx-cue' as const, regionId: 'r1', sceneId: 's1', startMs: 100, endMs: 900, reason: 'r', confidence: 0.9, params: {} };
    expect(audioInteractionSchema.safeParse(audio).success).toBe(true);
    expect(audioInteractionSchema.safeParse({ ...audio, endMs: 0 }).success).toBe(false);
  });

  it('validates revision entries with a full replacement decision', () => {
    const entry = {
      revisionId: 'rev-1',
      issueId: 'issue-1',
      cause: 'static hold too long',
      affectedRegionId: 'region-sc1',
      newDecision: decision({ decisionId: 'd-new', type: 'hold' }),
      reason: 'breathing room after the reveal',
      expectedImprovement: 'reduced attention risk',
      appliedAt: 1,
    };
    expect(revisionEntrySchema.safeParse(entry).success).toBe(true);
  });

  it('validates rhythm maps and transition decisions', () => {
    expect(rhythmMapSchema.safeParse(rhythm()).success).toBe(true);
    const transition = { transitionId: 't1', regionId: 'r1', fromSceneId: 's1', toSceneId: 's2', type: 'fade' as const, durationMs: 500, reason: 'chapter change', confidence: 0.8, patternVariant: 2 };
    expect(transitionDecisionSchema.safeParse(transition).success).toBe(true);
    expect(transitionDecisionSchema.safeParse({ ...transition, type: 'teleport' }).success).toBe(false);
  });
});
