import { describe, expect, it } from 'vitest';
import type { QualityIssue } from '@cineflow/shared';
import { qaConfigSchema } from '@cineflow/shared';
import { approvalFor, buildRevisionDecision, computeScores, decideGate, shouldContinueRevision, toOrchestrationStatus } from './aggregation.js';

function makeIssue(severity: QualityIssue['severity'], category: QualityIssue['category'] = 'visual', startMs = 0, endMs = 1000): QualityIssue {
  return {
    issueId: severity + '-' + category, category, severity, startMs, endMs, description: severity + ' in ' + category,
    evidence: { method: 'x', detail: 'd' }, expectedBehavior: 'e', actualBehavior: 'a',
    source: 'test', confidence: 0.9, recommendedAction: 'fix',
  };
}

const config = qaConfigSchema.parse({});

describe('quality-aggregation', () => {
  it('computes category scores with severity deductions', () => {
    const scores = computeScores([makeIssue('critical', 'visual'), makeIssue('high', 'audio')]);
    expect(scores.visual).toBeLessThanOrEqual(4);
    expect(scores.audio).toBeLessThanOrEqual(7.5);
    expect(scores.overall).toBeLessThanOrEqual(4);
  });

  it('rejects on any critical issue regardless of overall', () => {
    const issues = [makeIssue('critical', 'technical')];
    const scores = computeScores(issues);
    const gate = decideGate(issues, scores, config);
    expect(gate.decision).toBe('REJECTED');
  });

  it('requires revision on high issues above the threshold', () => {
    const issues = [makeIssue('high', 'visual'), makeIssue('high', 'audio')];
    const gate = decideGate(issues, computeScores(issues), config);
    expect(gate.decision).toBe('REVISION_REQUIRED');
  });

  it('passes a clean report', () => {
    const gate = decideGate([], computeScores([]), config);
    expect(gate.decision).toBe('PASS');
  });

  it('builds a targeted revision decision', () => {
    const issues = [makeIssue('high', 'visual', 1000, 2000)];
    const revision = buildRevisionDecision(issues, 'REVISION_REQUIRED', config, { sceneAt: () => 'sc2' });
    expect(revision.required).toBe(true);
    expect(revision.targetStages).toContain('visual-plan');
    expect(revision.affectedRegions[0]?.sceneId).toBe('sc2');
    expect(revision.affectedRegions[0]?.startMs).toBe(1000);
  });

  it('never targets the research report', () => {
    const issues = [makeIssue('high', 'narration', 0, 1000)];
    const revision = buildRevisionDecision(issues, 'REVISION_REQUIRED', config);
    expect(revision.targetStages).not.toContain('scene-plan');
    expect(revision.targetStages).not.toContain('creative-blueprint');
    expect(revision.targetStages).toContain('timeline-plan');
  });

  it('maps approval states to orchestration statuses', () => {
    expect(approvalFor('PASS', config)).toBe('AUTO_APPROVED');
    expect(approvalFor('REJECTED', config)).toBe('REJECTED');
    expect(approvalFor('PASS', qaConfigSchema.parse({ requireHumanApproval: true }))).toBe('AWAITING_APPROVAL');
    expect(toOrchestrationStatus('AUTO_APPROVED')).toBe('Completed');
    expect(toOrchestrationStatus('AWAITING_APPROVAL')).toBe('AwaitingApproval');
    expect(toOrchestrationStatus('REVISION_REQUIRED')).toBe('Revising');
    expect(toOrchestrationStatus('REJECTED')).toBe('Failed');
  });

  it('bounds the revision loop', () => {
    expect(shouldContinueRevision(0, config)).toBe(true);
    expect(shouldContinueRevision(3, config)).toBe(false);
    expect(shouldContinueRevision(2, qaConfigSchema.parse({ maxRevisions: 5 }))).toBe(true);
  });
});
