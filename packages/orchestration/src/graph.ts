/**
 * Workflow graph. Every workflow definition becomes a Directed Acyclic Graph
 * that is validated before execution: no cycles, no duplicate stages, no
 * broken dependencies, no unknown contracts, no unknown queues. Validation
 * failures stop execution and return structured diagnostics.
 */

import type { WorkflowDefinition } from '@cineflow/config';
import { declareContract, isKnownContract, QUEUE_REGISTRY, STAGE_OUTPUT_CONTRACTS, STAGE_INPUT_CONTRACTS } from '@cineflow/queue';
import { isPipelineStage } from '@cineflow/shared';
import { OrchestrationError, OrchestrationErrorCode } from './errors.js';

export const GraphIssueCode = {
  CYCLE_DETECTED: 'CYCLE_DETECTED',
  DUPLICATE_STAGE: 'DUPLICATE_STAGE',
  MISSING_STAGE: 'MISSING_STAGE',
  BROKEN_DEPENDENCY: 'BROKEN_DEPENDENCY',
  UNKNOWN_CONTRACT: 'UNKNOWN_CONTRACT',
  UNKNOWN_QUEUE: 'UNKNOWN_QUEUE',
} as const;

export type GraphIssueCode = (typeof GraphIssueCode)[keyof typeof GraphIssueCode];

export interface GraphIssue {
  code: GraphIssueCode;
  stage?: string;
  message: string;
}

export interface GraphDiagnostics {
  valid: boolean;
  issues: GraphIssue[];
}

export interface GraphNode {
  stage: string;
  dependsOn: string[];
  dependents: string[];
}

export class ExecutionGraph {
  readonly workflow: WorkflowDefinition;
  readonly nodes: Map<string, GraphNode>;
  /** Topological order of stages, upstream first. */
  readonly order: string[];

  constructor(workflow: WorkflowDefinition, nodes: Map<string, GraphNode>, order: string[]) {
    this.workflow = workflow;
    this.nodes = nodes;
    this.order = order;
  }

  node(stage: string): GraphNode | undefined {
    return this.nodes.get(stage);
  }

  dependentsOf(stage: string): string[] {
    return this.nodes.get(stage)?.dependents ?? [];
  }

  /** Direct and transitive dependents of a stage, upstream excluded. */
  transitiveDependents(stage: string): string[] {
    const result: string[] = [];
    const seen = new Set<string>([stage]);
    const stack = [...this.dependentsOf(stage)];
    while (stack.length > 0) {
      const next = stack.pop() as string;
      if (seen.has(next)) continue;
      seen.add(next);
      result.push(next);
      stack.push(...this.dependentsOf(next));
    }
    return result;
  }

  hasStage(stage: string): boolean {
    return this.nodes.has(stage);
  }
}

/** Resolve the output contract for a workflow stage, from queue definitions. */
export function outputContractForStage(stage: string): string {
  const def = QUEUE_REGISTRY.forStage(stage);
  if (def) return def.outputContract;
  if (isPipelineStage(stage)) return STAGE_OUTPUT_CONTRACTS[stage];
  throw new OrchestrationError(
    OrchestrationErrorCode.UNKNOWN_QUEUE,
    `no queue registered for stage ${stage}`,
    { stage },
  );
}

/** Resolve the input contract for a workflow stage. */
export function inputContractForStage(stage: string): string {
  const def = QUEUE_REGISTRY.forStage(stage);
  if (def) return def.inputContract;
  if (isPipelineStage(stage)) return STAGE_INPUT_CONTRACTS[stage];
  throw new OrchestrationError(
    OrchestrationErrorCode.UNKNOWN_QUEUE,
    `no queue registered for stage ${stage}`,
    { stage },
  );
}

/**
 * Build and validate the execution graph. Throws OrchestrationError with the
 * full diagnostics attached when the workflow cannot run.
 */
export function buildGraph(workflow: WorkflowDefinition, options?: { requireRegisteredQueues?: boolean }): ExecutionGraph {
  const issues: GraphIssue[] = [];
  const requireQueues = options?.requireRegisteredQueues ?? true;

  // Duplicate stages.
  const seen = new Set<string>();
  for (const s of workflow.stages) {
    if (seen.has(s.stage)) {
      issues.push({ code: GraphIssueCode.DUPLICATE_STAGE, stage: s.stage, message: `duplicate stage ${s.stage}` });
    }
    seen.add(s.stage);
  }

  // Broken dependencies and unknown stages.
  for (const s of workflow.stages) {
    for (const dep of s.dependsOn) {
      if (!seen.has(dep)) {
        issues.push({
          code: GraphIssueCode.BROKEN_DEPENDENCY,
          stage: s.stage,
          message: `stage ${s.stage} depends on unknown stage ${dep}`,
        });
      }
    }
    if (s.dependsOn.includes(s.stage)) {
      issues.push({ code: GraphIssueCode.BROKEN_DEPENDENCY, stage: s.stage, message: `stage ${s.stage} depends on itself` });
    }
  }

  // Revision targets must resolve to declared stages.
  for (const [from, targets] of Object.entries(workflow.revisionTargets)) {
    if (!seen.has(from)) {
      issues.push({ code: GraphIssueCode.MISSING_STAGE, stage: from, message: `revisionTargets references unknown stage ${from}` });
    }
    for (const t of targets) {
      if (!seen.has(t)) {
        issues.push({ code: GraphIssueCode.MISSING_STAGE, stage: t, message: `revisionTargets for ${from} references unknown stage ${t}` });
      }
    }
  }

  // Queues and contracts must exist for every stage.
  if (requireQueues) {
    for (const s of workflow.stages) {
      const def = QUEUE_REGISTRY.forStage(s.stage);
      if (!def) {
        issues.push({ code: GraphIssueCode.UNKNOWN_QUEUE, stage: s.stage, message: `no queue registered for stage ${s.stage}` });
        continue;
      }
      if (!isKnownContract(def.inputContract)) {
        issues.push({ code: GraphIssueCode.UNKNOWN_CONTRACT, stage: s.stage, message: `stage ${s.stage} input contract ${def.inputContract} is unknown` });
      }
      if (!isKnownContract(def.outputContract)) {
        issues.push({ code: GraphIssueCode.UNKNOWN_CONTRACT, stage: s.stage, message: `stage ${s.stage} output contract ${def.outputContract} is unknown` });
      }
    }
  }

  // Cycle detection via Kahn's algorithm.
  const nodes = new Map<string, GraphNode>();
  for (const s of workflow.stages) {
    nodes.set(s.stage, { stage: s.stage, dependsOn: [...s.dependsOn], dependents: [] });
  }
  for (const s of workflow.stages) {
    for (const dep of s.dependsOn) {
      nodes.get(dep)?.dependents.push(s.stage);
    }
  }

  const indegree = new Map<string, number>();
  for (const s of workflow.stages) indegree.set(s.stage, s.dependsOn.length);
  const queue = workflow.stages.filter((s) => s.dependsOn.length === 0).map((s) => s.stage);
  const order: string[] = [];
  while (queue.length > 0) {
    const stage = queue.shift() as string;
    order.push(stage);
    for (const dep of nodes.get(stage)?.dependents ?? []) {
      const next = (indegree.get(dep) ?? 1) - 1;
      indegree.set(dep, next);
      if (next === 0) queue.push(dep);
    }
  }
  if (order.length !== workflow.stages.length) {
    const cyclic = workflow.stages.filter((s) => !order.includes(s.stage)).map((s) => s.stage);
    issues.push({
      code: GraphIssueCode.CYCLE_DETECTED,
      stage: cyclic[0],
      message: `cycle detected involving stages: ${cyclic.join(', ')}`,
    });
  }

  const diagnostics: GraphDiagnostics = { valid: issues.length === 0, issues };
  if (!diagnostics.valid) {
    const error = new OrchestrationError(
      OrchestrationErrorCode.GRAPH_INVALID,
      `workflow ${workflow.name} failed graph validation with ${issues.length} issue(s)`,
    );
    (error as OrchestrationError & { diagnostics?: GraphDiagnostics }).diagnostics = diagnostics;
    throw error;
  }

  // Ensure every contract referenced by the graph is declared so registry
  // validation stays consistent for custom workflows.
  for (const s of workflow.stages) {
    const def = QUEUE_REGISTRY.forStage(s.stage);
    if (def) {
      declareContract(def.inputContract);
      declareContract(def.outputContract);
    }
  }

  return new ExecutionGraph(workflow, nodes, order);
}
