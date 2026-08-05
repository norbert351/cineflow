import { describe, expect, it } from 'vitest';
import { buildGraph } from './graph.js';
import { resolveRevisionPlan } from './revision.js';
import type { WorkflowDefinition } from '@cineflow/config';

function workflow(extra?: Partial<WorkflowDefinition>): WorkflowDefinition {
  return {
    schemaVersion: '1.0.0',
    name: 'rev',
    contentTypes: ['test'],
    stages: [
      { stage: 'a', dependsOn: [] },
      { stage: 'b', dependsOn: ['a'] },
      { stage: 'c', dependsOn: ['a'] },
      { stage: 'd', dependsOn: ['b', 'c'] },
    ],
    revisionTargets: {},
    maxRevisions: 3,
    ...extra,
  };
}

const directive = { targetStages: ['b'], reason: 'r', requiredChanges: ['c'] };

function graphOf(wf: WorkflowDefinition) {
  return buildGraph(wf, { requireRegisteredQueues: false });
}

describe('revision planning', () => {
  it('closure mode resets the target plus every transitive dependent', () => {
    const graph = graphOf(workflow());
    const plan = resolveRevisionPlan(graph.workflow, graph, directive, 0, 'closure');
    expect(plan.resetStages).toEqual(['b', 'd']);
    expect(plan.nextRevision).toBe(1);
  });

  it('keeps upstream and unrelated lanes out of the reset set', () => {
    const graph = graphOf(workflow());
    const plan = resolveRevisionPlan(graph.workflow, graph, directive, 0, 'closure');
    expect(plan.resetStages).not.toContain('a');
    expect(plan.resetStages).not.toContain('c');
  });

  it('table mode resets exactly the directive targets', () => {
    const graph = graphOf(workflow());
    const plan = resolveRevisionPlan(graph.workflow, graph, directive, 2, 'table');
    expect(plan.resetStages).toEqual(['b']);
    expect(plan.nextRevision).toBe(3);
  });

  it('widens the reset set with the workflow revisionTargets table', () => {
    const wf = workflow({ revisionTargets: { b: ['b', 'c'] } });
    const graph = graphOf(wf);
    const plan = resolveRevisionPlan(wf, graph, directive, 0, 'table');
    expect(plan.resetStages).toEqual(['b', 'c']);
  });

  it('rejects directives that target unknown stages', () => {
    const graph = graphOf(workflow());
    expect(() => resolveRevisionPlan(graph.workflow, graph, { targetStages: ['ghost'], reason: 'r', requiredChanges: ['c'] }, 0, 'closure')).toThrow(
      /unknown stage ghost/,
    );
  });

  it('rejects revisionTargets entries that reference unknown stages', () => {
    // the graph is built from a clean workflow; the bad table is only consulted
    // by the planner, which must reject it
    const wf = workflow({ revisionTargets: { b: ['ghost'] } });
    const graph = graphOf(workflow());
    expect(() => resolveRevisionPlan(wf, graph, directive, 0, 'table')).toThrow(/unknown stage ghost/);
  });
});
