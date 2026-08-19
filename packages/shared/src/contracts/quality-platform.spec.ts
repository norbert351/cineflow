import { describe, expect, it } from 'vitest';
import {
  QA_APPROVAL_STATUSES,
  QA_CATEGORIES,
  QA_GATE_DECISIONS,
  REVISION_TARGET_STAGES,
  qualityIssueSchema,
  revisionDecisionSchema,
  videoQualityReportSchema,
  type QualityIssue,
  type QualityScores,
} from './quality-platform.js';

function makeScores(overrides: Partial<QualityScores> = {}): QualityScores {
  return {
    technical: 9,
    visual: 8,
    narrationAlignment: 8,
    audio: 9,
    caption: 8,
    creative: 8,
    editorial: 8,
    pacing: 8,
    retentionPotential: 8,
    overall: 8.2,
    ...overrides,
  };
}

function makeIssue(overrides: Partial<QualityIssue> = {}): QualityIssue {
  return {
    issueId: 'qa-1',
    category: 'visual',
    severity: 'high',
    startMs: 1000,
    endMs: 2000,
    description: 'Repeated footage in scene 2',
    evidence: { method: 'frame-hash', detail: 'frame hash identical to scene 1 range' },
    expectedBehavior: 'scene 2 shows a distinct visual',
    actualBehavior: 'scene 2 repeats the scene 1 visual',
    source: 'visual-qa',
    confidence: 0.9,
    recommendedAction: 'swap asset in visual plan for scene 2',
    ...overrides,
  };
}

function makeReport(overrides: Record<string, unknown> = {}) {
  return videoQualityReportSchema.parse({
    schemaVersion: '1.0.0',
    reportId: 'report-1',
    videoRef: '/tmp/video.mp4',
    renderPlanId: 'rp-1',
    editPlanId: 'ep-1',
    timelineId: 'tl-1',
    analyzedAt: '2026-08-08T00:00:00.000Z',
    decision: 'PASS',
    approval: 'AUTO_APPROVED',
    technicalValidity: 'PASS',
    viewerQuality: 'PASS',
    gates: [],
    scores: makeScores(),
    issues: [],
    revision: { required: false, revisionNumber: 0, targetStages: [], affectedRegions: [], reason: '' },
    revisionHistory: [],
    sceneChangeStats: { plannedScenes: 1, editorialBoundaries: 0, technicalFrameChanges: 0, missingBoundaries: 0, storyBeatChanges: 0, missingStoryBeatBoundaries: 0 },
    reuse: { repeatedAssets: [] },
    alignment: [],
    observability: {
      analysisDurationMs: 1200,
      providers: ['ffmpeg'],
      models: [],
      framesAnalyzed: 24,
      audioAnalyzedMs: 2000,
      issuesFound: 0,
      revisionCount: 0,
      finalDecision: 'PASS',
    },
    ...overrides,
  });
}

describe('quality-platform contracts', () => {
  it('parses a valid PASS report', () => {
    const report = makeReport();
    expect(report.decision).toBe('PASS');
    expect(report.scores.overall).toBeCloseTo(8.2);
  });

  it('accepts a REJECTED report only with a critical issue', () => {
    const report = makeReport({
      decision: 'REJECTED',
      approval: 'REJECTED',
      scores: makeScores({ overall: 3 }),
      issues: [makeIssue({ severity: 'critical' })],
      observability: { analysisDurationMs: 100, providers: [], models: [], framesAnalyzed: 0, audioAnalyzedMs: 0, issuesFound: 1, revisionCount: 0, finalDecision: 'REJECTED' },
    });
    expect(report.decision).toBe('REJECTED');
  });

  it('rejects a REJECTED report without a critical issue', () => {
    expect(() =>
      makeReport({
        decision: 'REJECTED',
        approval: 'REJECTED',
        issues: [makeIssue({ severity: 'high' })],
      }),
    ).toThrow(/critical issue/);
  });

  it('requires a revision decision on REVISION_REQUIRED reports', () => {
    expect(() =>
      makeReport({
        decision: 'REVISION_REQUIRED',
        approval: 'REVISION_REQUIRED',
        issues: [makeIssue()],
        revision: { required: false, revisionNumber: 0, targetStages: [], affectedRegions: [], reason: '' },
      }),
    ).toThrow(/required revision decision/);
  });

  it('accepts a REVISION_REQUIRED report carrying a revision decision', () => {
    const report = makeReport({
      decision: 'REVISION_REQUIRED',
      approval: 'REVISION_REQUIRED',
      issues: [makeIssue()],
      revision: revisionDecisionSchema.parse({
        required: true,
        revisionNumber: 1,
        targetStages: ['visual-plan'],
        affectedRegions: [{ startMs: 1000, endMs: 2000, sceneId: 'sc2' }],
        reason: 'repeated footage in scene 2',
        recommendedActions: ['swap asset'],
        previousOverall: 8.2,
      }),
    });
    expect(report.revision.targetStages).toEqual(['visual-plan']);
  });

  it('rejects unknown keys (strict)', () => {
    expect(() => makeReport({ bogus: true } as never)).toThrow();
  });

  it('rejects an issue with endMs before startMs', () => {
    expect(() => qualityIssueSchema.parse(makeIssue({ startMs: 2000, endMs: 1000 }))).toThrow(/endMs/);
  });

  it('rejects a required revision without target stages', () => {
    expect(() =>
      revisionDecisionSchema.parse({
        required: true,
        revisionNumber: 1,
        targetStages: [],
        affectedRegions: [],
        reason: 'something',
      }),
    ).toThrow(/at least one target stage/);
  });

  it('exposes the canonical enums', () => {
    expect(QA_CATEGORIES).toContain('technical');
    expect(QA_CATEGORIES).toContain('retention');
    expect(QA_GATE_DECISIONS).toEqual(['PASS', 'TECHNICALLY_VALID', 'REVISION_REQUIRED', 'REJECTED']);
    expect(QA_APPROVAL_STATUSES).toEqual(['AUTO_APPROVED', 'AWAITING_APPROVAL', 'REVISION_REQUIRED', 'REJECTED']);
    expect(REVISION_TARGET_STAGES).toContain('creative-blueprint');
    expect(REVISION_TARGET_STAGES).toContain('renderer');
    expect(qualityIssueSchema.safeParse(makeIssue()).success).toBe(true);
  });
});
