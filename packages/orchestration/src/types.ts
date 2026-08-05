/**
 * Core orchestration types: workflow and stage statuses, stage state, the
 * handler contract, engine options and the observability snapshot. The engine
 * is deliberately generic: handlers are the only workflow-specific part, so
 * any AI production pipeline can ride the same execution backbone.
 */

import type { WorkflowDefinition } from '@cineflow/config';
import type { OrchestrationErrorInfo } from './errors.js';
import type { ExecutionGraph } from './graph.js';
import type { EventBus } from './events.js';

export type WorkflowStatus =
  | 'Pending'
  | 'Running'
  | 'Paused'
  | 'Cancelling'
  | 'Cancelled'
  | 'Completed'
  | 'Failed';

export type StageStatus =
  | 'Pending'
  | 'Queued'
  | 'Running'
  | 'Succeeded'
  | 'Failed'
  | 'Retrying'
  | 'Cancelled'
  | 'Skipped'
  | 'AwaitingApproval'
  | 'Revising'
  | 'Completed';

export interface ApprovalState {
  requestedAt: string;
  decision?: 'approved' | 'rejected';
  decidedAt?: string;
  decidedBy?: string;
}

export interface StageState {
  stage: string;
  status: StageStatus;
  /** Executions so far, 0 before the first run. Doubles as the run index. */
  executions: number;
  /** Failed attempts since the last success, reset on revision. */
  attempt: number;
  /** Retry events for this stage, surfaced in snapshots. */
  retries: number;
  revision: number;
  inputContract: string;
  outputContract: string;
  startedAt?: string;
  finishedAt?: string;
  error?: OrchestrationErrorInfo;
  output?: { contract: string; payload: unknown; createdAt: string };
  skippedReason?: string;
  approval?: ApprovalState;
}

/** Context handed to every stage handler. */
export interface StageExecutionContext {
  runId: string;
  productionId: string;
  workflowName: string;
  stage: string;
  revision: number;
  attempt: number;
  inputContract: string;
  outputContract: string;
  /** Input payload: single dependency output, or a record keyed by stage. */
  input: unknown;
  /** Output of any completed or skipped dependency stage. */
  getOutput(stage: string): unknown;
  /** Aborted when the run is cancelled. Handlers should respect it. */
  signal: AbortSignal;
  log(message: string, extra?: Record<string, unknown>): void;
}

export type StageHandler = (ctx: StageExecutionContext) => Promise<unknown> | unknown;

/** Transport for stage execution. The default runs handlers in-process. */
export interface StageScheduler {
  enqueue(ctx: StageExecutionContext): Promise<unknown>;
}

/** Branch resolver: return false to skip a stage for this run. */
export type BranchResolver = (stage: string, ctx: { inputs: Map<string, unknown> }) => boolean | Promise<boolean>;

/** Approval gate: return true when the stage needs a human decision first. */
export type ApprovalGate = (stage: string) => boolean;

export interface WorkflowEngineOptions {
  runId: string;
  productionId: string;
  workflow: WorkflowDefinition;
  handlers: Readonly<Record<string, StageHandler>>;
  /** Optional custom transport, defaults to in-process execution. */
  scheduler?: StageScheduler;
  /** Default 4. Caps how many stages run at once. */
  maxConcurrent?: number;
  branchResolver?: BranchResolver;
  approvalGates?: ApprovalGate;
  /** Override retry limits per stage, keyed by stage name. */
  maxAttempts?: Readonly<Record<string, number>>;
  /** Backoff before a retry, defaults to the queue policy with 0 jitter. */
  retryBackoffMs?: (stage: string, attempt: number) => number;
  /** Input payload for stages with no dependencies, e.g. the production brief. */
  initialInput?: unknown;
  /** How revision resets cascade: full dependent closure (default) or the exact table. */
  revisionMode?: 'closure' | 'table';
  /** Queue wait time reported in snapshots, defaults to 0 in-process. */
  queueWaitMs?: number;
  /** Worker name reported in snapshots, defaults to in-memory. */
  workerName?: string;
  eventBus?: EventBus;
  /** Called with the graph after validation, mainly for tests and tooling. */
  onGraphReady?: (graph: ExecutionGraph) => void;
}

/** Observability surface every workflow exposes. */
export interface WorkflowSnapshot {
  workflowId: string;
  productionId: string;
  workflowName: string;
  status: WorkflowStatus;
  revision: number;
  currentStage: string[];
  completedStages: string[];
  remainingStages: string[];
  retryCount: number;
  executionDurationMs: number;
  queueWaitMs: number;
  workerName: string;
  progressPercent: number;
  startedAt?: string;
  finishedAt?: string;
  stages: Readonly<Record<string, StageState>>;
}

export interface WorkflowController {
  start(): WorkflowSnapshot;
  pause(): WorkflowSnapshot;
  resume(): WorkflowSnapshot;
  cancel(reason?: string): WorkflowSnapshot;
  approveStage(stage: string, decidedBy?: string): WorkflowSnapshot;
  rejectStage(stage: string, decidedBy?: string): WorkflowSnapshot;
  snapshot(): WorkflowSnapshot;
  /** Resolves when the run reaches a terminal status. */
  waitForCompletion(timeoutMs?: number): Promise<WorkflowSnapshot>;
  events: EventBus;
}
