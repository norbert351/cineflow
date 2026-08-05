import { describe, expect, it } from 'vitest';
import { OrchestrationError, OrchestrationErrorCode } from './errors.js';
import type { StageStatus } from './types.js';
import { canTransition, SATISFIED_STAGE_STATUSES, TERMINAL_STAGE_STATUSES, transitionStage } from './state-machine.js';

function tracked(state: { status: StageStatus; stage: string }, to: StageStatus, wf: string): { status: StageStatus; stage: string } {
  return { ...state, status: transitionStage(state, to, wf) };
}

describe('stage state machine', () => {
  it('accepts the legal execution path', () => {
    let state: { status: StageStatus; stage: string } = { status: 'Pending', stage: 'a' };
    state = tracked(state, 'Queued', 'w');
    state = tracked(state, 'Running', 'w');
    state = tracked(state, 'Succeeded', 'w');
    state = tracked(state, 'Completed', 'w');
    expect(state.status).toBe('Completed');
  });

  it('rejects illegal transitions with a typed error', () => {
    const expectIllegal = (fn: () => unknown) => {
      try {
        fn();
        expect.unreachable('should have thrown');
      } catch (err) {
        expect((err as OrchestrationError).code).toBe(OrchestrationErrorCode.ILLEGAL_TRANSITION);
      }
    };
    expectIllegal(() => transitionStage({ status: 'Pending', stage: 'a' }, 'Running', 'w'));
    expectIllegal(() => transitionStage({ status: 'Succeeded', stage: 'a' }, 'Succeeded', 'w'));
    expectIllegal(() => transitionStage({ status: 'Completed', stage: 'a' }, 'Pending', 'w'));
    expectIllegal(() => transitionStage({ status: 'Failed', stage: 'a' }, 'Retrying', 'w'));
    expect(canTransition('Failed', 'Retrying')).toBe(false);
  });

  it('supports the revision path Succeeded -> Revising -> Queued', () => {
    let state: { status: StageStatus; stage: string } = { status: 'Succeeded', stage: 'a' };
    state = tracked(state, 'Revising', 'w');
    state = tracked(state, 'Queued', 'w');
    state = tracked(state, 'Running', 'w');
    expect(state.status).toBe('Running');
  });

  it('supports approval gating and retry paths', () => {
    expect(canTransition('AwaitingApproval', 'Queued')).toBe(true);
    expect(canTransition('AwaitingApproval', 'Cancelled')).toBe(true);
    expect(canTransition('Running', 'Retrying')).toBe(true);
    expect(canTransition('Retrying', 'Queued')).toBe(true);
    expect(canTransition('Pending', 'Skipped')).toBe(true);
    expect(canTransition('Skipped', 'Pending')).toBe(true); // revision revive
  });

  it('classifies terminal and satisfied statuses', () => {
    expect(TERMINAL_STAGE_STATUSES.has('Failed')).toBe(true);
    expect(TERMINAL_STAGE_STATUSES.has('Cancelled')).toBe(true);
    expect(TERMINAL_STAGE_STATUSES.has('Completed')).toBe(true);
    expect(TERMINAL_STAGE_STATUSES.has('Running')).toBe(false);
    expect(SATISFIED_STAGE_STATUSES.has('Succeeded')).toBe(true);
    expect(SATISFIED_STAGE_STATUSES.has('Skipped')).toBe(true);
    expect(SATISFIED_STAGE_STATUSES.has('Failed')).toBe(false);
  });
});
