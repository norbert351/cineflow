import type { WorkflowDefinition } from '@cineflow/config';
import type { StageScheduler } from './types.js';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflow } from './engine.js';
import { OrchestrationError, OrchestrationErrorCode } from './errors.js';
import { EventBus } from './events.js';
import { buildGraph } from './graph.js';
import {
  deferred,
  linearWorkflow,
  parallelWorkflow,
  passVerdict,
  registerStageQueue,
  registerWorkflowQueues,
  reviewWorkflow,
  reviseVerdict,
  sleep,
} from './__tests__/helpers.js';
import { longformHandlers } from './__tests__/fixtures.js';

function expectOrchestrationError(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable(`expected ${code} to be thrown`);
  } catch (err) {
    expect((err as OrchestrationError).code).toBe(code);
  }
}

function run(workflow: WorkflowDefinition, handlers: Record<string, (ctx: any) => unknown>, opts: Record<string, unknown> = {}) {
  registerWorkflowQueues(workflow, { maxAttemptsByStage: (opts.maxAttemptsByStage as Record<string, number>) ?? undefined });
  const bus = new EventBus();
  const controller = createWorkflow({
    runId: `run-${Math.random().toString(36).slice(2)}`,
    productionId: 'prod-test',
    workflow,
    handlers: handlers as never,
    eventBus: bus,
    retryBackoffMs: () => 0,
    ...opts,
  });
  return { controller, bus };
}

describe('workflow engine', () => {
  it('executes a linear workflow in dependency order and completes', async () => {
    const order: string[] = [];
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: () => order.push('a'),
        b: () => order.push('b'),
        c: () => order.push('c'),
      },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(order).toEqual(['a', 'b', 'c']);
    expect(snapshot.progressPercent).toBe(100);
    expect(snapshot.completedStages.sort()).toEqual(['a', 'b', 'c']);
    expect(snapshot.remainingStages).toEqual([]);
    expect(snapshot.workflowId).toBeTruthy();
    expect(snapshot.workerName).toBe('in-memory');
  });

  it('runs parallel lanes concurrently and merges before the dependent stage', async () => {
    const started = new Map<string, number>();
    const finished = new Map<string, number>();
    const { controller } = run(
      parallelWorkflow(),
      {
        a: async () => {
          started.set('a', Date.now());
          await sleep(30);
          finished.set('a', Date.now());
        },
        b: async () => {
          started.set('b', Date.now());
          await sleep(40);
          finished.set('b', Date.now());
        },
        c: async () => {
          started.set('c', Date.now());
          await sleep(40);
          finished.set('c', Date.now());
        },
        d: () => {
          // both b and c must have finished before d runs
          expect(finished.has('b')).toBe(true);
          expect(finished.has('c')).toBe(true);
        },
      },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    // b and c overlap: both start before either finishes
    expect(started.get('b')).toBeLessThan(finished.get('c') as number);
    expect(started.get('c')).toBeLessThan(finished.get('b') as number);
  });

  it('skips stages when the branch condition is false and runs dependents', async () => {
    const ran: string[] = [];
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: () => ran.push('a'),
        b: () => ran.push('b'),
        c: () => ran.push('c'),
      },
      {
        branchResolver: (stage: string) => stage !== 'b',
      },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(ran).toEqual(['a', 'c']);
    expect(snapshot.stages['b']!.status).toBe('Skipped');
    expect(snapshot.stages['b']!.skippedReason).toMatch(/branch/);
    expect(snapshot.progressPercent).toBe(100); // skipped counts as done
  });

  it('retries a stage that fails transiently, then succeeds', async () => {
    let attempts = 0;
    const events: string[] = [];
    const { controller } = run(
      linearWorkflow(['a']),
      {
        a: async () => {
          attempts += 1;
          if (attempts < 3) throw new Error('provider flake');
          return { ok: true };
        },
      },
    );
    controller.events.on((e) => events.push(e.type));
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(attempts).toBe(3);
    expect(events).toContain('StageRetried');
    expect(events.filter((e) => e === 'StageRetried')).toHaveLength(2);
    expect(snapshot.retryCount).toBe(2);
    expect(snapshot.stages['a']!.executions).toBe(3);
  });

  it('fails the run when retries are exhausted and cancels dependents', async () => {
    // unique stage name so the per-test retry policy is not shadowed by earlier registrations
    const ran: string[] = [];
    const { controller } = run(
      linearWorkflow(['flaky', 'b', 'c']),
      {
        flaky: () => {
          ran.push('flaky');
          throw new Error('always fails');
        },
        b: () => ran.push('b'),
        c: () => ran.push('c'),
      },
      { maxAttemptsByStage: { flaky: 2 } },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Failed');
    expect(snapshot.stages['flaky']!.status).toBe('Failed');
    expect(snapshot.stages['flaky']!.error?.code).toBe('STAGE_FAILED');
    expect(snapshot.stages['b']!.status).toBe('Cancelled');
    expect(snapshot.stages['c']!.status).toBe('Cancelled');
    expect(ran).toEqual(['flaky', 'flaky']);
    const failed = controller.events.ofType('WorkflowFailed');
    expect(failed[0]).toMatchObject({ error: { recoverable: true, suggestedAction: expect.any(String) } });
  });

  it('cancels a run mid-flight', async () => {
    const gate = deferred<void>();
    let bStarted = false;
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: () => undefined,
        b: async () => {
          bStarted = true;
          await gate.promise;
        },
        c: () => {
          throw new Error('should never run');
        },
      },
    );
    controller.start();
    while (!bStarted) await sleep(1);
    const cancelled = controller.cancel('user asked');
    expect(cancelled.status).toBe('Cancelled');
    expect(cancelled.stages['b']!.status).toBe('Cancelled');
    expect(cancelled.stages['c']!.status).toBe('Cancelled');
    gate.resolve();
    const final = await controller.waitForCompletion();
    expect(final.status).toBe('Cancelled');
    expect(controller.events.ofType('WorkflowCancelled')[0]).toMatchObject({ reason: 'user asked' });
  });

  it('pauses scheduling and resumes from the same point', async () => {
    const gate = deferred<void>();
    let bStarted = false;
    const ran: string[] = [];
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: async () => {
          ran.push('a');
        },
        b: async () => {
          bStarted = true;
          await gate.promise;
        },
        c: () => ran.push('c'),
      },
    );
    controller.start();
    while (!bStarted) await sleep(1);
    const paused = controller.pause();
    expect(paused.status).toBe('Paused');
    gate.resolve();
    await sleep(20);
    // b finished while paused, but c must not have been scheduled
    expect(ran).toEqual(['a']);
    const resumed = controller.resume();
    expect(resumed.status).toBe('Running');
    const final = await controller.waitForCompletion();
    expect(final.status).toBe('Completed');
    expect(ran).toEqual(['a', 'c']);
    expect(controller.events.ofType('WorkflowPaused')).toHaveLength(1);
    expect(controller.events.ofType('WorkflowResumed')).toHaveLength(1);
  });

  it('routes a revise verdict back through the revision loop and completes', async () => {
    const executions = new Map<string, number>();
    let reviewRuns = 0;
    const { controller } = run(
      reviewWorkflow(),
      {
        a: () => {
          executions.set('a', (executions.get('a') ?? 0) + 1);
          return { note: `a-run-${executions.get('a')}` };
        },
        b: () => {
          executions.set('b', (executions.get('b') ?? 0) + 1);
          return { note: `b-run-${executions.get('b')}` };
        },
        review: () => {
          reviewRuns += 1;
          executions.set('review', reviewRuns);
          return reviewRuns === 1 ? reviseVerdict(['a']) : passVerdict();
        },
      },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(snapshot.revision).toBe(1);
    expect(executions.get('a')).toBe(2);
    expect(executions.get('b')).toBe(2);
    expect(executions.get('review')).toBe(2);
    const revision = controller.events.ofType('RevisionRequested')[0] as { targetStages: string[]; resetStages: string[]; revision: number };
    expect(revision.targetStages).toEqual(['a']);
    expect(revision.revision).toBe(1);
    // the review stage re-ran on revision 1, meaning downstream cascade worked
    expect(snapshot.stages['review']!.revision).toBe(1);
  });

  it('fails the run when revisions exceed maxRevisions', async () => {
    const { controller } = run(
      reviewWorkflow({ maxRevisions: 1 }),
      {
        a: () => ({ note: 'a' }),
        b: () => ({ note: 'b' }),
        review: () => reviseVerdict(['a']),
      },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Failed');
    const failed = controller.events.ofType('WorkflowFailed')[0] as { error: { code: string } };
    expect(failed.error.code).toBe('REVISION_EXCEEDED');
  });

  it('keeps upstream and unrelated lanes untouched by a revision reset', async () => {
    // a -> b -> review, plus a parallel lane c that depends only on a
    const workflow: WorkflowDefinition = {
      schemaVersion: '1.0.0',
      name: 'revision-isolation',
      contentTypes: ['test'],
      stages: [
        { stage: 'a', dependsOn: [] },
        { stage: 'c', dependsOn: ['a'] },
        { stage: 'b', dependsOn: ['a'] },
        { stage: 'review', dependsOn: ['b'] },
      ],
      revisionTargets: {},
      maxRevisions: 3,
    };
    const executions = new Map<string, number>();
    const tick = (s: string) => executions.set(s, (executions.get(s) ?? 0) + 1);
    const { controller } = run(
      workflow,
      {
        a: () => {
          tick('a');
          return { note: 'a' };
        },
        c: () => {
          tick('c');
          return { note: 'c' };
        },
        b: () => {
          tick('b');
          return { note: 'b' };
        },
        review: () => {
          const run = executions.get('review') ?? 0;
          executions.set('review', run + 1);
          return run === 0 ? reviseVerdict(['b']) : passVerdict();
        },
      },
      { revisionMode: 'closure' },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(executions.get('a')).toBe(1); // upstream untouched
    expect(executions.get('c')).toBe(1); // unrelated lane untouched
    expect(executions.get('b')).toBe(2); // target re-ran
  });

  it('respects the revisionTargets table in table mode', async () => {
    const workflow = reviewWorkflow({ revisionTargets: { a: ['a'] } });
    const { controller } = run(
      workflow,
      {
        a: () => ({ note: 'a' }),
        b: () => ({ note: 'b' }),
        review: () => reviseVerdict(['a']),
      },
      { revisionMode: 'table' },
    );
    const snapshot = await controller.waitForCompletion();
    // table mode: only a is reset, so b keeps its first-run output
    expect(snapshot.status).toBe('Completed');
    expect(snapshot.revision).toBe(1);
    expect(snapshot.stages['a']!.revision).toBe(1);
  });

  it('waits for manual approval and runs after approval', async () => {
    const ran: string[] = [];
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: () => ran.push('a'),
        b: () => ran.push('b'),
        c: () => ran.push('c'),
      },
      { approvalGates: (stage: string) => stage === 'b' },
    );
    controller.start();
    await sleep(10);
    const waiting = controller.snapshot();
    expect(waiting.stages['b']!.status).toBe('AwaitingApproval');
    expect(waiting.currentStage).toContain('b');
    expect(controller.events.ofType('StageAwaitingApproval')).toHaveLength(1);
    controller.approveStage('b', 'ops');
    const final = await controller.waitForCompletion();
    expect(final.status).toBe('Completed');
    expect(ran).toEqual(['a', 'b', 'c']);
    expect(final.stages['b']!.approval?.decision).toBe('approved');
  });

  it('rejects an approval gate by skipping the stage', async () => {
    const ran: string[] = [];
    const { controller } = run(
      linearWorkflow(['a', 'b', 'c']),
      {
        a: () => ran.push('a'),
        b: () => ran.push('b'),
        c: () => ran.push('c'),
      },
      { approvalGates: (stage: string) => stage === 'b' },
    );
    controller.start();
    await sleep(10);
    controller.rejectStage('b', 'editor');
    const final = await controller.waitForCompletion();
    expect(final.status).toBe('Completed');
    expect(ran).toEqual(['a', 'c']);
    expect(final.stages['b']!.status).toBe('Skipped');
    expect(final.stages['b']!.approval?.decision).toBe('rejected');
  });

  it('rejects illegal transitions and control misuse with typed errors', async () => {
    const { controller } = run(
      linearWorkflow(['a']),
      { a: () => undefined },
    );
    expectOrchestrationError(() => controller.pause(), OrchestrationErrorCode.RUN_NOT_STARTED);
    controller.start();
    await controller.waitForCompletion();
    expectOrchestrationError(() => controller.start(), OrchestrationErrorCode.RUN_ALREADY_STARTED);
    expectOrchestrationError(() => controller.pause(), OrchestrationErrorCode.RUN_TERMINATED);
    expectOrchestrationError(() => controller.approveStage('a'), OrchestrationErrorCode.ILLEGAL_TRANSITION);
    expectOrchestrationError(() => controller.approveStage('ghost'), OrchestrationErrorCode.UNKNOWN_STAGE);
    // state machine unit-level rejection
    const { transitionStage } = await import('./state-machine.js');
    expectOrchestrationError(() => transitionStage({ status: 'Pending', stage: 'x' }, 'Running', 'w'), OrchestrationErrorCode.ILLEGAL_TRANSITION);
  });

  it('rejects invalid outputs against registered contracts without retrying', async () => {
    // 'inspect' carries the registered quality-verdict.v1 output contract
    registerStageQueue('inspect', { outputContract: 'quality-verdict.v1' });
    const { controller } = run(
      linearWorkflow(['inspect']),
      {
        inspect: () => ({ verdict: 'pass', scores: 'not-an-object' }),
      },
      { maxAttemptsByStage: { inspect: 3 } },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Failed');
    expect(snapshot.stages['inspect']!.status).toBe('Failed');
    expect(snapshot.stages['inspect']!.error?.code).toBe('SCHEMA_OUTPUT_INVALID');
    expect(snapshot.stages['inspect']!.executions).toBe(1); // schema failure is permanent, no retry
  });

  it('fails at construction when the graph is invalid, with diagnostics', () => {
    const dup: WorkflowDefinition = {
      schemaVersion: '1.0.0',
      name: 'dup',
      contentTypes: ['test'],
      stages: [
        { stage: 'a', dependsOn: [] },
        { stage: 'a', dependsOn: [] },
      ],
      revisionTargets: {},
      maxRevisions: 3,
    };
    try {
      run(dup, { a: () => undefined });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(OrchestrationError);
      expect((err as OrchestrationError).code).toBe('GRAPH_INVALID');
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: { code: string }[] } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === 'DUPLICATE_STAGE')).toBe(true);
    }
  });

  it('fails at construction when a stage has no queue', () => {
    const ghost: WorkflowDefinition = {
      schemaVersion: '1.0.0',
      name: 'ghost',
      contentTypes: ['test'],
      stages: [{ stage: 'ghost-stage', dependsOn: [] }],
      revisionTargets: {},
      maxRevisions: 3,
    };
    expectOrchestrationError(
      () =>
        createWorkflow({
          runId: 'r',
          productionId: 'p',
          workflow: ghost,
          handlers: { 'ghost-stage': () => undefined },
        }),
      OrchestrationErrorCode.GRAPH_INVALID,
    );
  });

  it('fails at construction when a handler is missing', () => {
    const wf = linearWorkflow(['a', 'b']);
    registerWorkflowQueues(wf);
    expectOrchestrationError(
      () =>
        createWorkflow({
          runId: 'r',
          productionId: 'p',
          workflow: wf,
          handlers: { a: () => undefined },
        }),
      OrchestrationErrorCode.STAGE_HANDLER_MISSING,
    );
  });

  it('routes stage execution through a custom scheduler when provided', async () => {
    const scheduler = vi.fn(async (ctx: { stage: string }) => ({ via: 'scheduler', stage: ctx.stage }));
    const { controller } = run(
      linearWorkflow(['a']),
      { a: () => ({ via: 'handler' }) },
      { scheduler: { enqueue: scheduler } as unknown as StageScheduler },
    );
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(scheduler).toHaveBeenCalledTimes(1);
    expect(snapshot.stages['a']!.output?.payload).toEqual({ via: 'scheduler', stage: 'a' });
  });

  it('emits the full lifecycle event sequence', async () => {
    const types: string[] = [];
    const { controller } = run(linearWorkflow(['a']), { a: () => ({ done: true }) });
    controller.events.on((e) => types.push(e.type));
    await controller.waitForCompletion();
    // WorkflowCreated fires in the constructor, before subscription
    expect(controller.events.history()[0]!.type).toBe('WorkflowCreated');
    expect(types[0]!).toBe('WorkflowStarted');
    expect(types).toContain('StageQueued');
    expect(types).toContain('StageStarted');
    expect(types).toContain('StageCompleted');
    expect(types[types.length - 1]!).toBe('WorkflowCompleted');
  });

  it('exposes the full observability surface', async () => {
    const { controller } = run(linearWorkflow(['a', 'b']), {
      a: () => ({ x: 1 }),
      b: () => ({ y: 2 }),
    });
    controller.start();
    const mid = controller.snapshot();
    expect(mid).toHaveProperty('workflowId');
    expect(mid).toHaveProperty('productionId');
    expect(mid).toHaveProperty('workflowName');
    expect(mid).toHaveProperty('status');
    expect(mid).toHaveProperty('currentStage');
    expect(mid).toHaveProperty('completedStages');
    expect(mid).toHaveProperty('remainingStages');
    expect(mid).toHaveProperty('retryCount');
    expect(mid).toHaveProperty('executionDurationMs');
    expect(mid).toHaveProperty('queueWaitMs');
    expect(mid).toHaveProperty('workerName');
    expect(mid).toHaveProperty('progressPercent');
    expect(mid).toHaveProperty('revision');
    const final = await controller.waitForCompletion();
    expect(final.progressPercent).toBe(100);
    expect(final.executionDurationMs).toBeGreaterThanOrEqual(0);
  });

  it('builds a valid graph for the committed longform workflow', async () => {
    const { loadWorkflow } = await import('@cineflow/config');
    const { resolve, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    const longform = loadWorkflow('longform.v1', resolve(repoRoot, 'configs'));
    const graph = buildGraph(longform);
    expect(graph.order).toHaveLength(16);
    expect(graph.order[0]).toBe('research');
    // publish depends on export, seo and thumbnail: a true merge point
    expect(graph.node('publish')?.dependsOn).toEqual(['export', 'seo', 'thumbnail']);
    expect(graph.transitiveDependents('visual-planning')).toEqual(
      expect.arrayContaining(['asset-collection', 'timeline-planning', 'publish']),
    );
  });
});

describe('longform end to end', () => {
  it('executes the committed longform.v1 workflow through all 16 stages', async () => {
    const wf = linearWorkflow(['research', 'script', 'seo', 'creative-direction']);
    void wf;
    const { loadWorkflow } = await import('@cineflow/config');
    const { resolve } = await import('node:path');
    const { dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    const longform = loadWorkflow('longform.v1', resolve(repoRoot, 'configs'));
    const handlers = longformHandlers();
    const bus = new EventBus();
    const controller = createWorkflow({
      runId: 'run-longform',
      productionId: 'prod-longform',
      workflow: longform,
      handlers,
      eventBus: bus,
      retryBackoffMs: () => 0,
    });
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(snapshot.progressPercent).toBe(100);
    // all 16 stages completed
    expect(snapshot.completedStages).toHaveLength(16);
    // publish consumed the merged inputs from export, seo and thumbnail
    const publish = snapshot.stages['publish']!;
    expect(publish.output?.contract).toBe('publish-output.v1');
    expect(publish.output?.payload).toMatchObject({ platform: 'youtube' });
    // the render stage output is a validated RenderManifest (render-output.v1)
    expect(snapshot.stages['render']!.output?.contract).toBe('render-output.v1');
    expect(snapshot.stages['render']!.output?.payload).toMatchObject({ renderPlanId: 'render-plan-fixture' });
    // no YouTube-specific logic in the engine: the same run uses canonical stages
    const events = bus.ofType('StageCompleted');
    expect(events).toHaveLength(16);
  });

  it('runs a full revision loop through the real quality-review contract', async () => {
    const { loadWorkflow } = await import('@cineflow/config');
    const { resolve, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    const longform = loadWorkflow('longform.v1', resolve(repoRoot, 'configs'));
    const handlers = longformHandlers({
      firstVerdict: reviseVerdict(['visual-planning']),
    });
    const controller = createWorkflow({
      runId: 'run-longform-revise',
      productionId: 'prod-longform-revise',
      workflow: longform,
      handlers,
      eventBus: new EventBus(),
      retryBackoffMs: () => 0,
    });
    const snapshot = await controller.waitForCompletion();
    expect(snapshot.status).toBe('Completed');
    expect(snapshot.revision).toBe(1);
    // visual-planning and everything that had already run re-ran
    expect(snapshot.stages['visual-planning']!.executions).toBe(2);
    expect(snapshot.stages['asset-collection']!.executions).toBe(2);
    expect(snapshot.stages['thumbnail']!.executions).toBe(2);
    expect(snapshot.stages['quality-review']!.executions).toBe(2);
    // publish sits downstream of quality-review, so it only ever ran once,
    // but under the new revision with the revised thumbnail input
    expect(snapshot.stages['publish']!.executions).toBe(1);
    expect(snapshot.stages['publish']!.revision).toBe(1);
    expect(snapshot.stages['publish']!.output?.payload).toMatchObject({ platform: 'youtube' });
    // upstream and the seo parallel lane were untouched
    expect(snapshot.stages['research']!.executions).toBe(1);
    expect(snapshot.stages['seo']!.executions).toBe(1);
    const revisionEvent = controller.events.ofType('RevisionRequested')[0] as { resetStages: string[] };
    expect(revisionEvent.resetStages).toContain('visual-planning');
    expect(revisionEvent.resetStages).toContain('publish');
    expect(revisionEvent.resetStages).not.toContain('seo');
  });
});
