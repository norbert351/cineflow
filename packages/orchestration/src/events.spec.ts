import { describe, expect, it, vi } from 'vitest';
import { EventBus, type WorkflowEvent } from './events.js';

describe('event bus', () => {
  it('emits typed events to listeners and keeps history', () => {
    const bus = new EventBus();
    const seen: string[] = [];
    const off = bus.on((e) => seen.push(e.type));
    bus.emit({ type: 'WorkflowCreated', workflowId: 'w', productionId: 'p', workflowName: 'n', createdAt: 't' });
    bus.emit({ type: 'WorkflowStarted', workflowId: 'w', productionId: 'p', startedAt: 't' });
    off();
    bus.emit({ type: 'WorkflowCompleted', workflowId: 'w', completedAt: 't', durationMs: 1, revision: 0 });
    expect(seen).toEqual(['WorkflowCreated', 'WorkflowStarted']);
    expect(bus.history()).toHaveLength(3);
    expect(bus.ofType('WorkflowStarted')).toHaveLength(1);
  });

  it('a broken listener cannot take down the bus or other listeners', () => {
    const bus = new EventBus();
    const good = vi.fn();
    bus.on(() => {
      throw new Error('listener bug');
    });
    bus.on(good);
    bus.emit({ type: 'WorkflowCreated', workflowId: 'w', productionId: 'p', workflowName: 'n', createdAt: 't' });
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('types events as a discriminated union', () => {
    const event: WorkflowEvent = { type: 'StageFailed', workflowId: 'w', stage: 'a', attempt: 1, error: {
      code: 'STAGE_FAILED',
      message: 'x',
      workflowId: 'w',
      recoverable: true,
      suggestedAction: 'retry',
    } };
    expect(event.type).toBe('StageFailed');
  });
});
