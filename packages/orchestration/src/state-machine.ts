/**
 * Stage state machine. Every transition is validated against the legal table:
 * illegal transitions are rejected with a typed error instead of silently
 * corrupting run state. See the phase 2 spec for the full status list.
 */

import { OrchestrationError, OrchestrationErrorCode } from './errors.js';
import type { StageStatus } from './types.js';

/**
 * Legal transitions. Keys are source statuses, values are the destinations
 * that may follow. Anything else is rejected.
 */
const TRANSITIONS: Record<StageStatus, ReadonlySet<StageStatus>> = {
  Pending: new Set<StageStatus>(['Queued', 'Skipped', 'Cancelled', 'AwaitingApproval']),
  Queued: new Set<StageStatus>(['Running', 'Cancelled']),
  Running: new Set<StageStatus>(['Succeeded', 'Failed', 'Retrying', 'Cancelled']),
  Succeeded: new Set<StageStatus>(['Revising', 'Completed']),
  Failed: new Set<StageStatus>([]),
  Retrying: new Set<StageStatus>(['Queued', 'Cancelled']),
  Cancelled: new Set<StageStatus>([]),
  Skipped: new Set<StageStatus>(['Pending']),
  AwaitingApproval: new Set<StageStatus>(['Queued', 'Cancelled', 'Skipped']),
  Revising: new Set<StageStatus>(['Queued', 'Cancelled']),
  Completed: new Set<StageStatus>([]),
};

/** Statuses that end a stage's participation in the run. */
export const TERMINAL_STAGE_STATUSES: ReadonlySet<StageStatus> = new Set<StageStatus>([
  'Failed',
  'Cancelled',
  'Completed',
]);

/** Statuses that satisfy a dependent's dependency on this stage. */
export const SATISFIED_STAGE_STATUSES: ReadonlySet<StageStatus> = new Set<StageStatus>([
  'Succeeded',
  'Completed',
  'Skipped',
]);

export function canTransition(from: StageStatus, to: StageStatus): boolean {
  return TRANSITIONS[from]?.has(to) ?? false;
}

/**
 * Validate and perform a stage transition. Throws a typed
 * ILLEGAL_TRANSITION error when the move is not in the table.
 */
export function transitionStage(state: { status: StageStatus; stage: string }, to: StageStatus, workflowId: string): StageStatus {
  if (!canTransition(state.status, to)) {
    throw new OrchestrationError(
      OrchestrationErrorCode.ILLEGAL_TRANSITION,
      `illegal stage transition ${state.stage}: ${state.status} -> ${to}`,
      { workflowId, stage: state.stage },
    );
  }
  return to;
}
