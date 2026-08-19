import type { BoredomMetrics, EditorialBeat } from '@cineflow/shared';
import { clamp01 } from '@cineflow/edit-decisions';

/**
 * Boredom detector. Computes the ten variety metrics that separate a directed
 * edit from an automated slideshow, directly from the beats and maps of an
 * EditPlan. A video can be technically correct and still boring; these
 * measurements make the risk visible BEFORE rendering so the editor can
 * revise, and QA re-measures the artifact against the same lens afterwards.
 */

export interface BoredomDetection {
  metrics: BoredomMetrics;
  /** Evidence-backed pattern findings, each naming the beats it touches. */
  findings: Array<{ kind: string; severity: 'low' | 'medium' | 'high'; detail: string }>;
}

function variety(values: string[]): number {
  if (values.length === 0) return 1;
  const unique = new Set(values).size;
  return clamp01(unique / values.length);
}

/** log2 without relying on the Math.log2 lib (older lib targets lack it). */
function log2(value: number): number {
  return Math.log(value) / Math.LN2;
}

function entropyVariety(counts: Map<string, number>, total: number): number {
  if (total === 0) return 1;
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / total;
    entropy -= p * log2(p);
  }
  const max = log2(Math.max(1, counts.size));
  return max === 0 ? 1 : clamp01(entropy / max);
}

/** Coefficient of variation of shot durations, normalized to 0..1. */
function durationVariance(beats: EditorialBeat[]): number {
  if (beats.length < 2) return 1;
  const durations = beats.map((beat) => beat.narrationEndMs - beat.narrationStartMs);
  const mean = durations.reduce((sum, d) => sum + d, 0) / durations.length;
  if (mean === 0) return 1;
  const variance = durations.reduce((sum, d) => sum + (d - mean) ** 2, 0) / durations.length;
  return clamp01(1 - Math.sqrt(variance) / mean);
}

/** How many consecutive beats share the same value (pattern detection). */
function maxRun(values: string[]): number {
  let best = 0;
  let run = 0;
  let prev: string | undefined;
  for (const value of values) {
    if (value === prev) run += 1;
    else run = 1;
    prev = value;
    best = Math.max(best, run);
  }
  return best;
}

/**
 * Compute boredom metrics over the editorial beats. All ten metrics are 0..1
 * where 1 is healthy variety. Chapter progression is computed by comparing
 * the visual purpose sequences of successive chapters; opening strength uses
 * the first beat's retention importance and whether it differs from the
 * following beat.
 */
export function detectBoredom(beats: EditorialBeat[]): BoredomDetection {
  const findings: BoredomDetection['findings'] = [];

  if (beats.length === 0) {
    return {
      metrics: {
        visualVariety: 0, assetNovelty: 0, shotVariety: 0, shotDurationVariance: 1,
        motionVariety: 0, audioVariety: 0, transitionVariety: 1, chapterProgression: 0,
        openingStrength: 0, repetitionRate: 1,
      },
      findings: [{ kind: 'no-beats', severity: 'high', detail: 'the edit plan has no editorial beats; every narration beat must carry a shot design' }],
    };
  }

  const shotTypes = beats.map((beat) => beat.shotType);
  const assets = beats.map((beat) => beat.assetRef);
  const motions = beats.map((beat) => beat.cameraMotion);
  const musicStates = beats.map((beat) => beat.musicState);
  const transitions = beats.map((beat) => beat.transition);
  const visualPurposes = beats.map((beat) => beat.visualPurpose);
  // Asset reuse is measured per SCENE: multiple sentences inside one scene
  // legitimately share the visual. Only the same asset in DIFFERENT scenes
  // is repetition the viewer actually experiences.
  const assetByScene = new Map<string, string>();
  for (const beat of beats) {
    if (!assetByScene.has(beat.sceneId)) assetByScene.set(beat.sceneId, beat.assetRef);
  }
  const sceneAssets = [...assetByScene.values()];
  const assetCounts = new Map<string, number>();
  for (const asset of sceneAssets) assetCounts.set(asset, (assetCounts.get(asset) ?? 0) + 1);
  const repeated = [...assetCounts.values()].filter((count) => count > 1).reduce((sum, count) => sum + (count - 1), 0);

  const visualVariety = variety(shotTypes);
  const assetNovelty = clamp01(1 - repeated / Math.max(1, beats.length));
  const shotVariety = variety(visualPurposes);
  const shotDurationVariance = durationVariance(beats);
  const motionVariety = variety(motions);
  const audioVariety = entropyVariety(new Map(musicStates.map((state) => [state, musicStates.filter((s) => s === state).length])), beats.length);
  const transitionVariety = entropyVariety(new Map(transitions.map((t) => [t, transitions.filter((x) => x === t).length])), beats.length);

  // Chapter progression: the visual purposes should evolve, not repeat.
  const chapters = new Map<string, string[]>();
  for (const beat of beats) {
    const chapterId = chapterOf(beat);
    const list = chapters.get(chapterId) ?? [];
    list.push(beat.visualPurpose);
    chapters.set(chapterId, list);
  }
  const chapterSeqs = [...chapters.values()];
  let progressing = 0;
  for (let i = 1; i < chapterSeqs.length; i += 1) {
    const prev = chapterSeqs[i - 1] ?? [];
    const current = chapterSeqs[i] ?? [];
    if (prev.length > 0 && current.length > 0 && prev[prev.length - 1] !== current[0]) progressing += 1;
  }
  const chapterProgression = chapterSeqs.length <= 1 ? 1 : clamp01(progressing / (chapterSeqs.length - 1));

  // Opening strength: the first beat is the hook; it must be distinct from the
  // next beat so the video visibly changes early.
  const first = beats[0];
  const second = beats[1];
  const openingStrength =
    first && second
      ? clamp01(0.6 * first.retentionImportance + 0.4 * (first.visualPurpose !== second.visualPurpose || first.shotType !== second.shotType ? 1 : 0))
      : first
        ? first.retentionImportance
        : 0;

  const repetitionRate = clamp01(repeated / Math.max(1, beats.length - 1));

  // Pattern detection (evidence-backed).
  const shotRun = maxRun(shotTypes);
  if (shotRun >= 4) findings.push({ kind: 'repeated-shot-type', severity: 'high', detail: `${shotRun} consecutive beats share the shot type ${shotTypes[0]}; the edit reads as a single camera position` });
  else if (shotRun >= 3) findings.push({ kind: 'repeated-shot-type', severity: 'medium', detail: `${shotRun} consecutive beats share a shot type` });

  const assetRun = maxRun(assets);
  if (assetRun >= 3) findings.push({ kind: 'repeated-asset', severity: 'high', detail: `the same asset plays ${assetRun} beats in a row (${assets[0]})` });

  const musicRun = maxRun(musicStates);
  if (musicRun >= 5) findings.push({ kind: 'flat-music', severity: 'medium', detail: `music state ${musicStates[0]} holds for ${musicRun} beats; the score does not follow the story` });

  if (visualVariety < 0.4) findings.push({ kind: 'low-visual-variety', severity: 'medium', detail: `only ${new Set(shotTypes).size} distinct shot types across ${beats.length} beats` });
  if (assetNovelty < 0.5) findings.push({ kind: 'low-asset-novelty', severity: 'high', detail: `${repeated} asset re-uses across ${beats.length} beats without editorial justification` });
  if (chapterProgression < 0.5 && chapterSeqs.length > 1) findings.push({ kind: 'flat-chapter-progression', severity: 'medium', detail: 'chapters open with the same visual purpose as the previous chapter ended; the story does not visibly move forward' });
  if (openingStrength < 0.5) findings.push({ kind: 'weak-opening', severity: 'high', detail: 'the opening beat is not distinct from the following beat; the hook risks reading as a slow start' });

  return {
    metrics: {
      visualVariety,
      assetNovelty,
      shotVariety,
      shotDurationVariance,
      motionVariety,
      audioVariety,
      transitionVariety,
      chapterProgression,
      openingStrength,
      repetitionRate,
    },
    findings,
  };
}

/** Chapter id of a beat, resolved from the narration reference prefix (c1:s0 -> c1). */
function chapterOf(beat: EditorialBeat): string {
  const ref = beat.narrationRef;
  const prefix = ref.split(':')[0] ?? ref;
  const match = prefix.match(/^(c|chapter)[.-]?(\d+)/i);
  return match ? `chapter-${match[2]}` : prefix;
}
