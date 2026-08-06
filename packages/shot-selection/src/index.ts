import { assetKey, rankCandidates } from '@cineflow/media-ranking';
import type {
  CandidateAsset,
  ChannelConfig,
  SceneShot,
  ShotSelection,
  VisualDirective,
  VisualMemory,
} from '@cineflow/shared';

/**
 * Shot selection. Given the ranked candidates for a scene, picks the
 * selected assets, the alternatives, and the fallbacks, and computes
 * coverage. Selection is memory-aware: assets already used up to the
 * channel limit are skipped, and providers are diversified within a scene.
 * The selection never downloads or edits anything.
 */

export interface ShotSelectionOptions {
  /** Coverage ratio that counts as sufficient, default 0.6. */
  minCoverage?: number;
  /** Max alternatives and fallbacks kept per scene, default 4. */
  maxSpares?: number;
}

export const DEFAULT_MIN_COVERAGE = 0.6;

/** How many assets a scene needs: the main visual plus one per b-roll item. */
export function requiredAssetCount(scene: SceneShot, directive: VisualDirective): number {
  return 1 + directive.reasoning.requiredBroll.length;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Pick the selection for one scene. Falls back to the best remaining
 * candidate when nothing qualifies, so a plan can always be assembled and
 * the review decides whether the quality is acceptable.
 */
export function selectShots(
  scene: SceneShot,
  directive: VisualDirective,
  candidates: readonly CandidateAsset[],
  memory: VisualMemory,
  channel: ChannelConfig,
  options: ShotSelectionOptions = {},
): ShotSelection {
  const needed = requiredAssetCount(scene, directive);
  const minCoverage = options.minCoverage ?? DEFAULT_MIN_COVERAGE;
  const maxSpares = options.maxSpares ?? 4;
  const maxUses = memory.maxUsesPerAsset ?? channel.visual.diversity.maxUsesPerAsset;

  const ranked = rankCandidates(candidates);
  const selected: CandidateAsset[] = [];
  const usedProviders = new Set<string>();
  const usedKeys = new Set<string>();

  for (const candidate of ranked) {
    if (selected.length >= needed) break;
    const key = assetKey(candidate.asset);
    const uses = memory.assetUses[key] ?? 0;
    if (uses >= maxUses) continue;
    if (selected.length > 0 && usedProviders.has(candidate.asset.provider)) continue;
    selected.push(candidate);
    usedProviders.add(candidate.asset.provider);
    usedKeys.add(key);
  }

  // Last resort: the best remaining candidate even when overused, so the
  // scene never ends up empty. The review flags the overuse.
  if (selected.length === 0 && ranked.length > 0) {
    selected.push(ranked[0]!);
    usedKeys.add(assetKey(ranked[0]!.asset));
  }

  const spares = ranked.filter((candidate) => !usedKeys.has(assetKey(candidate.asset)));
  const alternatives = spares.slice(0, maxSpares);
  const fallbacks = spares.slice(maxSpares, maxSpares * 2);

  const coverageRatio = round(selected.length / Math.max(needed, 1));
  const sufficient = selected.length > 0 && selected.length >= Math.ceil(needed * minCoverage);
  const notes =
    selected.length >= needed
      ? `full coverage: ${selected.length} of ${needed} required assets covered`
      : `${selected.length} of ${needed} required assets covered`;

  return {
    sceneId: scene.id,
    selected,
    alternatives,
    fallbacks,
    coverageRatio,
    sufficient,
    notes,
  };
}

/**
 * Record the selected assets in visual memory. Returns a new memory object
 * so callers can thread it through the plan assembly.
 */
export function recordUses(memory: VisualMemory, selected: readonly CandidateAsset[]): VisualMemory {
  const assetUses = { ...memory.assetUses };
  for (const candidate of selected) {
    const key = assetKey(candidate.asset);
    assetUses[key] = (assetUses[key] ?? 0) + 1;
  }
  return { ...memory, assetUses };
}

/**
 * Release previously recorded uses, used before re-collecting a scene so
 * counts never double. Floors at zero.
 */
export function releaseUses(memory: VisualMemory, selected: readonly CandidateAsset[]): VisualMemory {
  const assetUses = { ...memory.assetUses };
  for (const candidate of selected) {
    const key = assetKey(candidate.asset);
    assetUses[key] = Math.max(0, (assetUses[key] ?? 0) - 1);
  }
  return { ...memory, assetUses };
}
