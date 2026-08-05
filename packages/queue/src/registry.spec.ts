import { describe, expect, it } from 'vitest';
import {
  QUEUE_DEFINITIONS,
  QueueKind,
  queueDefinitionSchema,
} from './queue-definition.js';
import { QUEUE_NAMES } from './queue-names.js';
import { QUEUE_REGISTRY, QueueRegistry } from './registry.js';

const STAGE_QUEUE_COUNT = QUEUE_NAMES.length - 4;

describe('queue registry', () => {
  it('registers every canonical queue name exactly once', () => {
    expect(QUEUE_REGISTRY.list()).toHaveLength(QUEUE_NAMES.length);
    expect(QUEUE_REGISTRY.listNames().length).toBe(new Set(QUEUE_REGISTRY.listNames()).size);
    for (const name of QUEUE_NAMES) {
      expect(QUEUE_REGISTRY.has(name)).toBe(true);
    }
  });

  it('exposes the full metadata surface on every queue', () => {
    for (const def of QUEUE_REGISTRY.list()) {
      expect(def.name).toBeTruthy();
      expect(def.inputContract).toBeTruthy();
      expect(def.outputContract).toBeTruthy();
      expect(def.retry.maxAttempts).toBeGreaterThan(0);
      expect(def.concurrency).toBeGreaterThan(0);
      expect(def.timeoutSeconds).toBeGreaterThan(0);
      expect(def.priority).toBeGreaterThanOrEqual(0);
      expect(def.worker).toBeTruthy();
      expect(def.version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('stage queues use the documented retry split: 3 agents, 5 executors', () => {
    const stageDefs = QUEUE_DEFINITIONS.filter((d) => d.kind === QueueKind.STAGE);
    expect(stageDefs).toHaveLength(STAGE_QUEUE_COUNT);
    const agentLike = stageDefs.filter((d) => d.retry.maxAttempts === 3);
    const executorLike = stageDefs.filter((d) => d.retry.maxAttempts === 5);
    expect(agentLike.length + executorLike.length).toBe(stageDefs.length);
    expect(agentLike.map((d) => d.name)).toContain('q.research');
    expect(executorLike.map((d) => d.name)).toContain('q.render');
    expect(executorLike.map((d) => d.name)).toContain('q.export');
  });

  it('render and export run on render-workers with low concurrency', () => {
    const render = QUEUE_REGISTRY.assert('q.render');
    const exportQ = QUEUE_REGISTRY.assert('q.export');
    expect(render.worker).toBe('render-workers');
    expect(exportQ.worker).toBe('render-workers');
    expect(render.concurrency).toBe(2);
    expect(render.timeoutSeconds).toBe(3600);
  });

  it('rejects duplicate queue names', () => {
    const dup = { ...QUEUE_REGISTRY.assert('q.research') };
    const registry = new QueueRegistry(QUEUE_DEFINITIONS);
    expect(() => registry.register(dup)).toThrow(/duplicate queue name/);
  });

  it('rejects unknown contracts in definitions', () => {
    const registry = new QueueRegistry(QUEUE_DEFINITIONS);
    expect(() =>
      registry.register(
        queueDefinitionSchema.parse({
          name: 'q.custom',
          version: '1.0.0',
          kind: QueueKind.STAGE,
          description: 'custom',
          inputContract: 'ghost.v1',
          outputContract: 'ghost-out.v1',
          retry: { maxAttempts: 3, backoff: 'exponential', baseDelayMs: 2000, jitter: true, repairRetry: false },
          concurrency: 1,
          timeoutSeconds: 60,
          priority: 0,
          worker: 'agent-workers',
        }),
      ),
    ).toThrow(/unknown input contract ghost.v1/);
  });

  it('rejects queue names that break the q.<name> convention', () => {
    const registry = new QueueRegistry(QUEUE_DEFINITIONS);
    expect(() =>
      registry.register(
        queueDefinitionSchema.parse({
          name: 'nope',
          version: '1.0.0',
          kind: QueueKind.STAGE,
          description: 'custom',
          inputContract: 'research-output.v1',
          outputContract: 'script-output.v1',
          retry: { maxAttempts: 3, backoff: 'exponential', baseDelayMs: 2000, jitter: true, repairRetry: false },
          concurrency: 1,
          timeoutSeconds: 60,
          priority: 0,
          worker: 'agent-workers',
        }),
      ),
    ).toThrow(/q\.<name>/);
  });

  it('resolves stage queues by stage name', () => {
    expect(QUEUE_REGISTRY.forStage('visual-planning')?.name).toBe('q.visual-planning');
    expect(QUEUE_REGISTRY.forStage('nope')).toBeUndefined();
  });

  it('assert throws a typed error for unknown queues', () => {
    expect(() => QUEUE_REGISTRY.assert('q.missing')).toThrow();
  });
});
