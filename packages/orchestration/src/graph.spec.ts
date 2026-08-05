import { describe, expect, it } from 'vitest';
import { OrchestrationError } from './errors.js';
import { buildGraph, GraphIssueCode } from './graph.js';
import type { WorkflowDefinition } from '@cineflow/config';

function wf(stages: Array<{ stage: string; dependsOn: string[] }>, extra?: Partial<WorkflowDefinition>): WorkflowDefinition {
  return {
    schemaVersion: '1.0.0',
    name: `graph-${Math.random().toString(36).slice(2)}`,
    contentTypes: ['test'],
    stages,
    revisionTargets: {},
    maxRevisions: 3,
    ...extra,
  };
}

describe('workflow graph', () => {
  it('builds a topological order for a linear workflow', () => {
    const graph = buildGraph(wf([{ stage: 'a', dependsOn: [] }, { stage: 'b', dependsOn: ['a'] }, { stage: 'c', dependsOn: ['b'] }]), { requireRegisteredQueues: false });
    expect(graph.order).toEqual(['a', 'b', 'c']);
  });

  it('orders parallel lanes before their merge point', () => {
    const graph = buildGraph(wf([
      { stage: 'a', dependsOn: [] },
      { stage: 'b', dependsOn: ['a'] },
      { stage: 'c', dependsOn: ['a'] },
      { stage: 'd', dependsOn: ['b', 'c'] },
    ]), { requireRegisteredQueues: false });
    expect(graph.order.indexOf('b')).toBeLessThan(graph.order.indexOf('d'));
    expect(graph.order.indexOf('c')).toBeLessThan(graph.order.indexOf('d'));
    expect(graph.order.indexOf('a')).toBeLessThan(graph.order.indexOf('b'));
  });

  it('detects cycles with structured diagnostics', () => {
    try {
      buildGraph(wf([
        { stage: 'a', dependsOn: ['b'] },
        { stage: 'b', dependsOn: ['a'] },
      ]));
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as OrchestrationError).code).toBe('GRAPH_INVALID');
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.CYCLE_DETECTED)).toBe(true);
    }
  });

  it('detects duplicate stages', () => {
    try {
      buildGraph(wf([
        { stage: 'a', dependsOn: [] },
        { stage: 'a', dependsOn: [] },
      ]));
      expect.unreachable('should have thrown');
    } catch (err) {
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.DUPLICATE_STAGE)).toBe(true);
    }
  });

  it('detects broken dependencies on unknown stages', () => {
    try {
      buildGraph(wf([{ stage: 'a', dependsOn: ['ghost'] }]));
      expect.unreachable('should have thrown');
    } catch (err) {
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.BROKEN_DEPENDENCY)).toBe(true);
    }
  });

  it('detects self-dependencies', () => {
    try {
      buildGraph(wf([{ stage: 'a', dependsOn: ['a'] }]));
      expect.unreachable('should have thrown');
    } catch (err) {
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.BROKEN_DEPENDENCY)).toBe(true);
    }
  });

  it('detects revision targets that reference missing stages', () => {
    try {
      buildGraph(
        wf([{ stage: 'a', dependsOn: [] }], {
          revisionTargets: { a: ['ghost'] },
        }),
      );
      expect.unreachable('should have thrown');
    } catch (err) {
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.MISSING_STAGE)).toBe(true);
    }
  });

  it('detects unknown queues for unregistered stages', () => {
    try {
      buildGraph(wf([{ stage: 'no-queue-here', dependsOn: [] }]));
      expect.unreachable('should have thrown');
    } catch (err) {
      const diagnostics = (err as OrchestrationError & { diagnostics?: { issues: Array<{ code: string }> } }).diagnostics;
      expect(diagnostics?.issues.some((i) => i.code === GraphIssueCode.UNKNOWN_QUEUE)).toBe(true);
    }
  });

  it('accepts workflows whose stages have registered queues', () => {
    const graph = buildGraph(wf([{ stage: 'research', dependsOn: [] }, { stage: 'script', dependsOn: ['research'] }]));
    expect(graph.order).toEqual(['research', 'script']);
  });

  it('resolves transitive dependents for cascade planning', () => {
    const graph = buildGraph(wf([
      { stage: 'a', dependsOn: [] },
      { stage: 'b', dependsOn: ['a'] },
      { stage: 'c', dependsOn: ['b'] },
      { stage: 'x', dependsOn: ['a'] },
    ]), { requireRegisteredQueues: false });
    expect(graph.transitiveDependents('a').sort()).toEqual(['b', 'c', 'x']);
    expect(graph.transitiveDependents('b')).toEqual(['c']);
    expect(graph.transitiveDependents('x')).toEqual([]);
  });

  it('supports workflows without registered queues in opt-out mode', () => {
    const graph = buildGraph(
      wf([{ stage: 'custom-1', dependsOn: [] }]),
      { requireRegisteredQueues: false },
    );
    expect(graph.order).toEqual(['custom-1']);
  });
});
