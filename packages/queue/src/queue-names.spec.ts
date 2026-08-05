import { PIPELINE_STAGES } from '@cineflow/shared';
import { describe, expect, it } from 'vitest';
import {
  INFRA_QUEUE_SUFFIXES,
  QUEUE_NAMES,
  isInfraQueue,
  isQueueName,
  isStageQueue,
  queueForStage,
  stageForQueue,
} from './queue-names.js';

describe('queue names', () => {
  it('derives every stage queue from the canonical pipeline stages', () => {
    expect(QUEUE_NAMES.filter((n) => n.startsWith('q.') && !isInfraQueue(n))).toEqual(
      PIPELINE_STAGES.map((s) => `q.${s}`),
    );
  });

  it('never contains a duplicate name', () => {
    expect(new Set(QUEUE_NAMES).size).toBe(QUEUE_NAMES.length);
  });

  it('includes the four infrastructure queues once', () => {
    for (const suffix of INFRA_QUEUE_SUFFIXES) {
      expect(QUEUE_NAMES.filter((n) => n === `q.${suffix}`)).toHaveLength(1);
    }
    expect(QUEUE_NAMES).toContain('q.dlq');
    expect(QUEUE_NAMES).toContain('q.webhooks');
    expect(QUEUE_NAMES).toContain('q.asset-prep');
    expect(QUEUE_NAMES).toContain('q.media-cache');
  });

  it('maps stage to queue and back', () => {
    expect(queueForStage('visual-planning')).toBe('q.visual-planning');
    expect(stageForQueue('q.visual-planning')).toBe('visual-planning');
    expect(stageForQueue('q.dlq')).toBeUndefined();
  });

  it('classifies stage and infra queues', () => {
    expect(isStageQueue('q.research')).toBe(true);
    expect(isStageQueue('q.dlq')).toBe(false);
    expect(isInfraQueue('q.dlq')).toBe(true);
    expect(isInfraQueue('q.research')).toBe(false);
  });

  it('guards unknown names', () => {
    expect(isQueueName('q.nope')).toBe(false);
    expect(isQueueName('q.research')).toBe(true);
  });
});
