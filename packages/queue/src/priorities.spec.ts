import { describe, expect, it } from 'vitest';
import {
  INTERACTIVE_RENDER_PRIORITY,
  TIER_PRIORITY,
  isPriorityTier,
  priorityForTier,
} from './priorities.js';

describe('priorities', () => {
  it('maps plan tiers to bullmq priorities, higher tier runs first', () => {
    expect(TIER_PRIORITY.free).toBeGreaterThan(TIER_PRIORITY.pro);
    expect(TIER_PRIORITY.pro).toBeGreaterThan(TIER_PRIORITY.scale);
    expect(TIER_PRIORITY.scale).toBeGreaterThan(TIER_PRIORITY.enterprise);
    expect(priorityForTier('free')).toBe(100);
    expect(priorityForTier('enterprise')).toBe(0);
  });

  it('interactive renders run at the front', () => {
    expect(INTERACTIVE_RENDER_PRIORITY).toBe(1);
    expect(INTERACTIVE_RENDER_PRIORITY).toBeLessThan(TIER_PRIORITY.pro);
  });

  it('validates tier names', () => {
    expect(isPriorityTier('pro')).toBe(true);
    expect(isPriorityTier('vip')).toBe(false);
  });
});
