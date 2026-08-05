/**
 * Workflow engine. Loads a workflow definition, builds and validates its DAG,
 * then executes it: sequential chains, parallel lanes, conditional branches,
 * merges, retries, manual approvals, pause/resume/cancel and the bounded
 * revision loop. Every lifecycle step emits a typed event and every stage
 * transition is validated by the state machine. Nothing here knows about
 * YouTube or any niche: the engine runs any workflow definition backed by
 * registered queues and handlers.
 */

import { hasContractSchema, QUEUE_REGISTRY } from '@cineflow/queue';
import { getContractSchema } from '@cineflow/shared';
import { EventBus, type WorkflowEvent } from './events.js';
import { OrchestrationError, OrchestrationErrorCode, type OrchestrationErrorInfo } from './errors.js';
import { buildGraph, inputContractForStage, outputContractForStage, type ExecutionGraph } from './graph.js';
import { resolveRevisionPlan } from './revision.js';
import { SATISFIED_STAGE_STATUSES, TERMINAL_STAGE_STATUSES, transitionStage } from './state-machine.js';
import type {
  StageExecutionContext,
  StageHandler,
  StageState,
  WorkflowController,
  WorkflowEngineOptions,
  WorkflowSnapshot,
  WorkflowStatus,
} from './types.js';

interface Completion {
  resolve: (snapshot: WorkflowSnapshot) => void;
  timer?: NodeJS.Timeout;
}

class WorkflowEngine {
  readonly options: WorkflowEngineOptions;
  readonly graph: ExecutionGraph;
  readonly bus: EventBus;

  #status: WorkflowStatus = 'Pending';
  #revision = 0;
  #stages = new Map<string, StageState>();
  #startedAt?: string;
  #finishedAt?: string;
  #paused = false;
  #abort = new AbortController();
  #inFlight = new Set<string>();
  #deciding = new Set<string>();
  #pumping = false;
  #completion?: Completion;
  #workerName: string;
  #queueWaitMs: number;

  constructor(options: WorkflowEngineOptions) {
    this.options = options;
    this.#workerName = options.workerName ?? 'in-memory';
    this.#queueWaitMs = options.queueWaitMs ?? 0;

    let graph: ExecutionGraph;
    try {
      graph = buildGraph(options.workflow, { requireRegisteredQueues: true });
    } catch (err) {
      if (err instanceof OrchestrationError) throw err;
      throw new OrchestrationError(OrchestrationErrorCode.GRAPH_INVALID, `workflow ${options.workflow.name} failed graph validation`, {
        workflowId: options.runId,
        cause: err,
      });
    }
    this.graph = graph;
    options.onGraphReady?.(graph);

    // Every stage must have a handler before the run can start.
    for (const stage of graph.order) {
      if (!options.handlers[stage]) {
        throw new OrchestrationError(
          OrchestrationErrorCode.STAGE_HANDLER_MISSING,
          `no handler provided for stage ${stage}`,
          { workflowId: options.runId, stage },
        );
      }
    }
    // Retry overrides must reference declared stages.
    if (options.maxAttempts) {
      for (const stage of Object.keys(options.maxAttempts)) {
        if (!graph.hasStage(stage)) {
          throw new OrchestrationError(OrchestrationErrorCode.UNKNOWN_STAGE, `maxAttempts references unknown stage ${stage}`, {
            workflowId: options.runId,
            stage,
          });
        }
      }
    }

    this.bus = options.eventBus ?? new EventBus();
    for (const stage of graph.order) {
      this.#stages.set(stage, {
        stage,
        status: 'Pending',
        executions: 0,
        attempt: 0,
        retries: 0,
        revision: 0,
        inputContract: inputContractForStage(stage),
        outputContract: outputContractForStage(stage),
      });
    }

    this.bus.emit({
      type: 'WorkflowCreated',
      workflowId: options.runId,
      productionId: options.productionId,
      workflowName: options.workflow.name,
      createdAt: new Date().toISOString(),
    });
  }

  // ------------------------------------------------------------------ control

  start(): WorkflowSnapshot {
    if (this.#status !== 'Pending') {
      throw new OrchestrationError(OrchestrationErrorCode.RUN_ALREADY_STARTED, 'run has already started', { workflowId: this.options.runId });
    }
    this.#status = 'Running';
    this.#startedAt = new Date().toISOString();
    this.bus.emit({
      type: 'WorkflowStarted',
      workflowId: this.options.runId,
      productionId: this.options.productionId,
      startedAt: this.#startedAt,
    });
    void this.#pump();
    return this.snapshot();
  }

  pause(): WorkflowSnapshot {
    this.#assertRunning();
    this.#paused = true;
    this.#status = 'Paused';
    this.bus.emit({ type: 'WorkflowPaused', workflowId: this.options.runId, pausedAt: new Date().toISOString() });
    return this.snapshot();
  }

  resume(): WorkflowSnapshot {
    this.#assertRunning();
    this.#paused = false;
    this.#status = 'Running';
    this.bus.emit({ type: 'WorkflowResumed', workflowId: this.options.runId, resumedAt: new Date().toISOString() });
    void this.#pump();
    return this.snapshot();
  }

  cancel(reason?: string): WorkflowSnapshot {
    this.#assertRunning();
    this.#status = 'Cancelling';
    this.#abort.abort(new OrchestrationError(OrchestrationErrorCode.RUN_TERMINATED, reason ?? 'run cancelled', { workflowId: this.options.runId }));
    for (const stage of this.#stages.values()) {
      // Already done stages keep their results; everything active is cancelled.
      if (TERMINAL_STAGE_STATUSES.has(stage.status) || stage.status === 'Succeeded' || stage.status === 'Skipped') continue;
      stage.status = transitionStage(stage, 'Cancelled', this.options.runId);
      stage.finishedAt = new Date().toISOString();
    }
    this.#finalize('Cancelled', reason);
    void this.#pump();
    return this.snapshot();
  }

  approveStage(stage: string, decidedBy?: string): WorkflowSnapshot {
    const state = this.#requireStage(stage);
    if (state.status !== 'AwaitingApproval') {
      throw new OrchestrationError(OrchestrationErrorCode.ILLEGAL_TRANSITION, `stage ${stage} is not awaiting approval`, {
        workflowId: this.options.runId,
        stage,
      });
    }
    state.approval = { ...(state.approval ?? { requestedAt: new Date().toISOString() }), decision: 'approved', decidedAt: new Date().toISOString(), decidedBy };
    state.status = transitionStage(state, 'Queued', this.options.runId);
    this.#emitStageQueued(state);
    // The pump only schedules Pending/Revising stages, so re-enter execution.
    this.#runQueued(state);
    return this.snapshot();
  }

  rejectStage(stage: string, decidedBy?: string): WorkflowSnapshot {
    const state = this.#requireStage(stage);
    if (state.status !== 'AwaitingApproval') {
      throw new OrchestrationError(OrchestrationErrorCode.ILLEGAL_TRANSITION, `stage ${stage} is not awaiting approval`, {
        workflowId: this.options.runId,
        stage,
      });
    }
    state.approval = { ...(state.approval ?? { requestedAt: new Date().toISOString() }), decision: 'rejected', decidedAt: new Date().toISOString(), decidedBy };
    state.status = transitionStage(state, 'Skipped', this.options.runId);
    state.skippedReason = `approval rejected${decidedBy ? ` by ${decidedBy}` : ''}`;
    state.finishedAt = new Date().toISOString();
    this.bus.emit({ type: 'StageSkipped', workflowId: this.options.runId, stage, reason: state.skippedReason });
    void this.#pump();
    return this.snapshot();
  }

  snapshot(): WorkflowSnapshot {
    const now = Date.now();
    const started = this.#startedAt ? Date.parse(this.#startedAt) : now;
    const finished = this.#finishedAt ? Date.parse(this.#finishedAt) : undefined;
    const stages = Object.fromEntries([...this.#stages.entries()].map(([name, s]) => [name, { ...s }]));
    const done = [...this.#stages.values()].filter((s) =>
      ['Succeeded', 'Completed', 'Skipped', 'Cancelled'].includes(s.status),
    ).length;
    return {
      workflowId: this.options.runId,
      productionId: this.options.productionId,
      workflowName: this.options.workflow.name,
      status: this.#status,
      revision: this.#revision,
      currentStage: [...this.#stages.values()]
        .filter((s) => ['Queued', 'Running', 'AwaitingApproval', 'Retrying', 'Revising'].includes(s.status))
        .map((s) => s.stage),
      completedStages: [...this.#stages.values()].filter((s) => s.status === 'Succeeded' || s.status === 'Completed').map((s) => s.stage),
      remainingStages: [...this.#stages.values()].filter((s) => s.status === 'Pending').map((s) => s.stage),
      retryCount: [...this.#stages.values()].reduce((sum, s) => sum + s.retries, 0),
      executionDurationMs: (finished ?? now) - started,
      queueWaitMs: this.#queueWaitMs,
      workerName: this.#workerName,
      progressPercent: Math.round((done / this.#stages.size) * 100),
      startedAt: this.#startedAt,
      finishedAt: this.#finishedAt,
      stages,
    };
  }

  waitForCompletion(timeoutMs?: number): Promise<WorkflowSnapshot> {
    // Convenience: waiting on a run that has not started starts it.
    if (this.#status === 'Pending') this.start();
    if (this.#completion) return Promise.resolve(this.snapshot());
    return new Promise<WorkflowSnapshot>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            reject(new OrchestrationError(OrchestrationErrorCode.RUN_TERMINATED, 'timed out waiting for completion', { workflowId: this.options.runId }));
          }, timeoutMs)
        : undefined;
      this.#completion = { resolve, timer };
      this.#tryResolveCompletion();
    });
  }

  // -------------------------------------------------------------- scheduling

  /** Stages whose dependencies are all satisfied, in topological order. */
  #readyStages(): StageState[] {
    const ready: StageState[] = [];
    for (const stage of this.graph.order) {
      const state = this.#stages.get(stage);
      if (!state) return ready;
      // Pending stages await their first run, Revising stages await their re-run.
      if (state.status !== 'Pending' && state.status !== 'Revising') continue;
      const node = this.graph.node(stage);
      const satisfied = (node?.dependsOn ?? []).every((dep) => {
        const depState = this.#stages.get(dep);
        return depState !== undefined && SATISFIED_STAGE_STATUSES.has(depState.status);
      });
      if (satisfied) ready.push(state);
    }
    return ready;
  }

  async #pump(): Promise<void> {
    if (this.#pumping) return;
    this.#pumping = true;
    try {
      while (this.#status === 'Running' && !this.#paused) {
        // Stages already being decided or executed are handled by their own
        // settle callbacks, so they must not block the loop or get re-dispatched.
        const ready = this.#readyStages().filter(
          (s) => !this.#deciding.has(s.stage) && !this.#inFlight.has(s.stage),
        );
        if (ready.length === 0) {
          if (this.#deciding.size > 0 || this.#inFlight.size > 0) return;
          this.#finalizeIfDone();
          return;
        }
        const slots = this.#maxConcurrent() - this.#inFlight.size - this.#deciding.size;
        if (slots <= 0) return;
        for (const state of ready.slice(0, slots)) {
          this.#dispatch(state);
        }
      }
    } finally {
      this.#pumping = false;
    }
  }

  #dispatch(state: StageState): void {
    if (this.#status !== 'Running') return;
    // Guard against re-dispatch while a decision is pending: an async branch
    // resolver leaves the stage Pending, so the pump loop must not re-queue it.
    if (this.#deciding.has(state.stage)) return;
    this.#deciding.add(state.stage);
    void this.#decide(state)
      .then((action) => {
        this.#deciding.delete(state.stage);
        if (action === 'execute') {
          this.#inFlight.add(state.stage);
          void this.#execute(state).finally(() => {
            this.#inFlight.delete(state.stage);
            void this.#pump();
          });
        }
        void this.#pump();
      })
      .catch((err: unknown) => {
        this.#deciding.delete(state.stage);
        // A failed decision (e.g. an illegal transition) fails the run loudly.
        this.#handleStageFailure(state, err);
      });
  }

  /** Branch and approval decisions happen before a stage is queued. */
  async #decide(state: StageState): Promise<'execute' | 'wait'> {
    const inputs = this.#dependencyInputMap(state.stage);
    const branch = this.options.branchResolver;
    if (branch) {
      let run: boolean;
      try {
        run = await branch(state.stage, { inputs });
      } catch {
        run = false;
      }
      if (!run) {
        state.status = transitionStage(state, 'Skipped', this.options.runId);
        state.skippedReason = 'branch condition evaluated false';
        state.finishedAt = new Date().toISOString();
        this.bus.emit({ type: 'StageSkipped', workflowId: this.options.runId, stage: state.stage, reason: state.skippedReason });
        return 'wait';
      }
    }
    if (this.options.approvalGates?.(state.stage)) {
      state.status = transitionStage(state, 'AwaitingApproval', this.options.runId);
      state.approval = { requestedAt: new Date().toISOString() };
      this.bus.emit({ type: 'StageAwaitingApproval', workflowId: this.options.runId, stage: state.stage, requestedAt: state.approval.requestedAt });
      return 'wait';
    }
    state.status = transitionStage(state, 'Queued', this.options.runId);
    this.#emitStageQueued(state);
    return 'execute';
  }

  async #execute(state: StageState): Promise<void> {
    const runId = this.options.runId;
    if (state.status !== 'Queued') return;
    state.status = transitionStage(state, 'Running', runId);
    state.executions += 1;
    state.startedAt = new Date().toISOString();
    this.bus.emit({
      type: 'StageStarted',
      workflowId: runId,
      stage: state.stage,
      runIndex: state.executions,
      revision: state.revision,
      workerName: this.#workerName,
      startedAt: state.startedAt,
    });

    const handler = this.options.handlers[state.stage] as StageHandler;
    const ctx: StageExecutionContext = {
      runId,
      productionId: this.options.productionId,
      workflowName: this.options.workflow.name,
      stage: state.stage,
      revision: state.revision,
      attempt: state.attempt + 1,
      inputContract: state.inputContract,
      outputContract: state.outputContract,
      input: this.#dependencyInputs(state.stage),
      getOutput: (stage) => this.#stages.get(stage)?.output?.payload,
      signal: this.#abort.signal,
      log: () => undefined,
    };

    try {
      const payload = await (this.options.scheduler
        ? this.options.scheduler.enqueue(ctx)
        : Promise.resolve(handler(ctx)));
      state.finishedAt = new Date().toISOString();
      if (this.#status === 'Cancelling' || this.#status === 'Cancelled' || this.#status === 'Failed') {
        return; // result discarded, stage already settled by the control action
      }
      const validated = this.#validateOutput(state, payload);
      state.status = transitionStage(state, 'Succeeded', runId);
      state.output = { contract: state.outputContract, payload: validated, createdAt: new Date().toISOString() };
      state.error = undefined;
      state.attempt = 0;
      this.bus.emit({
        type: 'StageCompleted',
        workflowId: runId,
        stage: state.stage,
        outputContract: state.outputContract,
        durationMs: Date.parse(state.finishedAt) - Date.parse(state.startedAt),
        revision: state.revision,
      });
      this.#maybeHandleRevision(state);
    } catch (err) {
      state.finishedAt = new Date().toISOString();
      if (this.#status === 'Cancelling' || this.#status === 'Cancelled' || this.#status === 'Failed') {
        return;
      }
      this.#handleStageFailure(state, err);
    }
  }

  /** Validate output against the registered contract schema when one exists. */
  #validateOutput(state: StageState, payload: unknown): unknown {
    if (!hasContractSchema(state.outputContract)) return payload;
    const schema = getContractSchema(state.outputContract);
    if (!schema) return payload;
    const result = schema.safeParse(payload);
    if (!result.success) {
      // Schema-invalid output is permanent: it dead-letters, never retries.
      throw new OrchestrationError(
        'SCHEMA_OUTPUT_INVALID',
        `stage ${state.stage} output failed contract ${state.outputContract} validation`,
        { workflowId: this.options.runId, stage: state.stage, cause: result.error },
      );
    }
    return result.data;
  }

  #handleStageFailure(state: StageState, error: unknown): void {
    const maxAttempts = this.options.maxAttempts?.[state.stage] ?? QUEUE_REGISTRY.forStage(state.stage)?.retry.maxAttempts ?? 1;
    const retryable = error instanceof OrchestrationError ? error.recoverable : !(error instanceof OrchestrationError);
    const info: OrchestrationErrorInfo = error instanceof OrchestrationError
      ? error.toInfo()
      : {
          code: OrchestrationErrorCode.STAGE_FAILED,
          message: error instanceof Error ? error.message : String(error),
          workflowId: this.options.runId,
          stage: state.stage,
          cause: error instanceof Error ? error.message : undefined,
          recoverable: true,
          suggestedAction: 'inspect the stage error and retry the stage or revise',
        };

    if (retryable && state.attempt + 1 < maxAttempts) {
      state.status = transitionStage(state, 'Retrying', this.options.runId);
      state.attempt += 1;
      state.retries += 1;
      state.error = info;
      const backoffMs = this.options.retryBackoffMs?.(state.stage, state.attempt) ?? 0;
      this.bus.emit({
        type: 'StageRetried',
        workflowId: this.options.runId,
        stage: state.stage,
        attempt: state.attempt,
        nextAttempt: state.attempt + 1,
        backoffMs,
      });
      setTimeout(() => {
        if (this.#status !== 'Running' || this.#paused) return;
        state.status = transitionStage(state, 'Queued', this.options.runId);
        this.#emitStageQueued(state);
        // Re-enter execution directly: the pump only schedules Pending/Revising stages.
        this.#runQueued(state);
      }, backoffMs);
      return;
    }

    state.status = transitionStage(state, 'Failed', this.options.runId);
    state.error = info;
    this.bus.emit({ type: 'StageFailed', workflowId: this.options.runId, stage: state.stage, error: info, attempt: state.attempt + 1 });
    this.#failRun(info);
  }

  #maybeHandleRevision(state: StageState): void {
    const payload = state.output?.payload;
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('verdict' in payload) ||
      (payload as { verdict?: string }).verdict !== 'revise'
    ) {
      return;
    }
    const directive = (payload as { revisionDirective?: { targetStages?: string[] } }).revisionDirective;
    if (!directive?.targetStages?.length) {
      this.#failRun({
        code: OrchestrationErrorCode.INVALID_REVISION_DIRECTIVE,
        message: `stage ${state.stage} returned revise without a revisionDirective`,
        workflowId: this.options.runId,
        stage: state.stage,
        recoverable: false,
        suggestedAction: 'fix the revision directive targets',
      });
      return;
    }
    if (this.#revision >= this.options.workflow.maxRevisions) {
      this.#failRun({
        code: OrchestrationErrorCode.REVISION_EXCEEDED,
        message: `workflow ${this.options.workflow.name} exceeded maxRevisions ${this.options.workflow.maxRevisions}`,
        workflowId: this.options.runId,
        stage: state.stage,
        recoverable: false,
        suggestedAction: 'raise maxRevisions or approve the current output',
      });
      return;
    }
    const plan = resolveRevisionPlan(
      this.options.workflow,
      this.graph,
      directive as { targetStages: string[]; reason: string; requiredChanges: string[] },
      this.#revision,
      this.options.revisionMode ?? 'closure',
    );
    this.#revision = plan.nextRevision;
    for (const stage of plan.resetStages) {
      const target = this.#stages.get(stage);
      if (!target) continue;
      target.revision = plan.nextRevision;
      target.attempt = 0;
      target.error = undefined;
      if (target.status === 'Succeeded') {
        target.status = transitionStage(target, 'Revising', this.options.runId);
      } else if (target.status === 'Skipped') {
        target.status = transitionStage(target, 'Pending', this.options.runId);
        target.skippedReason = undefined;
      } else if (target.status === 'Pending') {
        // Never ran yet: stays Pending, revision bump marks it for the new revision.
      }
    }
    this.bus.emit({
      type: 'RevisionRequested',
      workflowId: this.options.runId,
      targetStages: plan.targetStages,
      resetStages: plan.resetStages,
      revision: plan.nextRevision,
    });
  }

  // -------------------------------------------------------------- finalize

  #finalizeIfDone(): void {
    const remaining = [...this.#stages.values()].filter((s) => !TERMINAL_STAGE_STATUSES.has(s.status) && s.status !== 'Succeeded' && s.status !== 'Skipped');
    if (remaining.length > 0) return; // waiting on approvals, revisions or retries
    this.#finalize('Completed');
  }

  #finalize(status: 'Completed' | 'Failed' | 'Cancelled', reason?: string): void {
    this.#status = status;
    this.#finishedAt = new Date().toISOString();
    for (const state of this.#stages.values()) {
      if (state.status === 'Succeeded') {
        state.status = transitionStage(state, 'Completed', this.options.runId);
      }
    }
    if (status === 'Completed') {
      this.bus.emit({
        type: 'WorkflowCompleted',
        workflowId: this.options.runId,
        completedAt: this.#finishedAt,
        durationMs: Date.parse(this.#finishedAt) - Date.parse(this.#startedAt ?? this.#finishedAt),
        revision: this.#revision,
      });
    } else if (status === 'Cancelled') {
      this.bus.emit({ type: 'WorkflowCancelled', workflowId: this.options.runId, cancelledAt: this.#finishedAt, reason });
    }
    this.#tryResolveCompletion();
  }

  #failRun(error: OrchestrationErrorInfo): void {
    this.#status = 'Failed';
    this.#finishedAt = new Date().toISOString();
    this.#abort.abort(new OrchestrationError(error.code, error.message, { workflowId: this.options.runId, stage: error.stage }));
    for (const state of this.#stages.values()) {
      if (state.status === 'Running') continue;
      if (TERMINAL_STAGE_STATUSES.has(state.status) || state.status === 'Succeeded' || state.status === 'Skipped') continue;
      state.status = transitionStage(state, 'Cancelled', this.options.runId);
      state.finishedAt = new Date().toISOString();
    }
    this.bus.emit({ type: 'WorkflowFailed', workflowId: this.options.runId, failedAt: this.#finishedAt, error });
    this.#finalize('Failed');
  }

  #tryResolveCompletion(): void {
    if (!this.#completion) return;
    const done = this.#status === 'Completed' || this.#status === 'Failed' || this.#status === 'Cancelled';
    if (!done) return;
    const { resolve, timer } = this.#completion;
    if (timer) clearTimeout(timer);
    this.#completion = undefined;
    resolve(this.snapshot());
  }

  // ------------------------------------------------------------------ utils

  #maxConcurrent(): number {
    return this.options.maxConcurrent ?? 4;
  }

  #assertRunning(): void {
    if (this.#status === 'Pending') {
      throw new OrchestrationError(OrchestrationErrorCode.RUN_NOT_STARTED, 'run has not started', { workflowId: this.options.runId });
    }
    if (this.#status === 'Failed' || this.#status === 'Cancelled' || this.#status === 'Completed') {
      throw new OrchestrationError(OrchestrationErrorCode.RUN_TERMINATED, `run already ${this.#status}`, { workflowId: this.options.runId });
    }
  }

  #requireStage(stage: string): StageState {
    const state = this.#stages.get(stage);
    if (!state) {
      throw new OrchestrationError(OrchestrationErrorCode.UNKNOWN_STAGE, `unknown stage ${stage}`, { workflowId: this.options.runId, stage });
    }
    return state;
  }

  #dependencyInputs(stage: string): unknown {
    const deps = this.graph.node(stage)?.dependsOn ?? [];
    if (deps.length === 0) return this.options.initialInput;
    const inputs = new Map<string, unknown>();
    for (const dep of deps) {
      inputs.set(dep, this.#stages.get(dep)?.output?.payload);
    }
    if (deps.length === 1) return inputs.get(deps[0] as string);
    return Object.fromEntries(inputs.entries());
  }

  /** Dependency outputs as a map, used by branch resolvers. */
  #dependencyInputMap(stage: string): Map<string, unknown> {
    const deps = this.graph.node(stage)?.dependsOn ?? [];
    const inputs = new Map<string, unknown>();
    for (const dep of deps) {
      inputs.set(dep, this.#stages.get(dep)?.output?.payload);
    }
    return inputs;
  }

  #emitStageQueued(state: StageState): void {
    this.bus.emit({
      type: 'StageQueued',
      workflowId: this.options.runId,
      stage: state.stage,
      runIndex: state.executions,
      revision: state.revision,
      queue: `q.${state.stage}`,
    } satisfies WorkflowEvent);
  }

  /** Execute a stage that is already Queued, tracking it as in-flight. */
  #runQueued(state: StageState): void {
    this.#inFlight.add(state.stage);
    void this.#execute(state).finally(() => {
      this.#inFlight.delete(state.stage);
      void this.#pump();
    });
  }
}

/** Create a workflow controller. Validates the graph and handlers up front. */
export function createWorkflow(options: WorkflowEngineOptions): WorkflowController {
  const engine = new WorkflowEngine(options);
  return {
    start: () => engine.start(),
    pause: () => engine.pause(),
    resume: () => engine.resume(),
    cancel: (reason?: string) => engine.cancel(reason),
    approveStage: (stage: string, decidedBy?: string) => engine.approveStage(stage, decidedBy),
    rejectStage: (stage: string, decidedBy?: string) => engine.rejectStage(stage, decidedBy),
    snapshot: () => engine.snapshot(),
    waitForCompletion: (timeoutMs?: number) => engine.waitForCompletion(timeoutMs),
    events: engine.bus,
  };
}
