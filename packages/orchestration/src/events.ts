/**
 * Typed event bus. Every workflow lifecycle change emits a typed event; the
 * bus is provider-agnostic, so the API layer can pipe events to SSE, the db
 * layer can persist them, and tests can assert on them without any coupling.
 */

import type { OrchestrationErrorInfo } from './errors.js';

export interface WorkflowCreatedEvent {
  type: 'WorkflowCreated';
  workflowId: string;
  productionId: string;
  workflowName: string;
  createdAt: string;
}

export interface WorkflowStartedEvent {
  type: 'WorkflowStarted';
  workflowId: string;
  productionId: string;
  startedAt: string;
}

export interface StageQueuedEvent {
  type: 'StageQueued';
  workflowId: string;
  stage: string;
  runIndex: number;
  revision: number;
  queue: string;
}

export interface StageStartedEvent {
  type: 'StageStarted';
  workflowId: string;
  stage: string;
  runIndex: number;
  revision: number;
  workerName: string;
  startedAt: string;
}

export interface StageCompletedEvent {
  type: 'StageCompleted';
  workflowId: string;
  stage: string;
  outputContract: string;
  durationMs: number;
  revision: number;
}

export interface StageFailedEvent {
  type: 'StageFailed';
  workflowId: string;
  stage: string;
  error: OrchestrationErrorInfo;
  attempt: number;
}

export interface StageRetriedEvent {
  type: 'StageRetried';
  workflowId: string;
  stage: string;
  attempt: number;
  nextAttempt: number;
  backoffMs: number;
}

export interface StageSkippedEvent {
  type: 'StageSkipped';
  workflowId: string;
  stage: string;
  reason: string;
}

export interface StageAwaitingApprovalEvent {
  type: 'StageAwaitingApproval';
  workflowId: string;
  stage: string;
  requestedAt: string;
}

export interface RevisionRequestedEvent {
  type: 'RevisionRequested';
  workflowId: string;
  targetStages: string[];
  resetStages: string[];
  revision: number;
}

export interface WorkflowPausedEvent {
  type: 'WorkflowPaused';
  workflowId: string;
  pausedAt: string;
}

export interface WorkflowResumedEvent {
  type: 'WorkflowResumed';
  workflowId: string;
  resumedAt: string;
}

export interface WorkflowCancelledEvent {
  type: 'WorkflowCancelled';
  workflowId: string;
  cancelledAt: string;
  reason?: string;
}

export interface WorkflowCompletedEvent {
  type: 'WorkflowCompleted';
  workflowId: string;
  completedAt: string;
  durationMs: number;
  revision: number;
}

export interface WorkflowFailedEvent {
  type: 'WorkflowFailed';
  workflowId: string;
  failedAt: string;
  error: OrchestrationErrorInfo;
}

export type WorkflowEvent =
  | WorkflowCreatedEvent
  | WorkflowStartedEvent
  | StageQueuedEvent
  | StageStartedEvent
  | StageCompletedEvent
  | StageFailedEvent
  | StageRetriedEvent
  | StageSkippedEvent
  | StageAwaitingApprovalEvent
  | RevisionRequestedEvent
  | WorkflowPausedEvent
  | WorkflowResumedEvent
  | WorkflowCancelledEvent
  | WorkflowCompletedEvent
  | WorkflowFailedEvent;

export type WorkflowEventType = WorkflowEvent['type'];

export type WorkflowEventListener = (event: WorkflowEvent) => void;

/** Provider-agnostic event bus with typed events. */
export class EventBus {
  readonly #listeners = new Set<WorkflowEventListener>();
  readonly #history: WorkflowEvent[] = [];

  on(listener: WorkflowEventListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  off(listener: WorkflowEventListener): void {
    this.#listeners.delete(listener);
  }

  emit(event: WorkflowEvent): void {
    this.#history.push(event);
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // a broken listener must not take down the run
      }
    }
  }

  /** All events emitted so far, for replays and tests. */
  history(): readonly WorkflowEvent[] {
    return this.#history;
  }

  /** Events of a given type, in order. */
  ofType<T extends WorkflowEventType>(type: T): WorkflowEvent[] {
    return this.#history.filter((e) => e.type === type);
  }
}
