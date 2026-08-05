/**
 * Revision loop. A quality verdict with verdict=revise carries a
 * revisionDirective naming the target stages. The orchestrator computes the
 * reset set: the directive targets, widened by the workflow's revisionTargets
 * table when present, then closed over the DAG so no stage ever consumes
 * stale input. Upstream stages and unrelated parallel lanes keep their
 * outputs, which is how the engine avoids rerunning unaffected work.
 */

import type { WorkflowDefinition } from '@cineflow/config';
import type { RevisionDirective } from '@cineflow/shared';
import { OrchestrationError, OrchestrationErrorCode } from './errors.js';
import type { ExecutionGraph } from './graph.js';

export interface RevisionPlan {
  /** Stages named by the directive plus revisionTargets widening. */
  targetStages: string[];
  /** Full reset set, targets plus cascade, in topological order. */
  resetStages: string[];
  nextRevision: number;
}

/**
 * Compute which stages re-run for a revise verdict.
 *
 * mode 'closure' (default): reset the targets plus every transitive dependent,
 * so inputs can never go stale. mode 'table': reset exactly the directive
 * targets plus the workflow's revisionTargets entries, trusting the workflow
 * author's declared blast radius.
 */
export function resolveRevisionPlan(
  workflow: WorkflowDefinition,
  graph: ExecutionGraph,
  directive: RevisionDirective,
  currentRevision: number,
  mode: 'closure' | 'table' = 'closure',
): RevisionPlan {
  const targets = [...directive.targetStages];
  for (const target of targets) {
    if (!graph.hasStage(target)) {
      throw new OrchestrationError(
        OrchestrationErrorCode.INVALID_REVISION_DIRECTIVE,
        `revision directive targets unknown stage ${target}`,
      );
    }
  }

  const seeds = new Set<string>(targets);
  for (const target of targets) {
    const widened = workflow.revisionTargets[target];
    if (widened) {
      for (const stage of widened) {
        if (!graph.hasStage(stage)) {
          throw new OrchestrationError(
            OrchestrationErrorCode.INVALID_REVISION_DIRECTIVE,
            `revisionTargets for ${target} references unknown stage ${stage}`,
          );
        }
        seeds.add(stage);
      }
    }
  }

  const reset = new Set<string>(seeds);
  if (mode === 'closure') {
    for (const seed of seeds) {
      for (const dependent of graph.transitiveDependents(seed)) {
        reset.add(dependent);
      }
    }
  }

  const ordered = graph.order.filter((stage) => reset.has(stage));
  return {
    targetStages: targets,
    resetStages: ordered,
    nextRevision: currentRevision + 1,
  };
}
