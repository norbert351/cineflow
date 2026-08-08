import type { AudienceRetentionEvent, PerformanceSnapshot, RetentionAnalysis } from '@cineflow/shared';
import { audienceRetentionEventSchema, retentionAnalysisSchema } from '@cineflow/shared';

/**
 * Retention analysis (Phase 14). Reads the ACTUAL audience retention curve
 * and describes what happened: drops, stable sections, spikes, rewatches,
 * abrupt exits and ending behavior. Events map to chapters, scenes, narration
 * beats, visual regions and edit regions WHEN the plans are provided. The
 * analysis never claims WHY viewers left: that requires further evidence.
 */

export interface RetentionMapping {
  chapters?: Array<{ id: string; title: string; startMs: number; endMs: number }>;
  scenes?: Array<{ id: string; label: string; startMs: number; endMs: number }>;
  narrationBeats?: Array<{ id: string; label: string; startMs: number; endMs: number }>;
  visualRegions?: Array<{ id: string; label: string; startMs: number; endMs: number }>;
  editRegions?: Array<{ id: string; label: string; startMs: number; endMs: number }>;
}

export interface RetentionAnalysisOptions {
  /** Drop (in percentage points) that counts as an opening drop. */
  openingDropThreshold?: number;
  /** Drop in one segment that counts as an abrupt exit. */
  abruptExitThreshold?: number;
  /** Rise that counts as a rewatch signal. */
  rewatchThreshold?: number;
}

const DEFAULT_OPTIONS: Required<RetentionAnalysisOptions> = {
  openingDropThreshold: 10,
  abruptExitThreshold: 15,
  rewatchThreshold: 8,
};

export function analyzeRetention(snapshot: PerformanceSnapshot, mapping: RetentionMapping = {}, options: RetentionAnalysisOptions = {}): RetentionAnalysis {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const curve = [...snapshot.retentionCurve].sort((a, b) => a.timeMs - b.timeMs);
  const events: AudienceRetentionEvent[] = [];
  if (curve.length === 0) {
    return retentionAnalysisSchema.parse({ schemaVersion: '1.0.0', snapshotId: snapshot.snapshotId, events: [], analyzedAt: new Date().toISOString() });
  }

  const durationMs = curve[curve.length - 1]!.timeMs;
  const start = curve[0]!.value;

  // Opening drop: first 10% of the video or first 15 seconds.
  const openingEndMs = Math.min(durationMs * 0.1, 15_000);
  const openingEnd = nearestValue(curve, openingEndMs);
  const openingDrop = start - openingEnd;
  if (openingDrop >= opts.openingDropThreshold) {
    events.push(
      event('opening-drop', 0, openingEndMs, -openingDrop, severityOf(openingDrop), 'observed', mapping, curve),
    );
  }

  // Early drop-off: 10% - 25% of the video.
  const earlyStartMs = durationMs * 0.1;
  const earlyEndMs = durationMs * 0.25;
  const earlyStart = nearestValue(curve, earlyStartMs);
  const earlyEnd = nearestValue(curve, earlyEndMs);
  const earlyDrop = earlyStart - earlyEnd;
  if (earlyDrop >= opts.openingDropThreshold) {
    events.push(event('early-drop-off', earlyStartMs, earlyEndMs, -earlyDrop, severityOf(earlyDrop), 'observed', mapping, curve));
  }

  // Segment scan for stable, spikes, rewatches and abrupt exits.
  for (let i = 1; i < curve.length; i += 1) {
    const previous = curve[i - 1]!;
    const current = curve[i]!;
    const delta = previous.value - current.value;
    const segmentMs = current.timeMs - previous.timeMs;
    if (delta <= -opts.rewatchThreshold) {
      events.push(event('rewatch', previous.timeMs, current.timeMs, delta, severityOf(Math.abs(delta)), 'observed', mapping, curve));
    } else if (delta >= opts.abruptExitThreshold) {
      events.push(event('abrupt-exit', previous.timeMs, current.timeMs, -delta, severityOf(delta), 'observed', mapping, curve));
    } else if (Math.abs(delta) <= 3 && segmentMs >= durationMs * 0.05 && previous.value >= 50) {
      events.push(event('stable-section', previous.timeMs, current.timeMs, delta, 'low', 'observed', mapping, curve));
    } else if (delta > 0 && delta < opts.rewatchThreshold) {
      events.push(event('spike', previous.timeMs, current.timeMs, delta, 'low', 'observed', mapping, curve));
    }
  }

  // Strong sections: segments that hold above the curve's own midpoint.
  const midpoint = (start + curve[curve.length - 1]!.value) / 2;
  for (let i = 1; i < curve.length; i += 1) {
    const previous = curve[i - 1]!;
    const current = curve[i]!;
    if (previous.value >= midpoint && current.value >= midpoint) {
      events.push(event('strong-section', previous.timeMs, current.timeMs, 0, 'low', 'inferred', mapping, curve));
    }
  }

  // Ending behavior: last 10% of the video.
  const endingStartMs = durationMs * 0.9;
  const endingStart = nearestValue(curve, endingStartMs);
  const endingEnd = curve[curve.length - 1]!.value;
  const endingDelta = endingStart - endingEnd;
  events.push(event('ending-behavior', endingStartMs, durationMs, -endingDelta, severityOf(Math.abs(endingDelta)), 'observed', mapping, curve));

  // De-duplicate adjacent events of the same type (stable/strong spam).
  const deduped = dedupeEvents(events);

  return retentionAnalysisSchema.parse({
    schemaVersion: '1.0.0',
    snapshotId: snapshot.snapshotId,
    events: deduped,
    analyzedAt: new Date().toISOString(),
  });
}

function event(
  type: AudienceRetentionEvent['type'],
  startMs: number,
  endMs: number,
  delta: number,
  severity: AudienceRetentionEvent['severity'],
  evidence: AudienceRetentionEvent['evidence'],
  mapping: RetentionMapping,
  _curve: Array<{ timeMs: number; value: number }>,
): AudienceRetentionEvent {
  const mappedTo = mapEvent(startMs, endMs, mapping);
  return audienceRetentionEventSchema.parse({
    type, startMs: Math.round(startMs), endMs: Math.round(endMs), delta: Math.round(delta * 100) / 100,
    severity, evidence, mappedTo,
  });
}

function mapEvent(startMs: number, endMs: number, mapping: RetentionMapping): AudienceRetentionEvent['mappedTo'] {
  const results: AudienceRetentionEvent['mappedTo'] = [];
  const groups: Array<{ kind: AudienceRetentionEvent['mappedTo'][number]['kind']; items: Array<{ id: string; label: string; startMs: number; endMs: number }> }> = [
    { kind: 'chapter', items: (mapping.chapters ?? []).map((chapter) => ({ id: chapter.id, label: chapter.title, startMs: chapter.startMs, endMs: chapter.endMs })) },
    { kind: 'scene', items: mapping.scenes ?? [] },
    { kind: 'narration-beat', items: mapping.narrationBeats ?? [] },
    { kind: 'visual-region', items: mapping.visualRegions ?? [] },
    { kind: 'edit-region', items: mapping.editRegions ?? [] },
  ];
  for (const group of groups) {
    for (const item of group.items) {
      if (item.endMs >= startMs && item.startMs <= endMs) {
        results.push({ kind: group.kind, ref: item.id, label: item.label });
      }
    }
  }
  return results.slice(0, 5);
}

function nearestValue(curve: Array<{ timeMs: number; value: number }>, timeMs: number): number {
  let best = curve[0]!;
  for (const point of curve) {
    if (Math.abs(point.timeMs - timeMs) < Math.abs(best.timeMs - timeMs)) {
      best = point;
    }
  }
  return best.value;
}

function severityOf(drop: number): AudienceRetentionEvent['severity'] {
  if (drop >= 25) return 'high';
  if (drop >= 15) return 'medium';
  return 'low';
}

function dedupeEvents(events: AudienceRetentionEvent[]): AudienceRetentionEvent[] {
  const result: AudienceRetentionEvent[] = [];
  for (const event of events) {
    const last = result[result.length - 1];
    if (last && last.type === event.type && event.startMs - last.endMs < 2000) {
      result[result.length - 1] = { ...last, endMs: event.endMs, delta: last.delta + event.delta };
    } else {
      result.push(event);
    }
  }
  return result;
}
