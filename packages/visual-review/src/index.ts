import { assetKey } from '@cineflow/media-ranking';
import {
  visualPlanSceneSchema,
  type AssetCollectionInput,
  type CandidateAsset,
  type VisualDirective,
  type VisualPlan,
  type VisualPlanScene,
  type VisualReview,
  type VisualReviewIssue,
  type VisualStyle,
} from '@cineflow/shared';

/**
 * Visual review. Evaluates a VisualPlan across ten metrics, collects
 * issues with severity and scene ids, and produces a targeted revision
 * that touches ONLY the affected scenes. The overall score is a weighted
 * blend and a single high-severity issue fails the plan regardless of the
 * aggregate, mirroring the scene and creative review rules.
 */

export const VISUAL_REVIEW_WEIGHTS = {
  narrationAlignment: 0.15,
  creativeConsistency: 0.1,
  visualDiversity: 0.12,
  historicalAccuracy: 0.1,
  technicalQuality: 0.1,
  licensing: 0.1,
  continuity: 0.1,
  viewerEngagement: 0.1,
  coverage: 0.08,
  generationNecessity: 0.05,
} as const;

export interface EvaluateOptions {
  /** Pass threshold 0..1, default 0.7. */
  threshold?: number;
  /** Coverage ratio that counts as sufficient, default 0.6. */
  minCoverage?: number;
}

export interface VisualRevision {
  /** Full revised scene list. Unaffected scenes stay byte-identical. */
  scenes: VisualPlanScene[];
  /**
   * Scenes that need re-collection with refined queries, mapped to the
   * queries to run. Scenes not listed keep the revised entries as-is.
   */
  recollectionQueries: Record<string, string[]>;
}

const DEFAULT_THRESHOLD = 0.7;
const DEFAULT_MIN_COVERAGE = 0.6;
const LOW_QUALITY_BAR = 6;
const LOW_QUALITY_VISUAL_BAR = 4;
const LOW_NARRATION_BAR = 6;

/** An asset is low quality when its blend or its raw visual quality is weak. */
function isLowQuality(candidate: CandidateAsset): boolean {
  return candidate.score.overall < LOW_QUALITY_BAR || candidate.score.visualQuality < LOW_QUALITY_VISUAL_BAR;
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function directiveFor(input: AssetCollectionInput, sceneId: string): VisualDirective | undefined {
  return input.visualDirection.directives.find((directive) => directive.sceneId === sceneId);
}

function neededFor(input: AssetCollectionInput, sceneId: string): number {
  const directive = directiveFor(input, sceneId);
  if (!directive) return 1;
  return 1 + directive.reasoning.requiredBroll.length;
}

function coverageOf(entry: VisualPlanScene, needed: number): number {
  return Math.min(1, entry.selectedAssets.length / Math.max(needed, 1));
}

function normalizeIntent(intent: string): string {
  return intent.trim().toLowerCase().replace(/\s+/g, ' ');
}

function dominantStyle(plan: VisualPlan): VisualStyle {
  const counts = new Map<VisualStyle, number>();
  for (const scene of plan.scenes) {
    counts.set(scene.visualStyle, (counts.get(scene.visualStyle) ?? 0) + 1);
  }
  let best = plan.scenes[0]?.visualStyle ?? 'cinematic';
  let bestCount = 0;
  for (const [style, count] of counts) {
    if (count > bestCount) {
      best = style;
      bestCount = count;
    }
  }
  return best;
}

/** Evaluate the plan. The input carries scene and directive context. */
export function evaluateVisualPlan(plan: VisualPlan, input: AssetCollectionInput, options: EvaluateOptions = {}): VisualReview {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const minCoverage = options.minCoverage ?? DEFAULT_MIN_COVERAGE;

  const scenes = plan.scenes;
  const sceneById = new Map(input.scenePlan.scenes.map((scene) => [scene.id, scene]));
  const issues: VisualReviewIssue[] = [];

  // Per-scene signals.
  const narrationMatches: number[] = [];
  const authenticities: number[] = [];
  const technicalQualities: number[] = [];
  const coverages: number[] = [];
  const confidences: number[] = [];
  const energies: number[] = [];
  const allSelected: CandidateAsset[] = [];
  const styleCounts = new Map<string, number>();
  const licenseOk: boolean[] = [];
  let licenseReduced = false;
  let licenseMissing = false;
  let generatingScenes = 0;
  let generationMisuse = 0;
  for (const entry of scenes) {
    const needed = neededFor(input, entry.sceneId);
    const coverage = coverageOf(entry, needed);
    const sceneShot = sceneById.get(entry.sceneId);

    coverages.push(coverage);
    confidences.push(entry.confidence);
    energies.push(sceneShot?.energy ?? 0.5);
    styleCounts.set(entry.visualStyle, (styleCounts.get(entry.visualStyle) ?? 0) + 1);
    allSelected.push(...entry.selectedAssets);

    const topNarration = Math.max(...entry.selectedAssets.map((candidate) => candidate.score.narrationMatch));
    narrationMatches.push(topNarration / 10);
    authenticities.push(...entry.selectedAssets.map((candidate) => candidate.score.authenticity / 10));
    technicalQualities.push(...entry.selectedAssets.map((candidate) => candidate.score.technicalQuality / 10));

    // Licensing.
    if (entry.licenseMetadata.length < entry.selectedAssets.length) {
      licenseMissing = true;
    }
    for (const metadata of entry.licenseMetadata) {
      licenseOk.push(metadata.commercialUse && metadata.verified);
      if (!metadata.verified) licenseReduced = true;
      if (metadata.attributionRequired) licenseReduced = true;
    }

    // Issues.
    if (coverage < minCoverage) {
      issues.push({
        type: 'coverage-gap',
        severity: coverage === 0 ? 'high' : 'medium',
        detail: `coverage ${Math.round(coverage * 100)}% below ${Math.round(minCoverage * 100)}% for ${needed} required assets`,
        sceneId: entry.sceneId,
      });
    }
    for (const candidate of entry.selectedAssets) {
      if (isLowQuality(candidate)) {
        issues.push({
          type: 'low-quality-asset',
          severity: 'medium',
          detail: `selected asset ${assetKey(candidate.asset)} scores ${candidate.score.overall}`,
          sceneId: entry.sceneId,
        });
        break;
      }
    }
    if (topNarration < LOW_NARRATION_BAR) {
      issues.push({
        type: 'narration-mismatch',
        severity: 'medium',
        detail: `best narration match ${topNarration} below ${LOW_NARRATION_BAR}`,
        sceneId: entry.sceneId,
      });
    }
    const generates = entry.generationDecisions.some((decision) => decision.generate);
    if (generates) {
      generatingScenes += 1;
      // Necessity is judged on stock coverage alone: if the stock assets
      // already cover the scene, generation was unnecessary.
      const stockCoverage = entry.selectedAssets.filter((candidate) => candidate.source !== 'ai').length / Math.max(needed, 1);
      if (stockCoverage >= minCoverage) {
        generationMisuse += 1;
        issues.push({
          type: 'generation-misuse',
          severity: 'high',
          detail: 'AI generation decided although stock coverage is sufficient',
          sceneId: entry.sceneId,
        });
      }
    }
    for (const metadata of entry.licenseMetadata) {
      if (!metadata.verified || !metadata.commercialUse) {
        issues.push({ type: 'weak-license', severity: 'high', detail: `${metadata.license} license not verified or not commercial`, sceneId: entry.sceneId });
      } else if (metadata.attributionRequired) {
        issues.push({ type: 'weak-license', severity: 'low', detail: `${metadata.license} license requires attribution`, sceneId: entry.sceneId });
      }
    }
  }

  // Reuse and continuity across the plan.
  const uses = plan.visualMemory.assetUses;
  const maxUses = plan.visualMemory.maxUsesPerAsset;
  for (const [key, count] of Object.entries(uses)) {
    if (count > maxUses) {
      issues.push({ type: 'duplicate-asset', severity: 'high', detail: `${key} used ${count} times, limit ${maxUses}` });
    } else if (count === maxUses) {
      issues.push({ type: 'unsafe-reuse', severity: 'medium', detail: `${key} used ${count} times, at the reuse limit` });
    }
  }

  let continuity = 1;
  for (let i = 0; i < scenes.length - 1; i += 1) {
    const current = scenes[i];
    const next = scenes[i + 1];
    if (!current || !next) continue;
    const currentKeys = new Set(current.selectedAssets.map((candidate) => assetKey(candidate.asset)));
    const shared = next.selectedAssets.some((candidate) => currentKeys.has(assetKey(candidate.asset)));
    if (shared) {
      continuity -= 0.3;
      issues.push({
        type: 'continuity-break',
        severity: 'high',
        detail: `adjacent scenes share ${[...currentKeys].join(', ')}`,
        sceneId: next.sceneId,
      });
    }
    if (normalizeIntent(current.cameraIntent) === normalizeIntent(next.cameraIntent)) {
      continuity -= 0.2;
      issues.push({
        type: 'repeated-framing',
        severity: 'medium',
        detail: 'adjacent scenes repeat the camera intent',
        sceneId: next.sceneId,
      });
    }
  }
  continuity = round(Math.max(0, continuity));

  const styleTotal = scenes.length;
  const dominant = dominantStyle(plan);
  const dominantShare = styleCounts.get(dominant) ?? 0;
  const styleDriftCount = scenes.filter((scene) => scene.visualStyle !== dominant).length;
  if (styleDriftCount > 0) {
    for (const scene of scenes) {
      if (scene.visualStyle !== dominant) {
        issues.push({ type: 'style-drift', severity: 'low', detail: `style ${scene.visualStyle} drifts from ${dominant}`, sceneId: scene.sceneId });
      }
    }
  }

  // Ten metrics.
  const narrationAlignment = round(mean(narrationMatches));
  const creativeConsistency = round(0.3 + 0.7 * (dominantShare / Math.max(styleTotal, 1)));
  const selectedTotal = Math.max(allSelected.length, 1);
  const uniqueKeys = new Set(allSelected.map((candidate) => assetKey(candidate.asset)));
  const uniqueProviders = new Set(allSelected.map((candidate) => candidate.asset.provider));
  const visualDiversity = round(0.6 * (uniqueKeys.size / selectedTotal) + 0.4 * (uniqueProviders.size / selectedTotal));
  const historicalAccuracy = round(mean(authenticities));
  const technicalQuality = round(mean(technicalQualities));
  const licensing = licenseMissing ? 0.5 : licenseReduced ? 0.7 : licenseOk.every(Boolean) ? 1 : 0.3;
  const viewerEngagement = round(0.6 * mean(confidences) + 0.4 * mean(energies));
  const coverage = round(mean(coverages));
  const generationNecessity =
    generatingScenes === 0
      ? 1
      : round(Math.max(0.2, 1 - 0.6 * (generationMisuse / generatingScenes)));

  const overall = round(
    narrationAlignment * VISUAL_REVIEW_WEIGHTS.narrationAlignment +
      creativeConsistency * VISUAL_REVIEW_WEIGHTS.creativeConsistency +
      visualDiversity * VISUAL_REVIEW_WEIGHTS.visualDiversity +
      historicalAccuracy * VISUAL_REVIEW_WEIGHTS.historicalAccuracy +
      technicalQuality * VISUAL_REVIEW_WEIGHTS.technicalQuality +
      licensing * VISUAL_REVIEW_WEIGHTS.licensing +
      continuity * VISUAL_REVIEW_WEIGHTS.continuity +
      viewerEngagement * VISUAL_REVIEW_WEIGHTS.viewerEngagement +
      coverage * VISUAL_REVIEW_WEIGHTS.coverage +
      generationNecessity * VISUAL_REVIEW_WEIGHTS.generationNecessity,
  );

  const sceneIds = scenes.map((scene) => scene.sceneId);
  const affectedSceneIds = [...new Set(issues.map((issue) => issue.sceneId).filter((id): id is string => Boolean(id)))].sort(
    (a, b) => sceneIds.indexOf(a) - sceneIds.indexOf(b),
  );
  const hasHighSeverity = issues.some((issue) => issue.severity === 'high');

  return {
    schemaVersion: '1.0.0',
    planId: plan.scriptId,
    scores: {
      narrationAlignment,
      creativeConsistency,
      visualDiversity,
      historicalAccuracy,
      technicalQuality,
      licensing,
      continuity,
      viewerEngagement,
      coverage,
      generationNecessity,
      overall,
    },
    issues,
    affectedSceneIds,
    passed: overall >= threshold && !hasHighSeverity,
    revision: 0,
  };
}

function entryConfidence(entry: VisualPlanScene, needed: number): number {
  const quality = mean(entry.selectedAssets.map((candidate) => candidate.score.overall)) / 10;
  const coverage = Math.min(1, entry.selectedAssets.length / Math.max(needed, 1));
  return round(0.6 * quality + 0.4 * coverage, 2);
}

function pickAlternative(
  entry: VisualPlanScene,
  predicate: (candidate: CandidateAsset) => boolean,
): { selected: CandidateAsset[]; alternatives: CandidateAsset[] } | undefined {
  const candidate = [...entry.alternativeAssets, ...entry.fallbackAssets].find(predicate);
  if (!candidate) return undefined;
  return {
    selected: [...entry.selectedAssets, candidate],
    alternatives: entry.alternativeAssets.filter((item) => item !== candidate),
  };
}

function swapSelected(entry: VisualPlanScene, index: number, replacement: CandidateAsset, needed: number): VisualPlanScene {
  const selected = [...entry.selectedAssets];
  selected[index] = replacement;
  const alternatives = entry.alternativeAssets.filter((item) => item !== replacement);
  return { ...entry, selectedAssets: selected, alternativeAssets: alternatives, confidence: entryConfidence({ ...entry, selectedAssets: selected }, needed) };
}

function replaceGenerationWithRefusal(entry: VisualPlanScene, reason: string): VisualPlanScene {
  const decisions = entry.generationDecisions.map((decision) =>
    decision.generate
      ? { ...decision, generate: false, category: 'none' as const, reason, estimatedCostUsd: 0 }
      : decision,
  );
  return { ...entry, generationDecisions: decisions };
}

/** Scene-level revision for one affected scene. */
function reviseScene(entry: VisualPlanScene, issues: VisualReviewIssue[], dominant: string, input: AssetCollectionInput): VisualPlanScene {
  let revised: VisualPlanScene = { ...entry, selectedAssets: [...entry.selectedAssets] };
  const needed = neededFor(input, entry.sceneId);
  const types = new Set(issues.map((issue) => issue.type));
  const selectedKeys = new Set(revised.selectedAssets.map((candidate) => assetKey(candidate.asset)));

  if (types.has('generation-misuse')) {
    revised = replaceGenerationWithRefusal(revised, 'generation unnecessary: stock coverage is sufficient');
    const aiIndex = revised.selectedAssets.findIndex((candidate) => candidate.source === 'ai');
    if (aiIndex >= 0) {
      const swap = pickAlternative(revised, (candidate) => candidate.source === 'stock');
      if (swap) revised = swapSelected(revised, aiIndex, swap.selected[swap.selected.length - 1]!, needed);
    }
  }

  if (types.has('weak-license')) {
    const index = revised.selectedAssets.findIndex((candidate) => candidate.asset.license === 'standard');
    if (index >= 0) {
      const swap = pickAlternative(revised, (candidate) => candidate.asset.license !== 'standard');
      if (swap) revised = swapSelected(revised, index, swap.selected[swap.selected.length - 1]!, needed);
    }
  }

  if (types.has('duplicate-asset') || types.has('unsafe-reuse') || types.has('continuity-break')) {
    const index = 0;
    const swap = pickAlternative(revised, (candidate) => !selectedKeys.has(assetKey(candidate.asset)));
    if (swap) revised = swapSelected(revised, index, swap.selected[swap.selected.length - 1]!, needed);
  }

  if (types.has('repeated-framing')) {
    revised = { ...revised, cameraIntent: `${entry.cameraIntent} alternate angle` };
  }

  if (types.has('low-quality-asset')) {
    const index = revised.selectedAssets.findIndex((candidate) => isLowQuality(candidate));
    if (index >= 0) {
      const swap = pickAlternative(revised, (candidate) => !isLowQuality(candidate));
      if (swap) revised = swapSelected(revised, index, swap.selected[swap.selected.length - 1]!, needed);
    }
  }

  if (types.has('style-drift')) {
    revised = { ...revised, visualStyle: dominant as VisualPlanScene['visualStyle'] };
  }

  return visualPlanSceneSchema.parse(revised);
}

/** Queries that should re-run for a scene, keyed by issue type. */
function recollectionQueriesFor(entry: VisualPlanScene, issues: VisualReviewIssue[], input: AssetCollectionInput): string[] | undefined {
  const directive = directiveFor(input, entry.sceneId);
  const scene = input.scenePlan.scenes.find((item) => item.id === entry.sceneId);
  if (!directive || !scene) return undefined;
  const types = new Set(issues.map((issue) => issue.type));
  const queries: string[] = [];

  if (types.has('narration-mismatch') || types.has('low-quality-asset')) {
    queries.push(`${scene.primarySubject} ${scene.location}`);
  }
  if (types.has('coverage-gap')) {
    const mode = directive.reasoning.coverage === 'macro' ? 'macro' : 'wide';
    queries.push(`${scene.primarySubject} ${mode} coverage`);
    if (scene.secondarySubject) queries.push(`${scene.secondarySubject} ${scene.location}`);
  }
  return queries.length > 0 ? queries : undefined;
}

/**
 * Revise ONLY the affected scenes flagged by the review. Unaffected scenes
 * stay byte-identical. Swap-type fixes come from the existing alternatives
 * and fallbacks; coverage, narration, and quality gaps request a
 * re-collection with refined queries, which the orchestrator runs.
 */
export function applyVisualRevision(plan: VisualPlan, review: VisualReview, input: AssetCollectionInput): VisualRevision {
  const affected = new Set(review.affectedSceneIds);
  const dominant = dominantStyle(plan);
  const recollectionQueries: Record<string, string[]> = {};

  const scenes = plan.scenes.map((entry) => {
    if (!affected.has(entry.sceneId)) return entry;
    const sceneIssues = review.issues.filter((issue) => issue.sceneId === entry.sceneId);
    const revised = reviseScene(entry, sceneIssues, dominant, input);
    const queries = recollectionQueriesFor(entry, sceneIssues, input);
    if (queries) recollectionQueries[entry.sceneId] = queries;
    return revised;
  });

  return { scenes, recollectionQueries };
}
