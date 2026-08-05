/**
 * Orchestration error taxonomy. The engine never throws unstructured errors:
 * every failure is an OrchestrationError carrying a stable code, the workflow
 * and stage context, the original cause, a recoverable flag and a suggested
 * action, so the API and UI can react uniformly.
 */

export const OrchestrationErrorCode = {
  GRAPH_INVALID: 'GRAPH_INVALID',
  CYCLE_DETECTED: 'CYCLE_DETECTED',
  DUPLICATE_STAGE: 'DUPLICATE_STAGE',
  MISSING_STAGE: 'MISSING_STAGE',
  BROKEN_DEPENDENCY: 'BROKEN_DEPENDENCY',
  UNKNOWN_CONTRACT: 'UNKNOWN_CONTRACT',
  UNKNOWN_QUEUE: 'UNKNOWN_QUEUE',
  STAGE_HANDLER_MISSING: 'STAGE_HANDLER_MISSING',
  ILLEGAL_TRANSITION: 'ILLEGAL_TRANSITION',
  STAGE_FAILED: 'STAGE_FAILED',
  SCHEMA_OUTPUT_INVALID: 'SCHEMA_OUTPUT_INVALID',
  REVISION_EXCEEDED: 'REVISION_EXCEEDED',
  INVALID_REVISION_DIRECTIVE: 'INVALID_REVISION_DIRECTIVE',
  RUN_NOT_STARTED: 'RUN_NOT_STARTED',
  RUN_ALREADY_STARTED: 'RUN_ALREADY_STARTED',
  RUN_TERMINATED: 'RUN_TERMINATED',
  UNKNOWN_STAGE: 'UNKNOWN_STAGE',
} as const;

export type OrchestrationErrorCode = (typeof OrchestrationErrorCode)[keyof typeof OrchestrationErrorCode];

/** Structured error info attached to events, snapshots and the run record. */
export interface OrchestrationErrorInfo {
  code: OrchestrationErrorCode;
  message: string;
  workflowId: string;
  stage?: string;
  cause?: string;
  recoverable: boolean;
  suggestedAction: string;
}

/** Suggested actions per code, so callers never have to invent one. */
const SUGGESTED_ACTIONS: Record<OrchestrationErrorCode, string> = {
  GRAPH_INVALID: 'fix the workflow definition and retry',
  CYCLE_DETECTED: 'remove the cycle from the workflow definition and retry',
  DUPLICATE_STAGE: 'make every stage name unique and retry',
  MISSING_STAGE: 'add the missing stage to the workflow definition',
  BROKEN_DEPENDENCY: 'point the dependency at a declared stage',
  UNKNOWN_CONTRACT: 'register the contract or fix the stage queue mapping',
  UNKNOWN_QUEUE: 'register a queue for the stage before running the workflow',
  STAGE_HANDLER_MISSING: 'provide a handler for every stage in the workflow',
  ILLEGAL_TRANSITION: 'report a bug, the state machine rejected a transition',
  STAGE_FAILED: 'inspect the stage error and retry the stage or revise',
  SCHEMA_OUTPUT_INVALID: 'fix the stage output to match the contract, the job dead-letters',
  REVISION_EXCEEDED: 'raise maxRevisions or approve the current output',
  INVALID_REVISION_DIRECTIVE: 'fix the revision directive targets',
  RUN_NOT_STARTED: 'call start() before controlling the run',
  RUN_ALREADY_STARTED: 'a run can only be started once',
  RUN_TERMINATED: 'the run already finished, no further control is possible',
  UNKNOWN_STAGE: 'reference a stage that exists in the workflow graph',
};

const RECOVERABLE_CODES: ReadonlySet<OrchestrationErrorCode> = new Set<OrchestrationErrorCode>([
  OrchestrationErrorCode.STAGE_FAILED,
  OrchestrationErrorCode.RUN_NOT_STARTED,
]);

export class OrchestrationError extends Error {
  readonly code: OrchestrationErrorCode;
  readonly workflowId: string;
  readonly stage?: string;
  override readonly cause?: string;
  readonly recoverable: boolean;
  readonly suggestedAction: string;

  constructor(
    code: OrchestrationErrorCode,
    message: string,
    opts?: { workflowId?: string; stage?: string; cause?: unknown },
  ) {
    super(message);
    this.name = 'OrchestrationError';
    this.code = code;
    this.workflowId = opts?.workflowId ?? 'unknown';
    this.stage = opts?.stage;
    this.cause = opts?.cause instanceof Error ? opts.cause.message : opts?.cause !== undefined ? String(opts.cause) : undefined;
    this.recoverable = RECOVERABLE_CODES.has(code);
    this.suggestedAction = SUGGESTED_ACTIONS[code];
  }

  toInfo(): OrchestrationErrorInfo {
    return {
      code: this.code,
      message: this.message,
      workflowId: this.workflowId,
      stage: this.stage,
      cause: this.cause,
      recoverable: this.recoverable,
      suggestedAction: this.suggestedAction,
    };
  }
}
