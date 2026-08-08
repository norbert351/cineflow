import { describe, expect, it } from 'vitest';
import { assertTimezoneAware, isTimezoneAware, resolveSchedule, toUtcIso } from './scheduler.js';

describe('scheduling', () => {
  it('rejects naive timestamps', () => {
    expect(isTimezoneAware('2026-08-10T09:00:00')).toBe(false);
    expect(isTimezoneAware('2026-08-10T09:00:00Z')).toBe(true);
    expect(isTimezoneAware('2026-08-10T09:00:00+02:00')).toBe(true);
    expect(() => assertTimezoneAware('2026-08-10T09:00:00', 't')).toThrow(/timezone-aware/);
    expect(toUtcIso('2026-08-10T09:00:00+02:00')).toBe('2026-08-10T07:00:00.000Z');
  });

  it('resolves immediate publishing', () => {
    const decision = resolveSchedule({ mode: 'immediate', allowScheduling: false, visibility: 'public', now: new Date('2026-08-10T00:00:00Z') });
    expect(decision.state).toBe('QUEUED');
    expect(decision.visibility).toBe('public');
  });

  it('treats private and unlisted as immediately published', () => {
    const privateDecision = resolveSchedule({ mode: 'immediate', allowScheduling: false, visibility: 'private', now: new Date('2026-08-10T00:00:00Z') });
    expect(privateDecision.state).toBe('PUBLISHED');
    const unlisted = resolveSchedule({ mode: 'immediate', allowScheduling: false, visibility: 'unlisted', now: new Date('2026-08-10T00:00:00Z') });
    expect(unlisted.state).toBe('PUBLISHED');
  });

  it('schedules only when allowed and timezone-aware', () => {
    expect(() => resolveSchedule({ mode: 'scheduled', requestedTime: '2026-08-11T09:00:00+02:00', allowScheduling: false })).toThrow(/not allowed/);
    expect(() => resolveSchedule({ mode: 'scheduled', requestedTime: '2026-08-11T09:00:00', allowScheduling: true })).toThrow(/timezone-aware/);
    const scheduled = resolveSchedule({ mode: 'scheduled', requestedTime: '2026-08-11T09:00:00+02:00', allowScheduling: true, now: new Date('2026-08-10T00:00:00Z') });
    expect(scheduled.state).toBe('SCHEDULED');
    expect(scheduled.publishTime).toBe('2026-08-11T09:00:00+02:00');
  });

  it('rejects a scheduled time in the past', () => {
    expect(() => resolveSchedule({ mode: 'scheduled', requestedTime: '2026-08-09T09:00:00+02:00', allowScheduling: true, now: new Date('2026-08-10T00:00:00Z') })).toThrow(/future/);
  });
});
