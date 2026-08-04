import { CineflowError } from '@cineflow/shared';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadWorkflow, validateWorkflowDag, workflowSchema } from './workflow.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const configRoot = resolve(repoRoot, 'configs');

describe('workflow loader', () => {
  it('loads and validates the committed longform workflow', () => {
    const wf = loadWorkflow('longform.v1', configRoot);
    expect(wf.stages).toHaveLength(16);
    expect(wf.maxRevisions).toBe(3);
    expect(wf.revisionTargets['visual-planning']).toEqual([
      'visual-planning',
      'asset-collection',
      'timeline-planning',
    ]);
  });

  it('rejects an unknown workflow name', () => {
    try {
      loadWorkflow('nope.v1', configRoot);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as CineflowError).code).toBe('CONFIG_INVALID');
    }
  });

  it('detects a cycle in the DAG', () => {
    const cyclic = workflowSchema.parse({
      schemaVersion: '1.0.0',
      name: 'cyclic',
      contentTypes: ['x'],
      stages: [
        { stage: 'a', dependsOn: ['b'] },
        { stage: 'b', dependsOn: ['a'] },
      ],
    });
    expect(() => validateWorkflowDag(cyclic)).toThrow(/cycle/);
  });

  it('rejects a dependency on an unknown stage', () => {
    const bad = workflowSchema.parse({
      schemaVersion: '1.0.0',
      name: 'bad',
      contentTypes: ['x'],
      stages: [{ stage: 'a', dependsOn: ['ghost'] }],
    });
    expect(() => validateWorkflowDag(bad)).toThrow(/unknown stage ghost/);
  });

  it('rejects duplicate stage names', () => {
    const dup = workflowSchema.parse({
      schemaVersion: '1.0.0',
      name: 'dup',
      contentTypes: ['x'],
      stages: [
        { stage: 'a', dependsOn: [] },
        { stage: 'a', dependsOn: [] },
      ],
    });
    expect(() => validateWorkflowDag(dup)).toThrow(/duplicate/);
  });

  it('accepts a valid two-stage linear DAG', () => {
    const linear = workflowSchema.parse({
      schemaVersion: '1.0.0',
      name: 'linear',
      contentTypes: ['x'],
      stages: [
        { stage: 'a', dependsOn: [] },
        { stage: 'b', dependsOn: ['a'] },
      ],
    });
    expect(() => validateWorkflowDag(linear)).not.toThrow();
  });
});
