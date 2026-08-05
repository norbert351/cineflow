/**
 * Test helpers for orchestration specs. Register custom queues for mini
 * workflows so the engine runs without touching the canonical pipeline, then
 * build workflow definitions on top of them. The queue name follows the
 * platform invariant q.<stage>, so graph validation resolves it directly.
 */

import type { WorkflowDefinition } from '@cineflow/config';
import { declareContract, QUEUE_REGISTRY, queueDefinitionSchema, QueueKind } from '@cineflow/queue';

/** Register a queue for a custom test stage. Idempotent for identical stages. */
export function registerStageQueue(stage: string, opts?: { outputContract?: string; maxAttempts?: number }): void {
  const inputContract = `${stage}.v1`;
  const outputContract = opts?.outputContract ?? `${stage}-output.v1`;
  declareContract(inputContract);
  declareContract(outputContract);
  const name = `q.${stage}`;
  if (QUEUE_REGISTRY.has(name)) return;
  QUEUE_REGISTRY.register(
    queueDefinitionSchema.parse({
      name,
      version: '1.0.0',
      kind: QueueKind.STAGE,
      description: `test queue for ${stage}`,
      inputContract,
      outputContract,
      retry: {
        maxAttempts: opts?.maxAttempts ?? 3,
        backoff: 'exponential',
        baseDelayMs: 1,
        jitter: false,
        repairRetry: false,
      },
      concurrency: 2,
      timeoutSeconds: 60,
      priority: 0,
      worker: 'agent-workers',
    }),
  );
}

/**
 * Register queues for every stage in a workflow, and translate the stage
 * names into the q.t<n>.<stage> queue names the registry knows.
 */
export function registerWorkflowQueues(workflow: WorkflowDefinition, opts?: { maxAttemptsByStage?: Record<string, number> }): void {
  for (const s of workflow.stages) {
    registerStageQueue(s.stage, { maxAttempts: opts?.maxAttemptsByStage?.[s.stage] });
  }
}

/** Build a linear workflow: a -> b -> c -> ... */
export function linearWorkflow(stages: string[], extra?: Partial<WorkflowDefinition>): WorkflowDefinition {
  return {
    schemaVersion: '1.0.0',
    name: `linear-${stages.join('-')}`,
    contentTypes: ['test'],
    stages: stages.map((stage, i) => ({
      stage,
      dependsOn: i === 0 ? [] : [stages[i - 1] as string],
    })),
    revisionTargets: {},
    maxRevisions: 3,
    ...extra,
  };
}

/** A workflow with parallel lanes and a merge point. */
export function parallelWorkflow(): WorkflowDefinition {
  return {
    schemaVersion: '1.0.0',
    name: 'parallel',
    contentTypes: ['test'],
    stages: [
      { stage: 'a', dependsOn: [] },
      { stage: 'b', dependsOn: ['a'] },
      { stage: 'c', dependsOn: ['a'] },
      { stage: 'd', dependsOn: ['b', 'c'] },
    ],
    revisionTargets: {},
    maxRevisions: 3,
  };
}

/** A workflow with a review stage whose verdict drives the revision loop. */
export function reviewWorkflow(extra?: Partial<WorkflowDefinition>): WorkflowDefinition {
  return {
    schemaVersion: '1.0.0',
    name: 'review',
    contentTypes: ['test'],
    stages: [
      { stage: 'a', dependsOn: [] },
      { stage: 'b', dependsOn: ['a'] },
      { stage: 'review', dependsOn: ['b'] },
    ],
    revisionTargets: {},
    maxRevisions: 3,
    ...extra,
  };
}

/** Sleep helper for timing-sensitive assertions. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A deferred that tests resolve manually. */
export function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Minimal valid quality verdict payloads. */
export function passVerdict(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    verdict: 'pass',
    scores: {
      narrationMatch: 9,
      visualMatch: 9,
      audioMatch: 9,
      continuity: 9,
      pacing: 9,
      retentionRisk: 9,
      repetition: 9,
    },
  };
}

export function reviseVerdict(targetStages: string[]): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    verdict: 'revise',
    scores: {
      narrationMatch: 4,
      visualMatch: 4,
      audioMatch: 4,
      continuity: 4,
      pacing: 4,
      retentionRisk: 4,
      repetition: 4,
    },
    issues: [{ severity: 'high', dimension: 'narrationMatch', message: 'needs work', stageRef: targetStages[0] }],
    revisionDirective: {
      targetStages,
      reason: 'first pass failed',
      requiredChanges: ['improve narration'],
    },
  };
}
