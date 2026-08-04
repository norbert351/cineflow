import { CineflowError, ErrorCode } from '@cineflow/shared';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveConfigDir } from './channel-config.js';

/**
 * Workflow definition. A workflow is a DAG of stages with explicit
 * dependencies and a revision routing table. See docs/08-queue-architecture.md
 * section 4.
 */
export const workflowSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    name: z.string().min(1),
    contentTypes: z.array(z.string().min(1)).min(1),
    stages: z
      .array(
        z
          .object({
            stage: z.string().min(1),
            dependsOn: z.array(z.string()).default([]),
          })
          .strict(),
      )
      .min(1),
    revisionTargets: z.record(z.string(), z.array(z.string())).default({}),
    maxRevisions: z.number().int().nonnegative().default(3),
  })
  .strict();

export type WorkflowDefinition = z.infer<typeof workflowSchema>;

/**
 * Validate the DAG: unique stage names, no unknown dependencies, no
 * self-dependency, no cycles, and revision targets that resolve to stages.
 */
export function validateWorkflowDag(workflow: WorkflowDefinition): void {
  const names = new Set(workflow.stages.map((s) => s.stage));
  if (names.size !== workflow.stages.length) {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `workflow ${workflow.name} has duplicate stage names`);
  }
  for (const s of workflow.stages) {
    if (s.dependsOn.includes(s.stage)) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `stage ${s.stage} depends on itself`);
    }
    for (const dep of s.dependsOn) {
      if (!names.has(dep)) {
        throw new CineflowError(ErrorCode.CONFIG_INVALID, `stage ${s.stage} depends on unknown stage ${dep}`);
      }
    }
  }
  for (const [from, targets] of Object.entries(workflow.revisionTargets)) {
    if (!names.has(from)) {
      throw new CineflowError(ErrorCode.CONFIG_INVALID, `revisionTargets references unknown stage ${from}`);
    }
    for (const t of targets) {
      if (!names.has(t)) {
        throw new CineflowError(ErrorCode.CONFIG_INVALID, `revisionTargets for ${from} references unknown stage ${t}`);
      }
    }
  }

  // Kahn's algorithm for cycle detection.
  const indegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const s of workflow.stages) {
    indegree.set(s.stage, 0);
    adjacency.set(s.stage, []);
  }
  for (const s of workflow.stages) {
    for (const dep of s.dependsOn) {
      indegree.set(s.stage, (indegree.get(s.stage) ?? 0) + 1);
      adjacency.get(dep)?.push(s.stage);
    }
  }
  const queue = [...indegree.entries()].filter(([, d]) => d === 0).map(([name]) => name);
  let visited = 0;
  while (queue.length > 0) {
    const node = queue.shift() as string;
    visited += 1;
    for (const next of adjacency.get(node) ?? []) {
      const nextDegree = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) queue.push(next);
    }
  }
  if (visited !== names.size) {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `workflow ${workflow.name} contains a cycle`);
  }
}

/** Load a workflow definition from configs/workflows/<name>.json. */
export function loadWorkflow(name: string, dir?: string): WorkflowDefinition {
  const base = resolveConfigDir(dir);
  const file = join(base, 'workflows', `${name}.json`);
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `workflow not found: ${name}`, { file });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `workflow is not valid JSON: ${name}`, { file });
  }
  const result = workflowSchema.safeParse(parsed);
  if (!result.success) {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `workflow schema invalid: ${name}`, {
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  validateWorkflowDag(result.data);
  return result.data;
}
