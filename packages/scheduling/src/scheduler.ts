import type { PublishingPackage } from '@cineflow/shared';

/**
 * Timezone-aware scheduling (Phase 13). The scheduler never assumes a local
 * timezone: every timestamp is ISO-8601 WITH an explicit offset or Z. Naive
 * timestamps are rejected. Scheduling decisions are pure functions of the
 * requested time and the channel policy.
 */

export interface ScheduleDecision {
  mode: 'immediate' | 'scheduled';
  /** ISO-8601 with offset, or undefined for draft/private uploads. */
  publishTime?: string;
  visibility: PublishingPackage['visibility'];
  state: PublishingPackage['state'];
}

export function isTimezoneAware(timestamp: string): boolean {
  return /Z$|[+-]\d{2}:\d{2}$/i.test(timestamp);
}

export function assertTimezoneAware(timestamp: string, field: string): void {
  if (!isTimezoneAware(timestamp)) {
    throw new Error(`${field} must be timezone-aware (ISO-8601 with offset), got naive timestamp: ${timestamp}`);
  }
}

export function toUtcIso(timestamp: string): string {
  assertTimezoneAware(timestamp, 'timestamp');
  return new Date(timestamp).toISOString();
}

export interface ScheduleInput {
  /** 'immediate' publishes now, 'scheduled' uses the requested time. */
  mode: 'immediate' | 'scheduled';
  /** Explicit timezone-aware time, required when mode is 'scheduled'. */
  requestedTime?: string;
  /** Channel policy gate: scheduling must be allowed by the policy. */
  allowScheduling: boolean;
  visibility?: PublishingPackage['visibility'];
  now?: Date;
}

export function resolveSchedule(input: ScheduleInput): ScheduleDecision {
  const now = input.now ?? new Date();
  const visibility = input.visibility ?? 'unlisted';

  if (input.mode === 'scheduled') {
    if (!input.allowScheduling) {
      throw new Error('scheduling is not allowed by the channel publishing policy');
    }
    if (!input.requestedTime) {
      throw new Error('scheduled mode requires an explicit requestedTime');
    }
    assertTimezoneAware(input.requestedTime, 'requestedTime');
    const requested = new Date(input.requestedTime);
    if (requested.getTime() <= now.getTime() + 60_000) {
      throw new Error('scheduled publish time must be in the future (at least 1 minute from now)');
    }
    return { mode: 'scheduled', publishTime: input.requestedTime, visibility, state: 'SCHEDULED' };
  }

  if (visibility === 'private' || visibility === 'unlisted') {
    return { mode: 'immediate', visibility, state: 'PUBLISHED' };
  }
  return { mode: 'immediate', visibility, state: 'QUEUED' };
}

/** Map a requested state onto the publication state machine. */
export function stateForPublishTime(publishTime: string | undefined, visibility: PublishingPackage['visibility']): PublishingPackage['state'] {
  if (publishTime) return 'SCHEDULED';
  if (visibility === 'private' || visibility === 'unlisted') return 'PUBLISHED';
  return 'QUEUED';
}
